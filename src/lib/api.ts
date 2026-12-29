import { optimizeImageForUpload } from './image';
import type {
  ActiveCustomerPromotion,
  AiProductDraftLanguage,
  AiProductDraftResult,
  AiStatusData,
  AppNotification,
  AppSettings,
  Branch,
  ChallengeAchievement,
  DeliveryRecord,
  DeliveryZone,
  EarningsAdjustment,
  LeaderboardPeriod,
  LeaderboardSortBy,
  ManualSaleEntryInput,
  Order,
  PointsLedgerEntry,
  Product,
  ProductCategory,
  ProductHistoryData,
  ProductOptionGroup,
  ProductPhoto,
  Promotion,
  PromotionDiscountType,
  PromotionRuleTargetType,
  PromotionTargetingOptions,
  Reservation,
  Reseller,
  ResellerLeaderboardData,
  Reward,
  RewardRedemption,
  Role,
  Sale,
  SalesChallenge,
  SalesChannel,
  SelectedProductOption,
  Settlement,
  StockMovement,
  StockTransfer,
  TelegramDeliveryStatus,
  TelegramVerifyGroupResult,
  WeeklyCommissionReport,
} from '@/types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1').replace(/\/$/, '');

const ACCESS_KEY = 'access_token';
const REFRESH_KEY = 'refresh_token';
const CACHED_IDENTIFIER_KEY = 'mygebeya_cached_login_id';

export function formatTelegramHandle(username?: string | null): string {
  const clean = (username ?? '').trim().replace(/^@+/, '');
  return clean ? `@${clean}` : '';
}

export function getCachedLoginIdentifier(): string {
  try {
    return localStorage.getItem(CACHED_IDENTIFIER_KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCachedLoginIdentifier(identifier: string): void {
  const trimmed = identifier.trim();
  if (!trimmed) return;
  try {
    localStorage.setItem(CACHED_IDENTIFIER_KEY, trimmed);
  } catch {
    // ignore storage errors in restricted webviews
  }
}

export interface ApiUser {
  id: string;
  phone: string;
  email: string | null;
  full_name: string;
  role: Role;
  organization: string | null;
  is_active: boolean;
  date_joined: string;
  reseller_profile?: {
    id: string;
    code: string;
    town: string;
    bank_name?: string;
    bank_account_number?: string;
    bank_account_name?: string;
    status: 'active' | 'inactive';
    joined_at: string;
  } | null;
  telegram_username?: string;
  telegram?: {
    linked: boolean;
    username: string;
    notifications_enabled: boolean;
  };
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getAccessToken(): string | null {
  return sessionStorage.getItem(ACCESS_KEY) || localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  return sessionStorage.getItem(REFRESH_KEY) || localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh?: string): void {
  sessionStorage.setItem(ACCESS_KEY, access);
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) {
    sessionStorage.setItem(REFRESH_KEY, refresh);
    localStorage.setItem(REFRESH_KEY, refresh);
  }
}

export function clearTokens(): void {
  sessionStorage.removeItem(ACCESS_KEY);
  sessionStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

function extractErrorMessage(data: unknown, fallback: string): { message: string; code?: string } {
  if (!data || typeof data !== 'object') return { message: fallback };
  const obj = data as Record<string, unknown>;
  const code = typeof obj.code === 'string' ? obj.code : undefined;
  if (typeof obj.detail === 'string' && obj.detail !== 'Validation failed.') {
    return { message: obj.detail, code };
  }
  if (Array.isArray(obj.detail) && typeof obj.detail[0] === 'string') {
    return { message: obj.detail[0], code };
  }
  if (obj.errors && typeof obj.errors === 'object') {
    const firstVal = Object.values(obj.errors as Record<string, unknown>)[0];
    if (Array.isArray(firstVal) && typeof firstVal[0] === 'string') return { message: firstVal[0], code };
    if (typeof firstVal === 'string') return { message: firstVal, code };
  }
  if (typeof obj.detail === 'string') return { message: obj.detail, code };
  return { message: fallback, code };
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;
  const refresh = getRefreshToken();
  if (!refresh) return null;

  refreshPromise = (async () => {
    try {
      const resp = await fetch(`${API_BASE}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      });
      if (!resp.ok) {
        clearTokens();
        return null;
      }
      const data = (await resp.json()) as { access?: string; refresh?: string };
      if (!data.access) {
        clearTokens();
        return null;
      }
      setTokens(data.access, data.refresh);
      return data.access;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {},
): Promise<T> {
  const { skipAuth, headers, ...rest } = options;
  const url = path.startsWith('http') ? path : `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;

  const doFetch = async (token: string | null) => {
    const reqHeaders = new Headers(headers);
    if (!reqHeaders.has('Content-Type') && !(rest.body instanceof FormData)) {
      reqHeaders.set('Content-Type', 'application/json');
    }
    if (!skipAuth && token) {
      reqHeaders.set('Authorization', `Bearer ${token}`);
    }
    return fetch(url, { ...rest, headers: reqHeaders });
  };

  let resp = await doFetch(skipAuth ? null : getAccessToken());
  if (resp.status === 401 && !skipAuth && getRefreshToken()) {
    const newAccess = await refreshAccessToken();
    if (newAccess) {
      resp = await doFetch(newAccess);
    }
  }

  if (resp.status === 204) return undefined as T;

  let data: unknown = null;
  const text = await resp.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      const isHtml = /^\s*</.test(text);
      data = {
        detail: isHtml
          ? `Server error (${resp.status}). Please redeploy / run migrations or try again shortly.`
          : text,
      };
    }
  }

  if (!resp.ok) {
    const { message, code } = extractErrorMessage(data, `Request failed (${resp.status})`);
    throw new ApiError(message, resp.status, code);
  }

  return data as T;
}

export async function fetchAllPages<T>(path: string): Promise<T[]> {
  const sep = path.includes('?') ? '&' : '?';
  let nextUrl: string | null = `${path}${sep}page_size=100`;
  const all: T[] = [];
  while (nextUrl) {
    const page: unknown = await apiRequest(nextUrl);
    if (Array.isArray(page)) {
      return page as T[];
    }
    const paginated = page as { results?: T[]; next?: string | null };
    if (Array.isArray(paginated.results)) {
      all.push(...paginated.results);
    }
    nextUrl = paginated.next ?? null;
  }
  return all;
}

export async function loginWithPassword(identifier: string, password: string): Promise<{ access: string; refresh: string; user: ApiUser }> {
  const data = await apiRequest<{ access: string; refresh: string; user: ApiUser }>('/auth/login/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify({ identifier, password }),
  });
  setTokens(data.access, data.refresh);
  const tgHandle = formatTelegramHandle(data.user.telegram_username || data.user.telegram?.username);
  setCachedLoginIdentifier(tgHandle || identifier);
  return data;
}

export async function changePassword(oldPassword: string, newPassword: string): Promise<{ detail: string }> {
  return apiRequest<{ detail: string }>('/auth/change-password/', {
    method: 'POST',
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
  });
}

export interface RegisterResellerPayload {
  full_name: string;
  phone: string;
  email?: string;
  town?: string;
  telegram_username?: string;
  password: string;
  init_data?: string;
}

export async function registerReseller(
  payload: RegisterResellerPayload,
): Promise<{ detail: string; pending_approval: boolean; user: ApiUser }> {
  const data = await apiRequest<{ detail: string; pending_approval: boolean; user: ApiUser }>('/auth/register/', {
    method: 'POST',
    skipAuth: true,
    body: JSON.stringify(payload),
  });
  const cached =
    formatTelegramHandle(data.user.telegram_username || data.user.telegram?.username || payload.telegram_username) ||
    payload.phone.trim();
  if (cached) setCachedLoginIdentifier(cached);
  return data;
}

export async function linkTelegramIdentity(initData: string): Promise<void> {
  await apiRequest('/auth/telegram/link/', {
    method: 'POST',
    body: JSON.stringify({ init_data: initData, notifications_enabled: true }),
  });
}

export async function updateTelegramNotifications(notificationsEnabled: boolean): Promise<{ notifications_enabled: boolean }> {
  return apiRequest<{ notifications_enabled: boolean }>('/auth/telegram/preferences/', {
    method: 'PATCH',
    body: JSON.stringify({ notifications_enabled: notificationsEnabled }),
  });
}

export async function saveMyBankDetails(input: {
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
}): Promise<ApiUser> {
  return apiRequest<ApiUser>('/auth/me/', {
    method: 'PATCH',
    body: JSON.stringify({
      bank_name: input.bankName,
      bank_account_number: input.bankAccountNumber,
      bank_account_name: input.bankAccountName,
    }),
  });
}

export async function verifyTelegramOwnerGroup(
  chatId?: string,
  target: 'group' | 'channel' = 'group',
): Promise<TelegramVerifyGroupResult> {
  return apiRequest<TelegramVerifyGroupResult>('/integrations/telegram/verify-group/', {
    method: 'POST',
    body: JSON.stringify({
      ...(chatId !== undefined ? { chat_id: chatId } : {}),
      target,
    }),
  });
}

export async function verifyTelegramPrivateChat(): Promise<{
  ok: boolean;
  owner_linked: boolean;
  owner_private_ready: boolean;
  detail: string;
}> {
  return apiRequest('/integrations/telegram/verify-private/', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export interface DetectTelegramChatsResponse {
  discoveredChats: import('@/types').TelegramDiscoveredChat[];
  verification: TelegramVerifyGroupResult | null;
  deliveryStatus: TelegramDeliveryStatus;
}

export async function detectTelegramChats(input?: {
  chatInput?: string;
  saveAsDefault?: boolean;
}): Promise<DetectTelegramChatsResponse> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await apiRequest<any>('/integrations/telegram/detect-chats/', {
    method: 'POST',
    body: JSON.stringify({
      ...(input?.chatInput !== undefined ? { chat_input: input.chatInput } : {}),
      ...(input?.saveAsDefault ? { save_as_default: true } : {}),
    }),
  });
  return {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    discoveredChats: Array.isArray(res?.discovered_chats) ? res.discovered_chats.map((c: any) => ({
      chatId: String(c.chat_id ?? ''),
      chatType: String(c.chat_type ?? 'channel'),
      title: String(c.title ?? ''),
      username: String(c.username ?? ''),
      botStatus: String(c.bot_status ?? ''),
      canPostMessages: Boolean(c.can_post_messages),
    })) : [],
    verification: res?.verification ?? null,
    deliveryStatus: adaptTelegramDeliveryStatus(res?.delivery_status ?? {}),
  };
}

export async function unlinkTelegramAccount(): Promise<void> {
  await apiRequest('/auth/telegram/unlink/', { method: 'POST', body: JSON.stringify({}) });
}

export async function uploadProductPhoto(productId: string, photo: ProductPhoto, index: number): Promise<string> {
  const isPrimary = Boolean(photo.isMain);
  if (!photo.file) {
    const created = await apiRequest<{ id: string }>('/product-images/', {
      method: 'POST',
      body: JSON.stringify({
        product: productId,
        url: photo.url,
        alt: photo.alt,
        angle: photo.angle || 'Front',
        display_order: index,
        is_primary: isPrimary,
      }),
    });
    return created.id;
  }

  const file = await optimizeImageForUpload(photo.file);
  const directForm = new FormData();
  directForm.append('product', productId);
  directForm.append('file', file);
  directForm.append('angle', photo.angle || 'Front');
  directForm.append('alt', photo.alt || '');
  directForm.append('display_order', String(index));
  directForm.append('is_primary', isPrimary ? 'true' : 'false');

  try {
    const uploaded = await apiRequest<{ id: string }>('/product-images/upload-direct/', {
      method: 'POST',
      body: directForm,
    });
    return uploaded.id;
  } catch (err) {
    // 409 indicates R2 presigned upload is active on the server
    if (!(err instanceof ApiError && err.status === 409)) {
      throw err;
    }
  }

  const mimeType = file.type || 'image/jpeg';
  const presign = await apiRequest<{
    id: string;
    upload_url: string;
    storage_mode?: 'r2' | 'local';
  }>('/product-images/presign/', {
    method: 'POST',
    body: JSON.stringify({
      product: productId,
      mime_type: mimeType,
      file_size_bytes: file.size,
      angle: photo.angle || 'Front',
      alt: photo.alt,
      is_primary: isPrimary,
    }),
  });

  if (presign.storage_mode === 'r2') {
    const putResp = await fetch(presign.upload_url, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: file,
    });
    if (!putResp.ok) {
      throw new Error(`Image upload to storage failed (${putResp.status}).`);
    }
    await apiRequest(`/product-images/${presign.id}/confirm/`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  } else {
    const form = new FormData();
    form.append('file', file);
    await apiRequest(`/product-images/${presign.id}/upload/`, {
      method: 'POST',
      body: form,
    });
  }
  return presign.id;
}

export async function reorderProductImages(productId: string, imageIds: string[]): Promise<void> {
  if (imageIds.length === 0) return;
  await apiRequest('/product-images/reorder/', {
    method: 'POST',
    body: JSON.stringify({ product: productId, image_ids: imageIds }),
  });
}

export async function setPrimaryProductImage(imageId: string): Promise<void> {
  await apiRequest(`/product-images/${imageId}/set-primary/`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function logoutSession(): Promise<void> {
  const refresh = getRefreshToken();
  try {
    if (refresh) {
      await apiRequest('/auth/logout/', { method: 'POST', body: JSON.stringify({ refresh }) });
    }
  } catch {
    // Best-effort token blacklist
  } finally {
    clearTokens();
  }
}

// ---- Backend -> Frontend adapters ----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function adaptActiveCustomerPromotion(ap: any): ActiveCustomerPromotion | null {
  if (!ap || typeof ap !== 'object') return null;
  return {
    id: String(ap.id ?? ''),
    name: String(ap.name ?? ''),
    scope: (ap.scope || 'products') as Promotion['scope'],
    discountType: (ap.discount_type || 'fixed-off') as PromotionDiscountType,
    discountValue: Number(ap.discount_value ?? 0),
    originalPrice: Number(ap.original_price ?? 0),
    discountedPrice: Number(ap.discounted_price ?? 0),
    savingsAmount: Number(ap.savings_amount ?? 0),
    isHappyHour: Boolean(ap.is_happy_hour),
    dailyStartTime: ap.daily_start_time ? String(ap.daily_start_time) : null,
    dailyEndTime: ap.daily_end_time ? String(ap.daily_end_time) : null,
    ruleLabel: String(ap.rule_label ?? ''),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptProduct(p: any): Product {
  const rawImgs = Array.isArray(p.images) && p.images.length > 0
    ? p.images
    : p.primary_image
      ? [{
          id: p.primary_image.id,
          url: p.primary_image.full_url || p.primary_image.url,
          thumbnail_url: p.primary_image.thumbnail_url || p.primary_image.url,
          angle: p.primary_image.angle,
          alt: p.name,
          is_primary: true,
          file_size_bytes: 0,
        }]
      : [];
  return {
    id: p.id,
    name: p.name,
    brand: p.brand || undefined,
    model: p.model || undefined,
    variant: p.variant || undefined,
    code: p.code,
    barcode: p.barcode || undefined,
    description: p.description || '',
    category: (p.category || undefined) as ProductCategory | undefined,
    tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    photos: rawImgs.map((img: any) => ({
      id: img.id,
      url: img.url,
      thumbnailUrl: img.thumbnail_url || undefined,
      alt: img.alt || p.name,
      angle: img.angle || 'Front',
      isMain: Boolean(img.is_primary),
      sizeKb: img.file_size_bytes ? Math.round(img.file_size_bytes / 1024) : undefined,
    })),
    wholesalePrice: Number(p.wholesale_price),
    buyingPrice: p.buying_price !== undefined ? Number(p.buying_price) : 0,
    sellingPrice: p.selling_price !== undefined ? Number(p.selling_price) : Number(p.wholesale_price),
    promotionalPrice: p.promotional_price !== null && p.promotional_price !== undefined ? Number(p.promotional_price) : null,
    effectiveCustomerPrice: p.effective_customer_price !== undefined
      ? Number(p.effective_customer_price)
      : Number(p.selling_price ?? p.wholesale_price),
    activePromotion: adaptActiveCustomerPromotion(p.active_promotion),
    ownerProfit: p.owner_profit !== undefined
      ? Number(p.owner_profit)
      : Number(p.selling_price ?? p.wholesale_price) - Number(p.buying_price ?? 0),
    points: Number(p.points ?? 0),
    quantity: p.stock_mode === 'availability-only' ? null : (p.quantity ?? 0),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    branchStock: Array.isArray(p.branch_stock) ? p.branch_stock.map((bs: any) => ({ branchId: bs.branch_id, quantity: Number(bs.available_quantity ?? 0) })) : [],
    stockMode: p.stock_mode,
    status: p.status === 'active' ? 'available' : 'sold-out',
    assignedResellerIds: Array.isArray(p.assigned_resellers) ? p.assigned_resellers.map(String) : [],
    assignedResellerDetails: Array.isArray(p.assigned_reseller_details)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? p.assigned_reseller_details.map((d: any) => ({
          id: String(d.id),
          name: String(d.name ?? ''),
          phone: d.phone ? String(d.phone) : undefined,
        }))
      : [],
    isResellerExclusive: Boolean(p.is_reseller_exclusive),
    assignedToMe: Boolean(p.assigned_to_me),
    createdAt: p.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptBranch(b: any): Branch {
  return {
    id: b.id,
    name: b.name,
    area: b.area || b.city || '',
    phone: b.phone || '',
    staffName: b.staff_name || '',
    active: Boolean(b.active),
    createdAt: b.created_at,
  };
}

export function adaptReseller(u: ApiUser): Reseller {
  return {
    id: u.id,
    name: u.full_name,
    phone: u.phone,
    telegramUsername: u.telegram_username || u.telegram?.username || '',
    town: u.reseller_profile?.town || '',
    bankName: u.reseller_profile?.bank_name || '',
    bankAccountNumber: u.reseller_profile?.bank_account_number || '',
    bankAccountName: u.reseller_profile?.bank_account_name || '',
    joinedAt: u.reseller_profile?.joined_at || u.date_joined.slice(0, 10),
    status: u.is_active ? 'active' : 'inactive',
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function adaptSelectedOption(opt: any): SelectedProductOption {
  return {
    groupId: String(opt?.group_id ?? ''),
    groupName: String(opt?.group_name ?? ''),
    choiceId: String(opt?.choice_id ?? ''),
    choiceLabel: String(opt?.choice_label ?? ''),
    ...(opt?.price !== undefined && opt?.price !== null ? { price: Number(opt.price) } : {}),
    ...(opt?.tracked_product_id ? { trackedProductId: String(opt.tracked_product_id) } : {}),
    ...(opt?.tracked_quantity_per_unit ? { trackedQuantityPerUnit: Number(opt.tracked_quantity_per_unit) } : {}),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptReservation(r: any): Reservation {
  return {
    id: r.id,
    productId: r.product,
    resellerId: r.reseller,
    customerName: r.customer_name || '',
    customerPhone: r.customer_phone || '',
    note: r.note || '',
    quantity: Number(r.quantity),
    status: r.status === 'converted' ? 'approved' : r.status,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptOrder(o: any): Order {
  const rawItems = Array.isArray(o.items) ? o.items : [];
  const first = rawItems[0] ?? null;
  const totalQty = rawItems.reduce((s: number, it: { quantity?: number }) => s + Number(it?.quantity ?? 0), 0);
  const totalValue = rawItems.reduce(
    (s: number, it: { quantity?: number; unit_price?: number | string }) => s + Number(it?.quantity ?? 0) * Number(it?.unit_price ?? 0),
    0,
  );
  return {
    id: o.id,
    code: o.code || undefined,
    productId: first?.product ?? '',
    resellerId: o.reseller || null,
    resellerName: o.reseller_name || '',
    assistedById: o.assisted_by || null,
    assistedByName: o.assisted_by_name || '',
    salesChannel: (o.sales_channel || 'reseller-direct') as SalesChannel,
    branchId: o.branch || undefined,
    branchName: o.branch_name || '',
    customerName: o.customer_name,
    customerPhone: o.customer_phone || '',
    customerAddress: o.customer_address || '',
    customerReference: o.customer_reference || '',
    itemPhotoUrl: o.item_photo_url || first?.product_image_url || '',
    deliveryMethod: o.delivery_method || undefined,
    deliveryZoneName: o.delivery_zone_name || '',
    deliveryFee: o.delivery_fee !== undefined ? Number(o.delivery_fee) : 0,
    standardCaption: o.standard_caption || '',
    quantity: totalQty || Number(first?.quantity ?? 1),
    unitPrice: rawItems.length > 1 && totalQty > 0 ? totalValue / totalQty : Number(first?.unit_price ?? 0),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    items: rawItems.map((it: any) => ({
      id: it.id,
      productId: it.product,
      productName: it.product_name_snapshot,
      productCode: it.product_code_snapshot,
      productImageUrl: it.product_image_url || '',
      productThumbnailUrl: it.product_thumbnail_url || '',
      wholesalePrice: Number(it.wholesale_price_snapshot),
      unitPrice: Number(it.unit_price),
      pointsPerUnit: Number(it.points_per_unit_snapshot ?? 0),
      quantity: Number(it.quantity),
      selectedOptions: Array.isArray(it.selected_options) ? it.selected_options.map(adaptSelectedOption) : [],
      packagingNotes: it.packaging_notes || '',
      packagingFee: Number(it.packaging_fee ?? 0),
    })),
    status: o.order_status === 'cancelled' ? 'cancelled' : 'confirmed',
    createdAt: o.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptSale(s: any): Sale {
  return {
    id: s.id,
    code: s.code || undefined,
    orderId: s.order || null,
    orderCode: s.order_code || undefined,
    productId: s.product ? String(s.product) : '',
    isManual: Boolean(s.is_manual),
    productName: s.product_name_snapshot || undefined,
    productImageUrl: s.product_image_url || '',
    productThumbnailUrl: s.product_thumbnail_url || '',
    branchId: s.branch || undefined,
    branchName: s.branch_name || undefined,
    resellerId: s.reseller || null,
    resellerName: s.reseller_name || '',
    assistedById: s.assisted_by || null,
    assistedByName: s.assisted_by_name || '',
    salesChannel: (s.sales_channel || 'reseller-direct') as SalesChannel,
    customerName: s.customer_name,
    customerPhone: s.customer_phone || '',
    customerAddress: s.customer_address || '',
    customerReference: s.customer_reference || '',
    quantity: Number(s.quantity),
    buyingPrice: s.buying_price !== undefined ? Number(s.buying_price) : 0,
    sellingPrice: s.selling_price !== undefined ? Number(s.selling_price) : Number(s.wholesale_price),
    unitPrice: Number(s.unit_price),
    wholesalePrice: Number(s.wholesale_price),
    pointsPerUnit: Number(s.points_per_unit ?? 0),
    selectedOptions: Array.isArray(s.selected_options) ? s.selected_options.map(adaptSelectedOption) : [],
    packagingNotes: s.packaging_notes || '',
    packagingFee: Number(s.packaging_fee ?? 0),
    additionalExpense: Number(s.additional_expense ?? 0),
    expenseNote: s.expense_note || '',
    resellerEarning: s.reseller_earning !== undefined ? Number(s.reseller_earning) : undefined,
    ownerDue: s.owner_due !== undefined ? Number(s.owner_due) : undefined,
    ownerProfit: s.owner_profit !== undefined ? Number(s.owner_profit) : undefined,
    deliveryMethod: s.delivery_method,
    deliveryFeeMethod: s.delivery_fee_method,
    deliveryFee: Number(s.delivery_fee),
    deliveryFeePayer: s.delivery_fee_payer,
    deliveryZoneId: s.delivery_zone || null,
    deliveryZoneName: s.delivery_zone_name || '',
    deliveryStatus: s.delivery_status,
    status: s.status === 'completed' ? 'completed' : 'pending-approval',
    pointsEarned: Number(s.points_earned ?? 0),
    standardCaption: s.standard_caption || '',
    completedAt: s.completed_at || null,
    createdAt: s.created_at,
    weekKey: s.week_key,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptZone(z: any): DeliveryZone {
  return {
    id: z.id,
    name: z.name,
    subCity: z.sub_city || '',
    estimatedFee: Number(z.estimated_fee),
    notes: z.notes || '',
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptDeliveryRecord(d: any): DeliveryRecord {
  return {
    id: d.id,
    orderId: d.sale_id || d.order || d.id,
    method: d.method,
    feeMethod: d.fee_method,
    estimatedFee: Number(d.estimated_fee),
    actualFee: d.actual_fee === null || d.actual_fee === undefined ? null : Number(d.actual_fee),
    feePayer: d.fee_payer,
    zoneId: d.zone || null,
    customerPhone: d.customer_phone || '',
    customerAddress: d.customer_address || '',
    status: d.status,
    failedReason: d.failed_reason || '',
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptPromotion(p: any): Promotion {
  return {
    id: p.id,
    name: p.name,
    description: p.description || '',
    startDate: p.start_date,
    endDate: p.end_date,
    dailyStartTime: p.daily_start_time ? String(p.daily_start_time).slice(0, 5) : null,
    dailyEndTime: p.daily_end_time ? String(p.daily_end_time).slice(0, 5) : null,
    scope: p.scope,
    productIds: Array.isArray(p.products) ? p.products : [],
    categories: Array.isArray(p.categories) ? p.categories : [],
    brands: Array.isArray(p.brands) ? p.brands.map(String) : [],
    tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
    minQuantity: Number(p.min_quantity ?? 1),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tiers: Array.isArray(p.tiers) ? p.tiers.map((t: any) => ({
      id: t.id,
      minQty: Number(t.min_qty),
      maxQty: t.max_qty === null || t.max_qty === undefined ? null : Number(t.max_qty),
      discount: Number(t.discount),
    })) : [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rules: Array.isArray(p.rules) ? p.rules.map((r: any, idx: number) => ({
      id: String(r.id ?? `rule-${idx}`),
      targetType: (r.target_type || 'product') as PromotionRuleTargetType,
      productId: r.product ? String(r.product) : null,
      productName: r.product_name || '',
      productCode: r.product_code || '',
      category: r.category || '',
      brand: r.brand || '',
      sourceTag: r.source_tag || '',
      discountType: (r.discount_type || 'fixed-off') as PromotionDiscountType,
      discountValue: Number(r.discount_value ?? 0),
      displayOrder: Number(r.display_order ?? idx),
    })) : [],
    perItem: Boolean(p.per_item),
    audience: p.audience,
    discountType: (p.discount_type || 'none') as PromotionDiscountType,
    discountValue: Number(p.discount_value ?? 0),
    active: Boolean(p.active),
    isLiveNow: p.is_live_now !== undefined ? Boolean(p.is_live_now) : undefined,
    matchingProductCount: p.matching_product_count !== undefined ? Number(p.matching_product_count) : undefined,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptPromotionTargetingOptions(raw: any): PromotionTargetingOptions {
  return {
    categories: Array.isArray(raw?.categories) ? raw.categories : [],
    brands: Array.isArray(raw?.brands) ? raw.brands.map(String) : [],
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : [],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function adaptChallengeProgress(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    periodKey: String(raw.period_key ?? ''),
    currentValue: Number(raw.current_value ?? 0),
    targetValue: Number(raw.target_value ?? 1),
    percent: Number(raw.percent ?? 0),
    remaining: Number(raw.remaining ?? 0),
    achieved: Boolean(raw.achieved),
    completionsCount: Number(raw.completions_count ?? 0),
    bonusPointsAwarded: Number(raw.bonus_points_awarded ?? 0),
    achievementId: raw.achievement_id ? String(raw.achievement_id) : null,
    prizeStatus: (raw.prize_status || 'none') as ChallengeAchievement['prizeStatus'],
    rewardSummary: String(raw.reward_summary ?? ''),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptSalesChallenge(c: any): SalesChallenge {
  return {
    id: String(c.id),
    name: String(c.name ?? ''),
    description: String(c.description ?? ''),
    timeframe: (c.timeframe || 'weekly') as SalesChallenge['timeframe'],
    startDate: String(c.start_date ?? ''),
    endDate: c.end_date ? String(c.end_date) : null,
    scope: (c.scope || 'all') as SalesChallenge['scope'],
    productIds: Array.isArray(c.products) ? c.products.map(String) : [],
    categories: Array.isArray(c.categories) ? c.categories : [],
    brands: Array.isArray(c.brands) ? c.brands.map(String) : [],
    tags: Array.isArray(c.tags) ? c.tags.map(String) : [],
    targetQuantity: Number(c.target_quantity ?? 1),
    rewardType: (c.reward_type || 'bonus-points') as SalesChallenge['rewardType'],
    bonusPoints: Number(c.bonus_points ?? 0),
    pointsMultiplier: Number(c.points_multiplier ?? 1),
    prizeNote: String(c.prize_note ?? ''),
    active: Boolean(c.active),
    rewardSummary: String(c.reward_summary ?? ''),
    myProgress: adaptChallengeProgress(c.my_progress),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    resellerProgress: Array.isArray(c.reseller_progress) ? c.reseller_progress.map((row: any) => ({
      resellerId: String(row.reseller_id ?? ''),
      resellerName: String(row.reseller_name ?? ''),
      periodKey: String(row.period_key ?? ''),
      currentValue: Number(row.current_value ?? 0),
      targetValue: Number(row.target_value ?? 1),
      percent: Number(row.percent ?? 0),
      remaining: Number(row.remaining ?? 0),
      achieved: Boolean(row.achieved),
      completionsCount: Number(row.completions_count ?? 0),
      bonusPointsAwarded: Number(row.bonus_points_awarded ?? 0),
      achievementId: row.achievement_id ? String(row.achievement_id) : null,
      prizeStatus: (row.prize_status || 'none') as ChallengeAchievement['prizeStatus'],
      rewardSummary: String(row.reward_summary ?? ''),
    })) : [],
    createdAt: String(c.created_at ?? ''),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptChallengeAchievement(a: any): ChallengeAchievement {
  return {
    id: String(a.id),
    challengeId: String(a.challenge ?? ''),
    challengeName: String(a.challenge_name ?? ''),
    resellerId: String(a.reseller ?? ''),
    resellerName: String(a.reseller_name ?? ''),
    periodKey: String(a.period_key ?? ''),
    progressQuantity: Number(a.progress_quantity ?? 0),
    bonusPointsAwarded: Number(a.bonus_points_awarded ?? 0),
    prizeStatus: (a.prize_status || 'none') as ChallengeAchievement['prizeStatus'],
    prizeNoteSnapshot: String(a.prize_note_snapshot ?? ''),
    unlockedAt: String(a.unlocked_at ?? ''),
    fulfilledAt: a.fulfilled_at ? String(a.fulfilled_at) : null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptPointEntry(p: any): PointsLedgerEntry {
  return {
    id: p.id,
    resellerId: p.reseller,
    saleId: p.sale || null,
    label: p.label,
    points: Number(p.points),
    createdAt: p.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptAdjustment(a: any): EarningsAdjustment {
  return {
    id: a.id,
    resellerId: a.reseller,
    saleId: a.sale || null,
    type: a.type,
    label: a.label,
    amount: Number(a.amount),
    status: a.status,
    weekKey: a.week_key,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptSettlement(s: any): Settlement {
  return {
    id: s.id,
    weekKey: s.week_key,
    periodStart: s.period_start,
    periodEnd: s.period_end,
    status: s.status,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    lines: Array.isArray(s.lines) ? s.lines.map((l: any) => ({
      resellerId: l.reseller,
      salesTotal: Number(l.sales_total),
      resellerEarnings: Number(l.reseller_earnings),
      adjustmentsTotal: Number(l.adjustments_total),
      pointsEarned: Number(l.points_earned),
      salesCount: Number(l.sales_count),
    })) : [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    payments: Array.isArray(s.payments) ? s.payments.map((p: any) => ({
      id: p.id,
      resellerId: p.reseller,
      amount: Number(p.amount),
      kind: p.kind,
      paidAt: p.paid_at,
      note: p.note || '',
    })) : [],
    createdAt: s.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptMovement(m: any): StockMovement {
  const kindMap: Record<string, StockMovement['kind']> = {
    opening: 'arrival',
    arrival: 'arrival',
    restock: 'arrival',
    'transfer-out': 'transfer-out',
    'transfer-in': 'transfer-in',
    sale: 'sale',
    return: 'return',
  };
  return {
    id: m.id,
    productId: m.product,
    kind: kindMap[m.kind] ?? 'adjustment',
    branchId: m.branch || null,
    quantity: Number(m.quantity),
    unitPriceAtArrival: m.unit_price_at_arrival ? Number(m.unit_price_at_arrival) : undefined,
    recordedBy: m.recorded_by_name || 'Staff',
    note: m.note || '',
    createdAt: m.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptTransfer(t: any): StockTransfer {
  const statusMap: Record<string, StockTransfer['status']> = {
    draft: 'pending',
    requested: 'pending',
    approved: 'approved',
    dispatched: 'approved',
    received: 'received',
    'partially-received': 'received',
    cancelled: 'cancelled',
  };
  return {
    id: t.id,
    productId: t.product,
    fromBranchId: t.from_branch,
    toBranchId: t.to_branch,
    quantity: Number(t.quantity),
    status: statusMap[t.status] ?? 'pending',
    requestedBy: t.requested_by || 'Staff',
    note: t.note || '',
    createdAt: t.created_at,
    receivedAt: t.received_at || null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptNotification(n: any): AppNotification {
  return {
    id: n.id,
    audience: n.audience === 'reseller' ? 'reseller' : 'owner',
    resellerId: n.reseller || null,
    title: n.title,
    body: n.body,
    kind: n.kind,
    read: Boolean(n.read),
    createdAt: n.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptSettings(s: any): AppSettings {
  return {
    shopName: s.shop_name,
    ownerName: s.owner_name || '',
    phone: s.phone || '',
    currency: s.currency || 'ETB',
    lowStockThreshold: Number(s.low_stock_threshold ?? 5),
    reservationExpiryDays: Number(s.reservation_expiry_days ?? 3),
    pointsPerBirr: Number(s.points_per_birr ?? 100),
    weeklyBonusPoints: Number(s.weekly_bonus_points ?? 0),
    weeklyBonusMinPoints: Number(s.weekly_bonus_min_points ?? 0),
    weeklySettlementDay: s.weekly_settlement_day || 'Monday',
    telegramOwnerUsername: (s.telegram_owner_username || 'Aben14i').replace(/^@+/, ''),
    telegramOwnerGroupId: s.telegram_owner_group_id || '',
    telegramOwnerGroupTitle: s.telegram_owner_group_title || '',
    telegramPostingChannelId: s.telegram_posting_channel_id || '',
    telegramPostingChannelTitle: s.telegram_posting_channel_title || '',
    imageStorage: {
      provider: s.image_storage_provider || 'Cloudflare R2',
      optimizeImages: Boolean(s.optimize_images),
      maxPhotoKb: Number(s.max_photo_kb ?? 800),
      generateThumbnails: Boolean(s.generate_thumbnails),
    },
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptTelegramDeliveryStatus(d: any): TelegramDeliveryStatus {
  return {
    botConfigured: Boolean(d?.bot_configured),
    botUsername: d?.bot_username || '',
    ownerUsername: (d?.owner_username || 'Aben14i').replace(/^@+/, ''),
    groupConfigured: Boolean(d?.group_configured),
    groupTitle: d?.group_title || '',
    channelConfigured: Boolean(d?.channel_configured),
    channelId: d?.channel_id || '',
    channelTitle: d?.channel_title || '',
    ownerLinked: Boolean(d?.owner_linked),
    ownerPrivateReady: Boolean(d?.owner_private_ready),
    ownerInstruction: d?.owner_instruction || '',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    discoveredChats: Array.isArray(d?.discovered_chats) ? d.discovered_chats.map((c: any) => ({
      chatId: String(c.chat_id ?? ''),
      chatType: String(c.chat_type ?? 'channel'),
      title: String(c.title ?? ''),
      username: String(c.username ?? ''),
      botStatus: String(c.bot_status ?? ''),
      canPostMessages: Boolean(c.can_post_messages),
    })) : [],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptScheduledTelegramPost(p: any): import('@/types').ScheduledTelegramPost {
  return {
    id: String(p.id),
    productId: String(p.product),
    productName: p.product_name || '',
    productCode: p.product_code || '',
    productImageUrl: p.product_image_url || '',
    imageId: p.image ? String(p.image) : null,
    imageUrl: p.image_url || p.product_image_url || '',
    destination: p.destination || 'channel',
    targetChatId: p.target_chat_id || '',
    caption: p.caption || '',
    mode: p.mode || 'now',
    scheduledFor: p.scheduled_for || p.created_at || '',
    status: p.status || 'pending',
    attempts: Number(p.attempts ?? 0),
    sentAt: p.sent_at || null,
    cancelledAt: p.cancelled_at || null,
    telegramMessageId: p.telegram_message_id ?? null,
    errorMessage: p.error_message || '',
    createdBy: p.created_by ? String(p.created_by) : null,
    createdByName: p.created_by_name || '',
    createdAt: p.created_at || '',
    updatedAt: p.updated_at || '',
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptProductOptionGroup(g: any): ProductOptionGroup {
  return {
    id: g.id,
    name: g.name,
    description: g.description || '',
    selectionMode: g.selection_mode === 'multiple' ? 'multiple' : 'single',
    isRequired: Boolean(g.is_required),
    allowCustomNote: Boolean(g.allow_custom_note),
    applyToAll: Boolean(g.apply_to_all),
    categories: Array.isArray(g.categories) ? g.categories : [],
    productIds: Array.isArray(g.products) ? g.products : [],
    active: Boolean(g.active),
    displayOrder: Number(g.display_order ?? 0),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    choices: Array.isArray(g.choices) ? g.choices.map((c: any) => ({
      id: c.id,
      label: c.label,
      price: Number(c.price ?? 0),
      allowCustomPrice: Boolean(c.allow_custom_price),
      displayOrder: Number(c.display_order ?? 0),
      active: Boolean(c.active),
      trackedProductId: c.tracked_product || null,
      trackedProductName: c.tracked_product_name || '',
      trackedQuantityPerUnit: Number(c.tracked_quantity_per_unit ?? 1),
    })) : [],
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptWeeklyCommissionReport(r: any): WeeklyCommissionReport {
  return {
    id: r.id,
    resellerId: r.reseller,
    resellerName: r.reseller_name || '',
    resellerPhone: r.reseller_phone || '',
    weekKey: r.week_key,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    revisionNumber: Number(r.revision_number ?? 1),
    parentReportId: r.parent_report || null,
    isLatest: Boolean(r.is_latest),
    revisionReason: r.revision_reason || '',
    status: r.status,
    salesCount: Number(r.sales_count ?? 0),
    grossSalesTotal: Number(r.gross_sales_total ?? 0),
    wholesaleCostTotal: Number(r.wholesale_cost_total ?? 0),
    deductionsTotal: Number(r.deductions_total ?? 0),
    promotionBonusTotal: Number(r.promotion_bonus_total ?? 0),
    totalCommission: Number(r.total_commission ?? 0),
    earnedPoints: Number(r.earned_points ?? 0),
    bonusPoints: Number(r.bonus_points ?? 0),
    totalWeeklyPoints: Number(r.total_weekly_points ?? 0),
    bankName: r.bank_name || '',
    bankAccountNumber: r.bank_account_number || '',
    bankAccountName: r.bank_account_name || '',
    renderedMessage: r.rendered_message || '',
    submissionDestination: r.submission_destination || '',
    submittedAt: r.submitted_at || null,
    submittedByName: r.submitted_by_name || '',
    deliveryResult: (r.delivery_result && typeof r.delivery_result === 'object') ? r.delivery_result : {},
    deliveryError: r.delivery_error || '',
    reconciliationStatus: r.reconciliation_status || 'unreviewed',
    reconciliationNotes: r.reconciliation_notes || '',
    reconciledByName: r.reconciled_by_name || '',
    reconciledAt: r.reconciled_at || null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    items: Array.isArray(r.items) ? r.items.map((it: any) => ({
      id: it.id,
      saleId: it.sale || null,
      saleDate: it.sale_date,
      completedAtSnapshot: it.completed_at_snapshot,
      productName: it.product_name_snapshot,
      productCode: it.product_code_snapshot,
      quantity: Number(it.quantity ?? 1),
      sellingTotal: Number(it.selling_total ?? 0),
      costTotal: Number(it.cost_total ?? 0),
      deductionTotal: Number(it.deduction_total ?? 0),
      promotionBonus: Number(it.promotion_bonus ?? 0),
      commissionAmount: Number(it.commission_amount ?? 0),
      pointsEarned: Number(it.points_earned ?? 0),
      packagingSummary: it.packaging_summary || '',
    })) : [],
    liveComparison: r.live_comparison ? {
      liveSalesCount: Number(r.live_comparison.live_sales_count ?? 0),
      liveTotalCommission: Number(r.live_comparison.live_total_commission ?? 0),
      liveEarnedPoints: Number(r.live_comparison.live_earned_points ?? 0),
      liveBonusPoints: Number(r.live_comparison.live_bonus_points ?? 0),
      liveTotalWeeklyPoints: Number(r.live_comparison.live_total_weekly_points ?? 0),
      commissionDifference: Number(r.live_comparison.commission_difference ?? 0),
      pointsDifference: Number(r.live_comparison.points_difference ?? 0),
      hasDrift: Boolean(r.live_comparison.has_drift),
    } : null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptReward(r: any): Reward {
  return {
    id: r.id,
    name: r.name,
    description: r.description || '',
    pointsCost: Number(r.points_cost),
    active: Boolean(r.active),
    createdAt: r.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptRewardRedemption(r: any): RewardRedemption {
  return {
    id: r.id,
    rewardId: r.reward,
    rewardName: r.reward_name || '',
    resellerId: r.reseller,
    pointsSpent: Number(r.points_spent),
    status: r.status,
    createdAt: r.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptProductHistory(raw: any): ProductHistoryData {
  const s = raw?.summary ?? {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stockIn = Array.isArray(raw?.stock_in_history) ? raw.stock_in_history.map((m: any) => ({
    id: String(m.id),
    kind: String(m.kind ?? ''),
    kindLabel: String(m.kind_label ?? m.kind ?? ''),
    quantity: Number(m.quantity ?? 0),
    previousBalance: Number(m.previous_balance ?? 0),
    newBalance: Number(m.new_balance ?? 0),
    branchId: m.branch_id ? String(m.branch_id) : null,
    branchName: String(m.branch_name ?? ''),
    unitPriceAtArrival: m.unit_price_at_arrival !== null && m.unit_price_at_arrival !== undefined ? Number(m.unit_price_at_arrival) : null,
    recordedByName: String(m.recorded_by_name ?? 'System'),
    note: String(m.note ?? ''),
    createdAt: String(m.created_at ?? ''),
  })) : [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const unitSales = Array.isArray(raw?.unit_sales_history) ? raw.unit_sales_history.map((u: any) => ({
    id: String(u.id),
    saleId: String(u.sale_id),
    saleCode: String(u.sale_code ?? ''),
    unitNumber: Number(u.unit_number ?? 1),
    pieceCode: String(u.piece_code ?? ''),
    status: u.status,
    soldAt: u.sold_at ? String(u.sold_at) : null,
    createdAt: String(u.created_at ?? ''),
    branchId: u.branch_id ? String(u.branch_id) : null,
    branchName: String(u.branch_name ?? ''),
    buyerName: String(u.buyer_name ?? ''),
    buyerPhone: String(u.buyer_phone ?? ''),
    resellerId: u.reseller_id ? String(u.reseller_id) : null,
    resellerName: String(u.reseller_name ?? ''),
    salesChannel: (u.sales_channel || 'reseller-direct') as SalesChannel,
    buyingPrice: Number(u.buying_price ?? 0),
    sellingPrice: Number(u.selling_price ?? 0),
    customerUnitPrice: Number(u.customer_unit_price ?? 0),
    ownerProfit: Number(u.owner_profit ?? 0),
  })) : [];

  return {
    summary: {
      buyingPrice: Number(s.buying_price ?? 0),
      sellingPrice: Number(s.selling_price ?? 0),
      ownerProfitPerUnit: Number(s.owner_profit_per_unit ?? 0),
      totalStockIn: Number(s.total_stock_in ?? 0),
      totalUnitsSold: Number(s.total_units_sold ?? 0),
      totalPendingUnits: Number(s.total_pending_units ?? 0),
      totalReturnedUnits: Number(s.total_returned_units ?? 0),
      totalAvailable: s.total_available !== null && s.total_available !== undefined ? Number(s.total_available) : null,
      realizedOwnerProfit: Number(s.realized_owner_profit ?? 0),
    },
    stockInHistory: stockIn,
    unitSalesHistory: unitSales,
  };
}

export async function fetchProductHistory(productId: string): Promise<ProductHistoryData> {
  const raw = await apiRequest(`/products/${productId}/history/`);
  return adaptProductHistory(raw);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptLeaderboard(raw: any): ResellerLeaderboardData {
  const s = raw?.summary ?? {};
  const top = s?.top_performer;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const entries = Array.isArray(raw?.results) ? raw.results.map((r: any) => ({
    rank: Number(r.rank ?? 0),
    resellerId: String(r.reseller_id ?? ''),
    resellerName: String(r.reseller_name ?? ''),
    town: String(r.town ?? ''),
    phone: String(r.phone ?? ''),
    isActive: Boolean(r.is_active),
    isMe: Boolean(r.is_me),
    salesCount: Number(r.sales_count ?? 0),
    itemsSold: Number(r.items_sold ?? 0),
    totalRevenue: Number(r.total_revenue ?? 0),
    totalCommission: r.total_commission !== null && r.total_commission !== undefined ? Number(r.total_commission) : null,
    pointsEarned: Number(r.points_earned ?? 0),
    currentBalance: Number(r.current_balance ?? 0),
    manualSalesCount: Number(r.manual_sales_count ?? 0),
  })) : [];

  return {
    period: (raw?.period || 'week') as LeaderboardPeriod,
    periodLabel: String(raw?.period_label ?? 'This week'),
    sortBy: (raw?.sort_by || 'revenue') as LeaderboardSortBy,
    summary: {
      activeResellers: Number(s.active_resellers ?? 0),
      rankedResellers: Number(s.ranked_resellers ?? entries.length),
      totalSalesCount: Number(s.total_sales_count ?? 0),
      totalItemsSold: Number(s.total_items_sold ?? 0),
      totalRevenue: Number(s.total_revenue ?? 0),
      totalPointsEarned: Number(s.total_points_earned ?? 0),
      topPerformer: top
        ? {
            resellerId: String(top.reseller_id ?? ''),
            resellerName: String(top.reseller_name ?? ''),
            totalRevenue: Number(top.total_revenue ?? 0),
            salesCount: Number(top.sales_count ?? 0),
            itemsSold: Number(top.items_sold ?? 0),
            pointsEarned: Number(top.points_earned ?? 0),
          }
        : null,
    },
    results: entries,
  };
}

export async function fetchResellerLeaderboard(
  period: LeaderboardPeriod = 'week',
  sortBy: LeaderboardSortBy = 'revenue',
): Promise<ResellerLeaderboardData> {
  const raw = await apiRequest(`/sales/leaderboard/?period=${encodeURIComponent(period)}&sort_by=${encodeURIComponent(sortBy)}`);
  return adaptLeaderboard(raw);
}

export async function submitManualSaleEntry(input: ManualSaleEntryInput) {
  return apiRequest('/sales/manual-entry/', {
    method: 'POST',
    body: JSON.stringify({
      reseller: input.resellerId,
      ...(input.branchId ? { branch: input.branchId } : {}),
      product_name: input.productName.trim(),
      product_code: input.productCode?.trim() || '',
      quantity: input.quantity,
      unit_price: input.unitPrice.toFixed(2),
      ...(input.wholesalePrice !== undefined ? { wholesale_price: input.wholesalePrice.toFixed(2) } : {}),
      buying_price: (input.buyingPrice ?? 0).toFixed(2),
      points_per_unit: Math.max(0, Math.round(input.pointsPerUnit)),
      customer_name: input.customerName?.trim() || '',
      customer_phone: input.customerPhone?.trim() || '',
      customer_address: input.customerAddress?.trim() || '',
      customer_reference: input.customerReference?.trim() || '',
      delivery_method: input.deliveryMethod,
      delivery_fee_method: input.deliveryFeeMethod,
      delivery_fee: input.deliveryFee.toFixed(2),
      delivery_fee_payer: input.deliveryFeePayer,
      ...(input.zoneId ? { delivery_zone: input.zoneId } : {}),
      additional_expense: (input.additionalExpense ?? 0).toFixed(2),
      expense_note: input.expenseNote?.trim() || '',
      packaging_fee: (input.packagingFee ?? 0).toFixed(2),
      packaging_notes: input.packagingNotes?.trim() || '',
      complete_immediately: input.completeImmediately,
      ...(input.saleDate ? { sale_date: input.saleDate } : {}),
    }),
  });
}

export async function fetchAiStatus(): Promise<AiStatusData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await apiRequest<any>('/ai/status/');
  return {
    configured: Boolean(res?.configured),
    provider: String(res?.provider ?? 'google-gemini'),
    model: String(res?.model ?? 'gemini-2.5-flash'),
    fallbackModels: Array.isArray(res?.fallback_models) ? res.fallback_models.map(String) : [],
    freeTier: Boolean(res?.free_tier ?? true),
    setupUrl: String(res?.setup_url ?? 'https://aistudio.google.com/apikey'),
    setupHint: String(res?.setup_hint ?? ''),
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateAiProductDraft(input: {
  photo: ProductPhoto;
  hintName?: string;
  sellingPrice?: number;
  language?: AiProductDraftLanguage;
}): Promise<AiProductDraftResult> {
  const { photo, hintName, sellingPrice, language = 'en' } = input;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let raw: any;

  if (photo.file) {
    const file = await optimizeImageForUpload(photo.file);
    const formData = new FormData();
    formData.append('image', file);
    if (hintName?.trim()) formData.append('hint_name', hintName.trim());
    if (sellingPrice !== undefined && sellingPrice > 0) {
      formData.append('selling_price', sellingPrice.toFixed(2));
    }
    formData.append('language', language);
    raw = await apiRequest('/ai/draft-product/', { method: 'POST', body: formData });
  } else {
    const payload: Record<string, unknown> = { language };
    if (UUID_RE.test(photo.id)) {
      payload.image_id = photo.id;
    } else if (photo.url && /^https?:\/\//i.test(photo.url)) {
      payload.image_url = photo.url;
    } else {
      throw new Error('Selected photo is local-only and cannot be sent to AI.');
    }
    if (hintName?.trim()) payload.hint_name = hintName.trim();
    if (sellingPrice !== undefined && sellingPrice > 0) {
      payload.selling_price = sellingPrice.toFixed(2);
    }
    raw = await apiRequest('/ai/draft-product/', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  const m = raw?.meta ?? {};
  return {
    name: String(raw?.name ?? ''),
    category: (raw?.category || 'Other') as ProductCategory,
    brand: String(raw?.brand ?? ''),
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : [],
    description: String(raw?.description ?? ''),
    telegramCaption: String(raw?.telegram_caption ?? ''),
    meta: {
      provider: String(m.provider ?? 'google-gemini'),
      model: String(m.model ?? 'gemini-2.5-flash'),
      freeTier: Boolean(m.free_tier ?? true),
      latencyMs: Number(m.latency_ms ?? 0),
      promptTokens: Number(m.prompt_tokens ?? 0),
      outputTokens: Number(m.output_tokens ?? 0),
      totalTokens: Number(m.total_tokens ?? 0),
    },
  };
}
