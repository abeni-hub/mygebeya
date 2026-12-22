import { optimizeImageForUpload } from './image';
import type {
  AppNotification,
  AppSettings,
  Branch,
  DeliveryRecord,
  DeliveryZone,
  EarningsAdjustment,
  Order,
  PointsLedgerEntry,
  Product,
  ProductCategory,
  ProductPhoto,
  Promotion,
  Reservation,
  Reseller,
  Reward,
  RewardRedemption,
  Role,
  Sale,
  Settlement,
  StockMovement,
  StockTransfer,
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
      data = { detail: text };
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
    points: Number(p.points ?? 0),
    quantity: p.stock_mode === 'availability-only' ? null : (p.quantity ?? 0),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    branchStock: Array.isArray(p.branch_stock) ? p.branch_stock.map((bs: any) => ({ branchId: bs.branch_id, quantity: Number(bs.available_quantity ?? 0) })) : [],
    stockMode: p.stock_mode,
    status: p.status === 'active' ? 'available' : 'sold-out',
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
    joinedAt: u.reseller_profile?.joined_at || u.date_joined.slice(0, 10),
    status: u.is_active ? 'active' : 'inactive',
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
  const first = Array.isArray(o.items) ? o.items[0] : null;
  return {
    id: o.id,
    productId: first?.product ?? '',
    resellerId: o.reseller,
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    customerAddress: o.customer_address || '',
    quantity: Number(first?.quantity ?? 1),
    unitPrice: Number(first?.unit_price ?? 0),
    status: o.order_status === 'cancelled' ? 'cancelled' : 'confirmed',
    createdAt: o.created_at,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function adaptSale(s: any): Sale {
  return {
    id: s.id,
    productId: s.product,
    resellerId: s.reseller,
    customerName: s.customer_name,
    customerPhone: s.customer_phone || '',
    quantity: Number(s.quantity),
    unitPrice: Number(s.unit_price),
    wholesalePrice: Number(s.wholesale_price),
    deliveryMethod: s.delivery_method,
    deliveryFeeMethod: s.delivery_fee_method,
    deliveryFee: Number(s.delivery_fee),
    deliveryFeePayer: s.delivery_fee_payer,
    deliveryZoneId: s.delivery_zone || null,
    deliveryStatus: s.delivery_status,
    status: s.status === 'completed' ? 'completed' : 'pending-approval',
    pointsEarned: Number(s.points_earned ?? 0),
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
    scope: p.scope,
    productIds: Array.isArray(p.products) ? p.products : [],
    categories: Array.isArray(p.categories) ? p.categories : [],
    minQuantity: Number(p.min_quantity ?? 1),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tiers: Array.isArray(p.tiers) ? p.tiers.map((t: any) => ({
      id: t.id,
      minQty: Number(t.min_qty),
      maxQty: t.max_qty === null || t.max_qty === undefined ? null : Number(t.max_qty),
      discount: Number(t.discount),
    })) : [],
    perItem: Boolean(p.per_item),
    audience: p.audience,
    active: Boolean(p.active),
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
    weeklySettlementDay: s.weekly_settlement_day || 'Monday',
    imageStorage: {
      provider: s.image_storage_provider || 'Cloudflare R2',
      optimizeImages: Boolean(s.optimize_images),
      maxPhotoKb: Number(s.max_photo_kb ?? 800),
      generateThumbnails: Boolean(s.generate_thumbnails),
    },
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
