import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AppNotification,
  AppSettings,
  Branch,
  ChallengeAchievement,
  DeliveryRecord,
  DeliveryZone,
  EarningsAdjustment,
  InShopCheckoutInput,
  LeaderboardPeriod,
  LeaderboardSortBy,
  ManualSaleEntryInput,
  Order,
  PointsLedgerEntry,
  Product,
  ProductHistoryData,
  ProductOptionGroup,
  ProductTelegramPostInput,
  Promotion,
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
  ScheduledTelegramPost,
  Settlement,
  SettlementLine,
  StockMovement,
  StockTransfer,
  TelegramDeliveryStatus,
  TelegramVerifyGroupResult,
  WeeklyCommissionReport,
} from '@/types';
import {
  adaptAdjustment,
  adaptBranch,
  adaptChallengeAchievement,
  adaptDeliveryRecord,
  adaptMovement,
  adaptNotification,
  adaptOrder,
  adaptPointEntry,
  adaptProduct,
  adaptProductOptionGroup,
  adaptPromotion,
  adaptPromotionTargetingOptions,
  adaptReservation,
  adaptReseller,
  adaptReward,
  adaptRewardRedemption,
  adaptSale,
  adaptSalesChallenge,
  adaptScheduledTelegramPost,
  adaptSettings,
  adaptSettlement,
  adaptTelegramDeliveryStatus,
  adaptTransfer,
  adaptWeeklyCommissionReport,
  adaptZone,
  apiRequest,
  clearTokens,
  fetchAllPages,
  fetchProductHistory,
  fetchResellerLeaderboard,
  submitManualSaleEntry,
  getAccessToken,
  getRefreshToken,
  loginWithPassword,
  logoutSession,
  reorderProductImages,
  saveMyBankDetails,
  setPrimaryProductImage,
  unlinkTelegramAccount,
  updateTelegramNotifications,
  uploadProductPhoto,
  verifyTelegramOwnerGroup,
  verifyTelegramPrivateChat,
  detectTelegramChats as detectTelegramChatsApi,
  type DetectTelegramChatsResponse,
  type ApiUser,
} from '@/lib/api';
import { uid, weekKeyOf, weekRange } from '@/lib/format';

export interface Toast {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export interface NewSaleInput {
  productId: string;
  branchId?: string;
  quantity: number;
  unitPrice: number;
  customerName?: string;
  customerPhone: string;
  customerReference?: string;
  deliveryMethod: 'pickup' | 'delivery';
  deliveryFeeMethod: 'included' | 'separate' | 'custom';
  deliveryFee: number;
  deliveryFeePayer: 'customer' | 'reseller' | 'owner';
  zoneId: string | null;
  customerAddress: string;
  selectedOptions?: { groupId: string; choiceId: string; price?: number }[];
  packagingNotes?: string;
  extraPackagingFee?: number;
  additionalExpense?: number;
  expenseNote?: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'StockHub',
  ownerName: '',
  phone: '',
  currency: 'ETB',
  lowStockThreshold: 5,
  reservationExpiryDays: 3,
  pointsPerBirr: 100,
  weeklyBonusPoints: 0,
  weeklyBonusMinPoints: 0,
  weeklySettlementDay: 'Monday',
  telegramOwnerUsername: 'Aben14i',
  telegramOwnerGroupId: '',
  telegramOwnerGroupTitle: '',
  telegramPostingChannelId: '',
  telegramPostingChannelTitle: '',
  imageStorage: {
    provider: 'Cloudflare R2',
    optimizeImages: true,
    maxPhotoKb: 800,
    generateThumbnails: true,
  },
};

interface StoreValue {
  // auth
  currentUser: ApiUser | null;
  authChecked: boolean;
  signedOut: boolean;
  login: (identifier: string, password: string) => Promise<ApiUser>;
  logout: () => Promise<void>;
  hydrateFromUser: (user: ApiUser) => Promise<void>;
  refreshData: () => Promise<void>;
  // data
  products: Product[];
  resellers: Reseller[];
  reservations: Reservation[];
  orders: Order[];
  sales: Sale[];
  adjustments: EarningsAdjustment[];
  pointsLedger: PointsLedgerEntry[];
  rewards: Reward[];
  rewardRedemptions: RewardRedemption[];
  settlements: Settlement[];
  zones: DeliveryZone[];
  deliveryRecords: DeliveryRecord[];
  promotions: Promotion[];
  promotionTargetingOptions: PromotionTargetingOptions;
  challenges: SalesChallenge[];
  challengeAchievements: ChallengeAchievement[];
  leaderboard: ResellerLeaderboardData | null;
  notifications: AppNotification[];
  settings: AppSettings;
  branches: Branch[];
  movements: StockMovement[];
  transfers: StockTransfer[];
  productOptionGroups: ProductOptionGroup[];
  weeklyReports: WeeklyCommissionReport[];
  telegramDeliveryStatus: TelegramDeliveryStatus | null;
  scheduledTelegramPosts: ScheduledTelegramPost[];
  initialLoading: boolean;
  // active user scope
  role: Role;
  currentResellerId: string;
  currentBranchId: string;
  setRole: (r: Role) => void;
  setCurrentResellerId: (id: string) => void;
  setCurrentBranchId: (id: string) => void;
  // toasts
  toasts: Toast[];
  pushToast: (kind: Toast['kind'], message: string) => void;
  dismissToast: (id: string) => void;
  // product actions
  saveProduct: (p: Product, telegramPost?: ProductTelegramPostInput) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  loadProductHistory: (productId: string) => Promise<ProductHistoryData>;
  refreshScheduledPosts: () => Promise<void>;
  createScheduledPost: (input: {
    productId: string;
    imageId?: string | null;
    destination: ScheduledTelegramPost['destination'];
    targetChatId?: string;
    caption?: string;
    mode: ScheduledTelegramPost['mode'];
    scheduledFor?: string;
  }) => Promise<ScheduledTelegramPost>;
  updateScheduledPost: (
    postId: string,
    input: {
      imageId?: string | null;
      destination?: ScheduledTelegramPost['destination'];
      targetChatId?: string;
      caption?: string;
      mode?: ScheduledTelegramPost['mode'];
      scheduledFor?: string;
    },
  ) => Promise<ScheduledTelegramPost>;
  sendScheduledPostNow: (postId: string) => Promise<ScheduledTelegramPost>;
  cancelScheduledPost: (postId: string) => Promise<ScheduledTelegramPost>;
  processDueScheduledPosts: () => Promise<number>;
  updateStock: (id: string, mode: Product['stockMode'], quantity: number | null, status: Product['status'], branchId?: string) => Promise<void>;
  saveOptionGroup: (input: {
    id?: string;
    name: string;
    description?: string;
    selectionMode: 'single' | 'multiple';
    isRequired: boolean;
    allowCustomNote: boolean;
    applyToAll: boolean;
    categories: string[];
    productIds: string[];
    active: boolean;
    displayOrder?: number;
    choices: {
      label: string;
      price?: number;
      allowCustomPrice?: boolean;
      trackedProductId?: string | null;
      trackedQuantityPerUnit?: number;
      active?: boolean;
    }[];
  }) => Promise<ProductOptionGroup>;
  deleteOptionGroup: (id: string) => Promise<void>;
  seedDefaultOptionGroups: () => Promise<void>;
  // reservation actions
  requestReservation: (productId: string, quantity: number, customerName: string, customerPhone: string, note: string, branchId?: string) => Promise<void>;
  setReservationStatus: (id: string, status: Reservation['status']) => Promise<void>;
  // sale & in-shop actions
  recordSale: (input: NewSaleInput) => Promise<Sale>;
  recordManualSale: (input: ManualSaleEntryInput) => Promise<Sale>;
  loadLeaderboard: (period?: LeaderboardPeriod, sortBy?: LeaderboardSortBy) => Promise<ResellerLeaderboardData>;
  recordInShopCheckout: (input: InShopCheckoutInput) => Promise<{ order: Order; sales: Sale[] }>;
  correctSaleAttribution: (saleId: string, payload: { salesChannel: SalesChannel; resellerId: string | null; reason: string }) => Promise<Sale>;
  correctOrderAttribution: (orderId: string, payload: { salesChannel: SalesChannel; resellerId: string | null; reason: string }) => Promise<Order>;
  updateSaleDelivery: (saleId: string, status: Sale['deliveryStatus']) => Promise<void>;
  setOrderStatus: (id: string, status: Order['status']) => Promise<void>;
  // commission reports & bank info
  generateCommissionReport: (input?: {
    periodStart?: string;
    periodEnd?: string;
    resellerId?: string;
    refresh?: boolean;
  }) => Promise<WeeklyCommissionReport>;
  submitCommissionReport: (
    reportId: string,
    destination: 'owner-username' | 'owner-group' | 'owner-private' | 'both',
  ) => Promise<WeeklyCommissionReport>;
  reviseCommissionReport: (reportId: string, reason: string) => Promise<WeeklyCommissionReport>;
  reconcileCommissionReport: (
    reportId: string,
    reconciliationStatus: 'matched' | 'discrepancy',
    notes: string,
  ) => Promise<WeeklyCommissionReport>;
  saveBankDetails: (input: { bankName: string; bankAccountNumber: string; bankAccountName: string }) => Promise<void>;
  verifyOwnerTelegramGroup: (chatId?: string) => Promise<TelegramVerifyGroupResult>;
  verifyTelegramPostingChannel: (chatId?: string) => Promise<TelegramVerifyGroupResult>;
  verifyOwnerPrivateTelegram: () => Promise<{ ok: boolean; owner_linked: boolean; owner_private_ready: boolean; detail: string }>;
  detectTelegramChats: (input?: { chatInput?: string; saveAsDefault?: boolean }) => Promise<DetectTelegramChatsResponse>;
  // resellers
  addReseller: (r: Omit<Reseller, 'id' | 'joinedAt' | 'status'> & { password?: string }) => Promise<void>;
  saveReseller: (r: Reseller) => Promise<void>;
  setResellerStatus: (id: string, status: Reseller['status']) => Promise<void>;
  // zones
  saveZone: (z: DeliveryZone) => Promise<void>;
  deleteZone: (id: string) => Promise<void>;
  // promotions & challenges
  savePromotion: (p: Promotion) => Promise<void>;
  deletePromotion: (id: string) => Promise<void>;
  saveChallenge: (c: SalesChallenge) => Promise<void>;
  deleteChallenge: (id: string) => Promise<void>;
  fulfillChallengePrize: (achievementId: string) => Promise<void>;
  // adjustments
  addAdjustment: (a: Omit<EarningsAdjustment, 'id' | 'status'>) => Promise<void>;
  setAdjustmentStatus: (id: string, status: EarningsAdjustment['status']) => Promise<void>;
  // settlements
  approveSettlement: (id: string) => Promise<void>;
  recordPayment: (settlementId: string, resellerId: string, amount: number, kind: 'full' | 'partial', note: string) => Promise<void>;
  createSettlement: (weekKey: string) => Promise<Settlement | null>;
  // notifications
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: (audience: AppNotification['audience']) => Promise<void>;
  // settings
  updateSettings: (s: AppSettings) => Promise<void>;
  // rewards & points
  saveReward: (r: Omit<Reward, 'createdAt'>) => Promise<void>;
  deleteReward: (id: string) => Promise<void>;
  redeemReward: (rewardId: string) => Promise<void>;
  transitionRedemption: (id: string, status: 'approved' | 'fulfilled' | 'rejected') => Promise<void>;
  adjustPoints: (resellerId: string, points: number, label: string) => Promise<void>;
  // telegram account prefs
  toggleTelegramNotifications: (enabled: boolean) => Promise<void>;
  unlinkTelegram: () => Promise<void>;
  // branches & stock ops
  saveBranch: (b: Branch) => Promise<void>;
  setBranchActive: (id: string, active: boolean) => Promise<void>;
  recordArrival: (input: { productId: string; branchId: string; quantity: number; unitPrice: number; note: string }) => Promise<void>;
  requestTransfer: (input: { productId: string; fromBranchId: string; toBranchId: string; quantity: number; note: string }) => Promise<void>;
  setTransferStatus: (id: string, status: StockTransfer['status']) => Promise<void>;
  adjustStock: (input: { productId: string; branchId: string | null; delta: number; note: string; kind?: StockMovement['kind']; logOnly?: boolean }) => Promise<void>;
  setBranchQuantity: (productId: string, branchId: string, quantity: number) => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function settlementLineFor(
  resellerId: string,
  week: string,
  sales: Sale[],
  adjustments: EarningsAdjustment[],
  pointsLedger: PointsLedgerEntry[],
): SettlementLine {
  const weekSales = sales.filter((s) => s.resellerId === resellerId && s.weekKey === week && s.status === 'completed');
  const salesTotal = weekSales.reduce((sum, s) => sum + s.wholesalePrice * s.quantity, 0);
  const resellerEarnings = weekSales.reduce((sum, s) => sum + resellerEarningsOf(s), 0);
  const weekAdj = adjustments.filter((a) => a.resellerId === resellerId && a.weekKey === week && a.status === 'approved');
  const adjustmentsTotal = weekAdj.reduce((sum, a) => sum + (a.type === 'bonus' ? a.amount : -a.amount), 0);
  const pointsEarned = pointsLedger
    .filter((p) => p.resellerId === resellerId && weekKeyOf(new Date(p.createdAt)) === week)
    .reduce((sum, p) => sum + p.points, 0);
  return { resellerId, salesTotal, resellerEarnings, adjustmentsTotal, pointsEarned, salesCount: weekSales.length };
}

export function resellerEarningsOf(sale: Sale): number {
  if (!sale.resellerId && sale.salesChannel === 'direct-shop') return 0;
  if (typeof sale.resellerEarning === 'number') return sale.resellerEarning;
  const margin = (sale.unitPrice - sale.wholesalePrice) * sale.quantity;
  const feeCost = sale.deliveryFeePayer === 'reseller' ? sale.deliveryFee : 0;
  return margin - feeCost - (sale.additionalExpense ?? 0) - (sale.packagingFee ?? 0);
}

export function saleTotalOf(sale: Pick<Sale, 'unitPrice' | 'quantity'>): number {
  return sale.unitPrice * sale.quantity;
}

export function ownerDueOf(sale: Sale): number {
  if (typeof sale.ownerDue === 'number') return sale.ownerDue;
  return sale.wholesalePrice * sale.quantity + (sale.packagingFee ?? 0);
}

export function ownerProfitOf(sale: Pick<Sale, 'buyingPrice' | 'sellingPrice' | 'wholesalePrice' | 'quantity' | 'ownerProfit'>): number {
  if (typeof sale.ownerProfit === 'number') return sale.ownerProfit;
  const sp = sale.sellingPrice !== undefined && sale.sellingPrice > 0 ? sale.sellingPrice : sale.wholesalePrice;
  const bp = sale.buyingPrice ?? 0;
  return Math.round((sp - bp) * sale.quantity * 100) / 100;
}

function isUuid(id: string | undefined | null): boolean {
  return Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<ApiUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [signedOut, setSignedOut] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [adjustments, setAdjustments] = useState<EarningsAdjustment[]>([]);
  const [pointsLedger, setPointsLedger] = useState<PointsLedgerEntry[]>([]);
  const [rewards, setRewards] = useState<Reward[]>([]);
  const [rewardRedemptions, setRewardRedemptions] = useState<RewardRedemption[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [deliveryRecords, setDeliveryRecords] = useState<DeliveryRecord[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [promotionTargetingOptions, setPromotionTargetingOptions] = useState<PromotionTargetingOptions>({
    categories: ['Watches', 'Perfumes', 'Glasses', 'Accessories', 'Other'],
    brands: [],
    tags: ['Turkey Perfumes', 'Arabic Perfumes', 'Original Perfumes', 'Ibraq Perfumes', 'Outsourced Watches'],
  });
  const [challenges, setChallenges] = useState<SalesChallenge[]>([]);
  const [challengeAchievements, setChallengeAchievements] = useState<ChallengeAchievement[]>([]);
  const [leaderboard, setLeaderboard] = useState<ResellerLeaderboardData | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [productOptionGroups, setProductOptionGroups] = useState<ProductOptionGroup[]>([]);
  const [weeklyReports, setWeeklyReports] = useState<WeeklyCommissionReport[]>([]);
  const [telegramDeliveryStatus, setTelegramDeliveryStatus] = useState<TelegramDeliveryStatus | null>(null);
  const [scheduledTelegramPosts, setScheduledTelegramPosts] = useState<ScheduledTelegramPost[]>([]);
  const [initialLoading, setInitialLoading] = useState(false);
  const loadedUserIdRef = useRef<string | null>(null);
  const lastSyncAtRef = useRef<number>(0);

  const [roleOverride, setRoleOverride] = useState<Role | null>(null);
  const [currentResellerId, setCurrentResellerId] = useState('');
  const [currentBranchId, setCurrentBranchId] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);

  const role: Role = roleOverride ?? currentUser?.role ?? 'reseller';

  const pushToast = useCallback((kind: Toast['kind'], message: string) => {
    const id = uid('toast');
    setToasts((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadWorkspaceData = useCallback(async (user: ApiUser, showSkeleton = true) => {
    lastSyncAtRef.current = Date.now();
    if (showSkeleton) setInitialLoading(true);
    try {
      const canViewInventoryOps = user.role !== 'reseller';
      const [
        rawProducts,
        rawBranches,
        rawSettings,
        rawReservations,
        rawOrders,
        rawSales,
        rawZones,
        rawDeliveries,
        rawPromos,
        rawPoints,
        rawRewards,
        rawRedemptions,
        rawAdjustments,
        rawSettlements,
        rawNotifications,
        rawResellers,
        rawMovements,
        rawTransfers,
        rawOptionGroups,
        rawWeeklyReports,
        rawDeliveryStatus,
        rawScheduledPosts,
        rawPromoMeta,
        rawChallenges,
        rawChallengeAchievements,
        rawLeaderboard,
      ] = await Promise.all([
        fetchAllPages('/products/?include_sold_out=true'),
        fetchAllPages('/branches/'),
        apiRequest('/organizations/settings/').catch(() => null),
        fetchAllPages('/reservations/'),
        fetchAllPages('/orders/'),
        fetchAllPages('/sales/'),
        fetchAllPages('/delivery-locations/'),
        fetchAllPages('/delivery/'),
        fetchAllPages('/promotions/'),
        fetchAllPages('/points/'),
        fetchAllPages('/rewards/'),
        fetchAllPages('/reward-redemptions/'),
        fetchAllPages('/adjustments/'),
        fetchAllPages('/settlements/'),
        fetchAllPages('/notifications/'),
        user.role !== 'reseller' ? fetchAllPages<ApiUser>('/users/?role=reseller').catch(() => [] as ApiUser[]) : Promise.resolve([] as ApiUser[]),
        canViewInventoryOps ? fetchAllPages('/stock-movements/') : Promise.resolve([]),
        canViewInventoryOps ? fetchAllPages('/stock-transfers/') : Promise.resolve([]),
        fetchAllPages('/product-options/').catch(() => []),
        (user.role === 'owner' || user.role === 'reseller')
          ? fetchAllPages('/weekly-commission-reports/').catch(() => [])
          : Promise.resolve([]),
        apiRequest('/integrations/telegram/delivery-status/').catch(() => null),
        canViewInventoryOps ? fetchAllPages('/integrations/telegram/scheduled-posts/').catch(() => []) : Promise.resolve([]),
        apiRequest('/promotions/targeting-options/').catch(() => null),
        fetchAllPages('/challenges/').catch(() => []),
        fetchAllPages('/challenge-achievements/').catch(() => []),
        fetchResellerLeaderboard('week', 'revenue').catch(() => null),
      ]);

      const adaptedBranches = rawBranches.map(adaptBranch);
      setProducts(rawProducts.map(adaptProduct));
      setBranches(adaptedBranches);
      if (adaptedBranches.length > 0) {
        setCurrentBranchId((prev) => (prev && adaptedBranches.some((b) => b.id === prev) ? prev : adaptedBranches[0].id));
      }
      if (rawSettings) setSettings(adaptSettings(rawSettings));
      setReservations(rawReservations.map(adaptReservation));
      setOrders(rawOrders.map(adaptOrder));
      setSales(rawSales.map(adaptSale));
      setZones(rawZones.map(adaptZone));
      setDeliveryRecords(rawDeliveries.map(adaptDeliveryRecord));
      setPromotions(rawPromos.map(adaptPromotion));
      if (rawPromoMeta) setPromotionTargetingOptions(adaptPromotionTargetingOptions(rawPromoMeta));
      setChallenges(rawChallenges.map(adaptSalesChallenge));
      setChallengeAchievements(rawChallengeAchievements.map(adaptChallengeAchievement));
      if (rawLeaderboard) setLeaderboard(rawLeaderboard);
      setPointsLedger(rawPoints.map(adaptPointEntry));
      setRewards(rawRewards.map(adaptReward));
      setRewardRedemptions(rawRedemptions.map(adaptRewardRedemption));
      setAdjustments(rawAdjustments.map(adaptAdjustment));
      setSettlements(rawSettlements.map(adaptSettlement));
      setNotifications(rawNotifications.map(adaptNotification));
      setMovements(rawMovements.map(adaptMovement));
      setTransfers(rawTransfers.map(adaptTransfer));
      setProductOptionGroups(rawOptionGroups.map(adaptProductOptionGroup));
      setWeeklyReports(rawWeeklyReports.map(adaptWeeklyCommissionReport));
      setScheduledTelegramPosts(rawScheduledPosts.map(adaptScheduledTelegramPost));
      if (rawDeliveryStatus) setTelegramDeliveryStatus(adaptTelegramDeliveryStatus(rawDeliveryStatus));

      if (user.role !== 'reseller') {
        setResellers(rawResellers.map(adaptReseller));
      } else {
        setResellers([adaptReseller(user)]);
        setCurrentResellerId(user.id);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      if (showSkeleton) setInitialLoading(false);
    }
  }, [pushToast]);

  const hydrateFromUser = useCallback(async (user: ApiUser) => {
    setSignedOut(false);
    setCurrentUser(user);
    setRoleOverride(user.role);
    if (user.role === 'reseller') {
      setCurrentResellerId(user.id);
    }
    setAuthChecked(true);
    const isFirstLoad = loadedUserIdRef.current !== user.id;
    loadedUserIdRef.current = user.id;
    await loadWorkspaceData(user, isFirstLoad);
  }, [loadWorkspaceData]);

  const refreshData = useCallback(async () => {
    if (currentUser) {
      await loadWorkspaceData(currentUser, false);
    }
  }, [currentUser, loadWorkspaceData]);

  useEffect(() => {
    if (!currentUser) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - lastSyncAtRef.current < 20_000) return;
      void loadWorkspaceData(currentUser, false);
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [currentUser, loadWorkspaceData]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      const hasToken = Boolean(getAccessToken() || getRefreshToken());
      if (!hasToken) {
        if (active) setAuthChecked(true);
        return;
      }
      try {
        const me = await apiRequest<ApiUser>('/auth/me/');
        if (active) await hydrateFromUser(me);
      } catch {
        clearTokens();
        if (active) {
          setCurrentUser(null);
          setAuthChecked(true);
        }
      }
    };
    void init();
    return () => { active = false; };
  }, [hydrateFromUser]);

  const login = useCallback(async (identifier: string, password: string) => {
    const res = await loginWithPassword(identifier, password);
    await hydrateFromUser(res.user);
    return res.user;
  }, [hydrateFromUser]);

  const logout = useCallback(async () => {
    await logoutSession();
    loadedUserIdRef.current = null;
    setSignedOut(true);
    setCurrentUser(null);
    setRoleOverride(null);
    setProducts([]);
    setBranches([]);
    setSales([]);
    setReservations([]);
    setOrders([]);
    setRewards([]);
    setRewardRedemptions([]);
    setSettlements([]);
    setNotifications([]);
  }, []);

  const runMutation = useCallback(async <T,>(fn: () => Promise<T>, successMessage?: string): Promise<T> => {
    try {
      const result = await fn();
      if (successMessage) pushToast('success', successMessage);
      return result;
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Request failed.');
      throw err;
    }
  }, [pushToast]);

  // ---- products ----
  const saveProduct = useCallback(async (p: Product, telegramPost?: ProductTelegramPostInput) => {
    const saved = await runMutation(async () => {
      const isExisting = isUuid(p.id) && products.some((x) => x.id === p.id);
      let targetProductId = p.id;
      let stockChanged = false;

      if (isExisting) {
        const existing = products.find((x) => x.id === p.id);
        const effSelling = p.sellingPrice !== undefined && p.sellingPrice > 0 ? p.sellingPrice : p.wholesalePrice;
        const effBuying = p.buyingPrice !== undefined ? Math.max(0, p.buyingPrice) : 0;
        await apiRequest(`/products/${p.id}/`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: p.name,
            description: p.description,
            category: p.category || '',
            brand: p.brand || '',
            tags: p.tags ?? [],
            buying_price: effBuying.toFixed(2),
            selling_price: effSelling.toFixed(2),
            wholesale_price: effSelling.toFixed(2),
            points: p.points,
            assigned_resellers: p.assignedResellerIds ?? [],
            is_reseller_exclusive: Boolean(p.isResellerExclusive),
          }),
        });

        const keepIds = new Set(p.photos.map((ph) => ph.id));
        const toDelete = (existing?.photos ?? []).filter((oldPh) => isUuid(oldPh.id) && !keepIds.has(oldPh.id));
        await Promise.all(
          toDelete.map((oldPh) => apiRequest(`/product-images/${oldPh.id}/`, { method: 'DELETE' })),
        );

        const resolvedEntries = await Promise.all(
          p.photos.map(async (ph, idx) => {
            if (!ph.file && isUuid(ph.id)) {
              const prevPh = existing?.photos.find((oldPh) => oldPh.id === ph.id);
              if (prevPh && ph.angle && prevPh.angle !== ph.angle) {
                await apiRequest(`/product-images/${ph.id}/`, {
                  method: 'PATCH',
                  body: JSON.stringify({ angle: ph.angle }),
                });
              }
              return { id: ph.id, isMain: Boolean(ph.isMain) };
            }
            const id = await uploadProductPhoto(p.id, ph, idx);
            return { id, isMain: Boolean(ph.isMain) };
          }),
        );

        const orderedIds = resolvedEntries.map((x) => x.id);
        const primaryUuid = resolvedEntries.find((x) => x.isMain)?.id ?? orderedIds[0];
        if (orderedIds.length > 0) {
          await reorderProductImages(p.id, orderedIds);
          if (primaryUuid) await setPrimaryProductImage(primaryUuid);
        }

        if (p.stockMode === 'exact' && p.branchStock.length > 0) {
          for (const bs of p.branchStock) {
            const prevQty = existing?.branchStock.find((x) => x.branchId === bs.branchId)?.quantity ?? 0;
            const delta = bs.quantity - prevQty;
            if (delta !== 0) {
              stockChanged = true;
              await apiRequest('/stock-movements/adjust/', {
                method: 'POST',
                body: JSON.stringify({
                  product: p.id,
                  branch: bs.branchId,
                  delta,
                  kind: 'adjustment',
                  note: 'Product edit stock adjustment',
                }),
              });
            }
          }
        }
      } else {
        const initQty = p.stockMode === 'exact' ? (p.quantity ?? 0) : 0;
        const effSelling = p.sellingPrice !== undefined && p.sellingPrice > 0 ? p.sellingPrice : p.wholesalePrice;
        const effBuying = p.buyingPrice !== undefined ? Math.max(0, p.buyingPrice) : 0;
        const primaryBranchId =
          p.branchStock[0]?.branchId || (initQty > 0 ? currentBranchId || branches[0]?.id || null : null);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const created = await apiRequest<any>('/products/', {
          method: 'POST',
          body: JSON.stringify({
            name: p.name,
            description: p.description,
            category: p.category || '',
            brand: p.brand || '',
            tags: p.tags ?? [],
            buying_price: effBuying.toFixed(2),
            selling_price: effSelling.toFixed(2),
            wholesale_price: effSelling.toFixed(2),
            points: p.points,
            stock_mode: p.stockMode || 'exact',
            branch_id: primaryBranchId,
            initial_quantity: initQty,
            note: 'Initial stock',
            assigned_resellers: p.assignedResellerIds ?? [],
            is_reseller_exclusive: Boolean(p.isResellerExclusive),
          }),
        });
        targetProductId = created.id;
        stockChanged = initQty > 0;
        if (p.photos.length > 0) {
          const uploadedIds = await Promise.all(
            p.photos.map((ph, idx) => uploadProductPhoto(created.id, ph, idx)),
          );
          const primaryIdx = Math.max(0, p.photos.findIndex((ph) => ph.isMain));
          const needsReorder = p.photos.length > 1 && uploadedIds.length > 1;
          if (needsReorder) await reorderProductImages(created.id, uploadedIds);
          if (uploadedIds[primaryIdx]) await setPrimaryProductImage(uploadedIds[primaryIdx]);
        }
      }

      // Fetch only the saved product (and movements if stock changed) instead of reloading all 18 endpoints
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const fresh = adaptProduct(await apiRequest<any>(`/products/${targetProductId}/`));
      setProducts((prev) =>
        isExisting ? prev.map((x) => (x.id === fresh.id ? fresh : x)) : [fresh, ...prev],
      );
      if (stockChanged && currentUser?.role !== 'reseller') {
        void fetchAllPages('/stock-movements/')
          .then((rows) => setMovements(rows.map(adaptMovement)))
          .catch(() => {});
      }
      return fresh;
    }, telegramPost?.enabled ? undefined : `Product "${p.name}" saved.`);

    if (telegramPost?.enabled) {
      const coverId = telegramPost.imageId || saved.photos.find((ph) => ph.isMain)?.id || saved.photos[0]?.id || undefined;
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawPost = await apiRequest<any>('/integrations/telegram/scheduled-posts/', {
          method: 'POST',
          body: JSON.stringify({
            product: saved.id,
            ...(coverId ? { image: coverId } : {}),
            destination: telegramPost.destination,
            target_chat_id: telegramPost.targetChatId.trim(),
            caption: telegramPost.caption.trim(),
            mode: telegramPost.mode,
            ...(telegramPost.mode === 'scheduled' && telegramPost.scheduledFor
              ? { scheduled_for: new Date(telegramPost.scheduledFor).toISOString() }
              : {}),
          }),
        });
        const adaptedPost = adaptScheduledTelegramPost(rawPost);
        setScheduledTelegramPosts((prev) => [adaptedPost, ...prev.filter((x) => x.id !== adaptedPost.id)]);
        if (adaptedPost.status === 'sent') {
          pushToast('success', `Product "${saved.name}" saved and posted to Telegram!`);
        } else if (adaptedPost.status === 'failed') {
          pushToast('error', `Product "${saved.name}" saved, but Telegram post failed: ${adaptedPost.errorMessage || 'check Scheduled Posts queue'}`);
        } else {
          pushToast('success', `Product "${saved.name}" saved and Telegram post scheduled.`);
        }
      } catch (err) {
        pushToast(
          'error',
          `Product "${saved.name}" saved, but Telegram scheduling failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
        );
      }
    }
  }, [branches, currentBranchId, currentUser?.role, products, pushToast, runMutation]);

  const deleteProduct = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/products/${id}/`, { method: 'DELETE' });
      setProducts((prev) => prev.filter((x) => x.id !== id));
    }, 'Product removed.');
  }, [runMutation]);

  const loadProductHistory = useCallback(async (productId: string): Promise<ProductHistoryData> => {
    return fetchProductHistory(productId);
  }, []);

  const refreshScheduledPosts = useCallback(async () => {
    if (currentUser?.role === 'reseller') return;
    const rows = await fetchAllPages('/integrations/telegram/scheduled-posts/');
    setScheduledTelegramPosts(rows.map(adaptScheduledTelegramPost));
  }, [currentUser?.role]);

  const createScheduledPost = useCallback(async (input: {
    productId: string;
    imageId?: string | null;
    destination: ScheduledTelegramPost['destination'];
    targetChatId?: string;
    caption?: string;
    mode: ScheduledTelegramPost['mode'];
    scheduledFor?: string;
  }): Promise<ScheduledTelegramPost> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await runMutation(async () => apiRequest<any>('/integrations/telegram/scheduled-posts/', {
      method: 'POST',
      body: JSON.stringify({
        product: input.productId,
        ...(input.imageId ? { image: input.imageId } : {}),
        destination: input.destination,
        target_chat_id: input.targetChatId ?? '',
        caption: input.caption ?? '',
        mode: input.mode,
        ...(input.mode === 'scheduled' && input.scheduledFor
          ? { scheduled_for: new Date(input.scheduledFor).toISOString() }
          : {}),
      }),
    }));
    const adapted = adaptScheduledTelegramPost(raw);
    setScheduledTelegramPosts((prev) => [adapted, ...prev.filter((x) => x.id !== adapted.id)]);
    if (adapted.status === 'sent') {
      pushToast('success', 'Posted to Telegram!');
    } else if (adapted.status === 'failed') {
      pushToast('error', adapted.errorMessage || 'Telegram delivery failed.');
    } else {
      pushToast('success', 'Telegram post scheduled.');
    }
    return adapted;
  }, [pushToast, runMutation]);

  const updateScheduledPost = useCallback(async (
    postId: string,
    input: {
      imageId?: string | null;
      destination?: ScheduledTelegramPost['destination'];
      targetChatId?: string;
      caption?: string;
      mode?: ScheduledTelegramPost['mode'];
      scheduledFor?: string;
    },
  ): Promise<ScheduledTelegramPost> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await runMutation(async () => apiRequest<any>(`/integrations/telegram/scheduled-posts/${postId}/`, {
      method: 'PATCH',
      body: JSON.stringify({
        ...(input.imageId !== undefined ? { image: input.imageId } : {}),
        ...(input.destination !== undefined ? { destination: input.destination } : {}),
        ...(input.targetChatId !== undefined ? { target_chat_id: input.targetChatId } : {}),
        ...(input.caption !== undefined ? { caption: input.caption } : {}),
        ...(input.mode !== undefined ? { mode: input.mode } : {}),
        ...(input.scheduledFor ? { scheduled_for: new Date(input.scheduledFor).toISOString() } : {}),
      }),
    }), 'Scheduled post updated.');
    const adapted = adaptScheduledTelegramPost(raw);
    setScheduledTelegramPosts((prev) => prev.map((x) => (x.id === adapted.id ? adapted : x)));
    return adapted;
  }, [runMutation]);

  const sendScheduledPostNow = useCallback(async (postId: string): Promise<ScheduledTelegramPost> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await runMutation(async () => apiRequest<any>(`/integrations/telegram/scheduled-posts/${postId}/send-now/`, {
      method: 'POST',
      body: JSON.stringify({}),
    }));
    const adapted = adaptScheduledTelegramPost(raw);
    setScheduledTelegramPosts((prev) => prev.map((x) => (x.id === adapted.id ? adapted : x)));
    if (adapted.status === 'sent') {
      pushToast('success', 'Scheduled post published to Telegram!');
    } else if (adapted.status === 'failed') {
      pushToast('error', adapted.errorMessage || 'Telegram delivery failed.');
    }
    return adapted;
  }, [pushToast, runMutation]);

  const cancelScheduledPost = useCallback(async (postId: string): Promise<ScheduledTelegramPost> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = await runMutation(async () => apiRequest<any>(`/integrations/telegram/scheduled-posts/${postId}/cancel/`, {
      method: 'POST',
      body: JSON.stringify({}),
    }), 'Scheduled post cancelled.');
    const adapted = adaptScheduledTelegramPost(raw);
    setScheduledTelegramPosts((prev) => prev.map((x) => (x.id === adapted.id ? adapted : x)));
    return adapted;
  }, [runMutation]);

  const processDueScheduledPosts = useCallback(async (): Promise<number> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await apiRequest<any>('/integrations/telegram/scheduled-posts/process-due/', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await refreshScheduledPosts();
    return Number(res?.processed_count ?? 0);
  }, [refreshScheduledPosts]);

  const setBranchQuantity = useCallback(async (productId: string, branchId: string, quantity: number) => {
    const product = products.find((p) => p.id === productId);
    const prevQty = product?.branchStock.find((x) => x.branchId === branchId)?.quantity ?? 0;
    const delta = quantity - prevQty;
    if (delta === 0) return;
    await runMutation(async () => {
      await apiRequest('/stock-movements/adjust/', {
        method: 'POST',
        body: JSON.stringify({
          product: productId,
          branch: branchId,
          delta,
          kind: 'adjustment',
          note: 'Manual stock correction',
        }),
      });
      await refreshData();
    }, 'Stock updated.');
  }, [products, refreshData, runMutation]);

  const updateStock = useCallback(async (
    id: string,
    mode: Product['stockMode'],
    quantity: number | null,
    status: Product['status'],
    branchId?: string,
  ) => {
    await runMutation(async () => {
      const product = products.find((p) => p.id === id);
      const backendStatus = status === 'available' ? 'active' : 'sold-out';
      await apiRequest(`/products/${id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ stock_mode: mode, status: backendStatus }),
      });
      if (mode === 'exact' && quantity !== null && product) {
        const targetBranch = branchId || product.branchStock[0]?.branchId || currentBranchId || branches[0]?.id;
        if (targetBranch) {
          const prevQty = product.branchStock.find((x) => x.branchId === targetBranch)?.quantity ?? 0;
          const delta = quantity - prevQty;
          if (delta !== 0) {
            await apiRequest('/stock-movements/adjust/', {
              method: 'POST',
              body: JSON.stringify({
                product: id,
                branch: targetBranch,
                delta,
                kind: 'adjustment',
                note: 'Inventory inline update',
              }),
            });
          }
        }
      }
      await refreshData();
    }, 'Stock updated.');
  }, [branches, currentBranchId, products, refreshData, runMutation]);

  // ---- reservations ----
  const requestReservation = useCallback(async (
    productId: string,
    quantity: number,
    customerName: string,
    customerPhone: string,
    note: string,
    branchId?: string,
  ) => {
    await runMutation(async () => {
      const product = products.find((p) => p.id === productId);
      const stockedBranch = product?.branchStock.find((b) => b.quantity >= quantity)?.branchId
        ?? product?.branchStock[0]?.branchId
        ?? currentBranchId
        ?? branches[0]?.id;
      await apiRequest('/reservations/', {
        method: 'POST',
        body: JSON.stringify({
          product: productId,
          branch: branchId || stockedBranch,
          quantity,
          customer_name: customerName,
          customer_phone: customerPhone,
          note,
        }),
      });
      await refreshData();
    }, 'Reservation request sent.');
  }, [branches, currentBranchId, products, refreshData, runMutation]);

  const setReservationStatus = useCallback(async (id: string, status: Reservation['status']) => {
    const actionMap: Record<string, string> = {
      approved: 'approve',
      rejected: 'reject',
      expired: 'cancel',
    };
    const action = actionMap[status] ?? 'cancel';
    await runMutation(async () => {
      await apiRequest(`/reservations/${id}/${action}/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, `Reservation ${status}.`);
  }, [refreshData, runMutation]);

  // ---- sales ----
  const recordSale = useCallback(async (input: NewSaleInput): Promise<Sale> => {
    return runMutation(async () => {
      const product = products.find((p) => p.id === input.productId);
      const branchId = input.branchId
        || product?.branchStock.find((b) => b.quantity >= input.quantity)?.branchId
        || product?.branchStock[0]?.branchId
        || currentBranchId
        || branches[0]?.id;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await apiRequest<any>('/sales/', {
        method: 'POST',
        body: JSON.stringify({
          product: input.productId,
          branch: branchId,
          quantity: input.quantity,
          unit_price: input.unitPrice.toFixed(2),
          customer_name: input.customerName?.trim() || '',
          customer_phone: input.customerPhone.trim(),
          customer_reference: input.customerReference ?? '',
          delivery_method: input.deliveryMethod,
          delivery_fee_method: input.deliveryFeeMethod,
          delivery_fee: input.deliveryFee.toFixed(2),
          delivery_fee_payer: input.deliveryFeePayer,
          delivery_zone: input.zoneId,
          customer_address: input.customerAddress,
          complete_immediately: input.deliveryMethod === 'pickup',
          selected_options: (input.selectedOptions ?? []).map((o) => ({
            group_id: o.groupId,
            choice_id: o.choiceId,
            ...(o.price !== undefined ? { price: Number(o.price).toFixed(2) } : {}),
          })),
          packaging_notes: input.packagingNotes ?? '',
          extra_packaging_fee: (input.extraPackagingFee ?? 0).toFixed(2),
          additional_expense: (input.additionalExpense ?? 0).toFixed(2),
          expense_note: input.expenseNote ?? '',
        }),
      });
      await refreshData();
      return adaptSale(created);
    }, 'Sale recorded.');
  }, [branches, currentBranchId, products, refreshData, runMutation]);

  const recordManualSale = useCallback(async (input: ManualSaleEntryInput): Promise<Sale> => {
    return runMutation(async () => {
      const created = await submitManualSaleEntry(input);
      await refreshData();
      return adaptSale(created);
    }, `Manual sale for "${input.productName.trim()}" logged.`);
  }, [refreshData, runMutation]);

  const loadLeaderboard = useCallback(async (
    period: LeaderboardPeriod = 'week',
    sortBy: LeaderboardSortBy = 'revenue',
  ): Promise<ResellerLeaderboardData> => {
    const data = await fetchResellerLeaderboard(period, sortBy);
    setLeaderboard(data);
    return data;
  }, []);

  const recordInShopCheckout = useCallback(async (input: InShopCheckoutInput): Promise<{ order: Order; sales: Sale[] }> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const res = await apiRequest<any>('/sales/in-shop-checkout/', {
        method: 'POST',
        body: JSON.stringify({
          sales_channel: input.salesChannel,
          reseller: input.salesChannel === 'direct-shop' ? null : input.resellerId,
          branch: input.branchId,
          customer_name: input.customerName?.trim() || '',
          customer_phone: input.customerPhone.trim(),
          customer_address: input.customerAddress,
          customer_reference: input.customerReference,
          delivery_method: input.deliveryMethod,
          delivery_fee_method: input.deliveryFeeMethod,
          delivery_fee: input.deliveryFee.toFixed(2),
          delivery_fee_payer: input.deliveryFeePayer,
          delivery_zone: input.zoneId,
          complete_immediately: input.completeImmediately ?? input.deliveryMethod === 'pickup',
          items: input.items.map((it) => ({
            product: it.productId,
            quantity: it.quantity,
            unit_price: it.unitPrice.toFixed(2),
            additional_expense: (it.additionalExpense ?? 0).toFixed(2),
            expense_note: it.expenseNote ?? '',
            selected_options: (it.selectedOptions ?? []).map((o) => ({
              group_id: o.groupId,
              choice_id: o.choiceId,
              ...(o.price !== undefined ? { price: Number(o.price).toFixed(2) } : {}),
            })),
            packaging_notes: it.packagingNotes ?? '',
            extra_packaging_fee: (it.extraPackagingFee ?? 0).toFixed(2),
          })),
        }),
      });
      await refreshData();
      return {
        order: adaptOrder(res.order),
        sales: Array.isArray(res.sales) ? res.sales.map(adaptSale) : [],
      };
    }, 'In-shop transaction recorded.');
  }, [refreshData, runMutation]);

  const correctSaleAttribution = useCallback(async (
    saleId: string,
    payload: { salesChannel: SalesChannel; resellerId: string | null; reason: string },
  ): Promise<Sale> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updated = await apiRequest<any>(`/sales/${saleId}/correct-attribution/`, {
        method: 'POST',
        body: JSON.stringify({
          sales_channel: payload.salesChannel,
          reseller: payload.salesChannel === 'direct-shop' ? null : payload.resellerId,
          reason: payload.reason,
        }),
      });
      await refreshData();
      return adaptSale(updated);
    }, 'Sale attribution updated.');
  }, [refreshData, runMutation]);

  const correctOrderAttribution = useCallback(async (
    orderId: string,
    payload: { salesChannel: SalesChannel; resellerId: string | null; reason: string },
  ): Promise<Order> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const updated = await apiRequest<any>(`/orders/${orderId}/correct-attribution/`, {
        method: 'POST',
        body: JSON.stringify({
          sales_channel: payload.salesChannel,
          reseller: payload.salesChannel === 'direct-shop' ? null : payload.resellerId,
          reason: payload.reason,
        }),
      });
      await refreshData();
      return adaptOrder(updated);
    }, 'Order attribution updated.');
  }, [refreshData, runMutation]);

  const saveOptionGroup = useCallback(async (input: {
    id?: string;
    name: string;
    description?: string;
    selectionMode: 'single' | 'multiple';
    isRequired: boolean;
    allowCustomNote: boolean;
    applyToAll: boolean;
    categories: string[];
    productIds: string[];
    active: boolean;
    displayOrder?: number;
    choices: {
      label: string;
      price?: number;
      allowCustomPrice?: boolean;
      trackedProductId?: string | null;
      trackedQuantityPerUnit?: number;
      active?: boolean;
    }[];
  }): Promise<ProductOptionGroup> => {
    return runMutation(async () => {
      const payload = {
        name: input.name,
        description: input.description ?? '',
        selection_mode: input.selectionMode,
        is_required: input.isRequired,
        allow_custom_note: input.allowCustomNote,
        apply_to_all: input.applyToAll,
        categories: input.categories,
        products: input.productIds,
        active: input.active,
        display_order: input.displayOrder ?? 0,
        choices: input.choices.map((c, idx) => ({
          label: c.label,
          price: (c.price ?? 0).toFixed(2),
          allow_custom_price: Boolean(c.allowCustomPrice),
          display_order: idx,
          active: c.active ?? true,
          tracked_product: c.trackedProductId || null,
          tracked_quantity_per_unit: c.trackedQuantityPerUnit ?? 1,
        })),
      };
      const isExisting = isUuid(input.id) && productOptionGroups.some((g) => g.id === input.id);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const saved = await apiRequest<any>(isExisting ? `/product-options/${input.id}/` : '/product-options/', {
        method: isExisting ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      });
      const adapted = adaptProductOptionGroup(saved);
      setProductOptionGroups((prev) =>
        isExisting ? prev.map((x) => (x.id === adapted.id ? adapted : x)) : [...prev, adapted],
      );
      return adapted;
    }, `Option group "${input.name}" saved.`);
  }, [productOptionGroups, runMutation]);

  const deleteOptionGroup = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/product-options/${id}/`, { method: 'DELETE' });
      setProductOptionGroups((prev) => prev.filter((g) => g.id !== id));
    }, 'Packaging option group removed.');
  }, [runMutation]);

  const seedDefaultOptionGroups = useCallback(async () => {
    await runMutation(async () => {
      const rows = await apiRequest<unknown[]>('/product-options/seed-defaults/', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (Array.isArray(rows)) {
        setProductOptionGroups(rows.map(adaptProductOptionGroup));
      } else {
        await refreshData();
      }
    }, 'Default Watch, Perfume, Glasses, and Gift Wrapping options added.');
  }, [refreshData, runMutation]);

  const generateCommissionReport = useCallback(async (input?: {
    periodStart?: string;
    periodEnd?: string;
    resellerId?: string;
    refresh?: boolean;
  }): Promise<WeeklyCommissionReport> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = await apiRequest<any>('/weekly-commission-reports/generate/', {
        method: 'POST',
        body: JSON.stringify({
          ...(input?.periodStart ? { period_start: input.periodStart } : {}),
          ...(input?.periodEnd ? { period_end: input.periodEnd } : {}),
          ...(input?.resellerId ? { reseller: input.resellerId } : {}),
          refresh: input?.refresh ?? true,
        }),
      });
      const adapted = adaptWeeklyCommissionReport(raw);
      setWeeklyReports((prev) => {
        const rest = prev.filter((r) => r.id !== adapted.id);
        return [adapted, ...rest];
      });
      return adapted;
    });
  }, [runMutation]);

  const submitCommissionReport = useCallback(async (
    reportId: string,
    destination: 'owner-username' | 'owner-group' | 'owner-private' | 'both',
  ): Promise<WeeklyCommissionReport> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = await apiRequest<any>(`/weekly-commission-reports/${reportId}/submit/`, {
        method: 'POST',
        body: JSON.stringify({ destination }),
      });
      const adapted = adaptWeeklyCommissionReport(raw);
      setWeeklyReports((prev) => prev.map((r) => (r.id === adapted.id ? adapted : r)));
      pushToast('success', destination === 'owner-username' ? 'Report marked sent and opened in Telegram.' : 'Weekly commission report sent to Telegram.');
      return adapted;
    } catch (err) {
      // Reload report list so FAILED delivery state & error reason from server are immediately shown
      await refreshData();
      pushToast('error', err instanceof Error ? err.message : 'Telegram delivery failed.');
      throw err;
    }
  }, [pushToast, refreshData]);

  const reviseCommissionReport = useCallback(async (reportId: string, reason: string): Promise<WeeklyCommissionReport> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = await apiRequest<any>(`/weekly-commission-reports/${reportId}/revise/`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      await refreshData();
      return adaptWeeklyCommissionReport(raw);
    }, 'Revision created from live sales.');
  }, [refreshData, runMutation]);

  const reconcileCommissionReport = useCallback(async (
    reportId: string,
    reconciliationStatus: 'matched' | 'discrepancy',
    notes: string,
  ): Promise<WeeklyCommissionReport> => {
    return runMutation(async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const raw = await apiRequest<any>(`/weekly-commission-reports/${reportId}/reconcile/`, {
        method: 'POST',
        body: JSON.stringify({
          reconciliation_status: reconciliationStatus,
          reconciliation_notes: notes,
        }),
      });
      const adapted = adaptWeeklyCommissionReport(raw);
      setWeeklyReports((prev) => prev.map((r) => (r.id === adapted.id ? adapted : r)));
      return adapted;
    }, 'Report reconciliation updated.');
  }, [runMutation]);

  const saveBankDetails = useCallback(async (input: {
    bankName: string;
    bankAccountNumber: string;
    bankAccountName: string;
  }) => {
    await runMutation(async () => {
      const updatedUser = await saveMyBankDetails(input);
      setCurrentUser(updatedUser);
      setResellers((prev) => prev.map((r) => (r.id === updatedUser.id ? adaptReseller(updatedUser) : r)));
    }, 'Bank account details saved.');
  }, [runMutation]);

  const verifyOwnerTelegramGroup = useCallback(async (chatId?: string): Promise<TelegramVerifyGroupResult> => {
    return runMutation(async () => {
      const res = await verifyTelegramOwnerGroup(chatId, 'group');
      const statusRaw = await apiRequest('/integrations/telegram/delivery-status/').catch(() => null);
      if (statusRaw) setTelegramDeliveryStatus(adaptTelegramDeliveryStatus(statusRaw));
      return res;
    });
  }, [runMutation]);

  const verifyTelegramPostingChannel = useCallback(async (chatId?: string): Promise<TelegramVerifyGroupResult> => {
    return runMutation(async () => {
      const res = await verifyTelegramOwnerGroup(chatId, 'channel');
      const statusRaw = await apiRequest('/integrations/telegram/delivery-status/').catch(() => null);
      if (statusRaw) setTelegramDeliveryStatus(adaptTelegramDeliveryStatus(statusRaw));
      return res;
    });
  }, [runMutation]);

  const verifyOwnerPrivateTelegram = useCallback(async () => {
    return runMutation(async () => {
      const res = await verifyTelegramPrivateChat();
      const statusRaw = await apiRequest('/integrations/telegram/delivery-status/').catch(() => null);
      if (statusRaw) setTelegramDeliveryStatus(adaptTelegramDeliveryStatus(statusRaw));
      return res;
    });
  }, [runMutation]);

  const detectTelegramChats = useCallback(async (input?: { chatInput?: string; saveAsDefault?: boolean }): Promise<DetectTelegramChatsResponse> => {
    return runMutation(async () => {
      const res = await detectTelegramChatsApi(input);
      setTelegramDeliveryStatus(res.deliveryStatus);
      setSettings((prev) => ({
        ...prev,
        ...(res.deliveryStatus.channelId ? { telegramPostingChannelId: res.deliveryStatus.channelId } : {}),
        ...(res.deliveryStatus.channelTitle ? { telegramPostingChannelTitle: res.deliveryStatus.channelTitle } : {}),
        ...(res.deliveryStatus.groupTitle ? { telegramOwnerGroupTitle: res.deliveryStatus.groupTitle } : {}),
      }));
      return res;
    });
  }, [runMutation]);

  const updateSaleDelivery = useCallback(async (saleId: string, status: Sale['deliveryStatus']) => {
    await runMutation(async () => {
      if (status === 'returned') {
        const sale = sales.find((s) => s.id === saleId);
        await apiRequest(`/sales/${saleId}/return/`, {
          method: 'POST',
          body: JSON.stringify({ quantity: sale?.quantity ?? 1, physical_returned: true, reason: 'Marked returned' }),
        });
      } else {
        await apiRequest(`/sales/${saleId}/delivery-status/`, {
          method: 'POST',
          body: JSON.stringify({ delivery_status: status }),
        });
      }
      await refreshData();
    }, 'Delivery status updated.');
  }, [refreshData, runMutation, sales]);

  const setOrderStatus = useCallback(async (id: string, status: Order['status']) => {
    await runMutation(async () => {
      await apiRequest(`/orders/${id}/status/`, {
        method: 'POST',
        body: JSON.stringify({ order_status: status }),
      });
      await refreshData();
    }, `Order ${status}.`);
  }, [refreshData, runMutation]);

  // ---- resellers ----
  const addReseller = useCallback(async (r: Omit<Reseller, 'id' | 'joinedAt' | 'status'> & { password?: string }) => {
    await runMutation(async () => {
      await apiRequest('/users/', {
        method: 'POST',
        body: JSON.stringify({
          full_name: r.name,
          phone: r.phone,
          town: r.town,
          telegram_username: (r.telegramUsername ?? '').trim().replace(/^@+/, ''),
          role: 'reseller',
          password: r.password && r.password.length >= 8 ? r.password : 'ResellerPass123!',
          is_active: true,
        }),
      });
      await refreshData();
    }, `Reseller "${r.name}" added.`);
  }, [refreshData, runMutation]);

  const saveReseller = useCallback(async (r: Reseller) => {
    await runMutation(async () => {
      await apiRequest(`/users/${r.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({
          full_name: r.name,
          phone: r.phone,
          town: r.town,
          telegram_username: (r.telegramUsername ?? '').trim().replace(/^@+/, ''),
        }),
      });
      await refreshData();
    }, `Reseller "${r.name}" saved.`);
  }, [refreshData, runMutation]);

  const setResellerStatus = useCallback(async (id: string, status: Reseller['status']) => {
    await runMutation(async () => {
      await apiRequest(`/users/${id}/${status === 'active' ? 'activate' : 'deactivate'}/`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshData();
    }, status === 'active' ? 'Reseller approved / activated.' : 'Reseller deactivated.');
  }, [refreshData, runMutation]);

  // ---- zones ----
  const saveZone = useCallback(async (z: DeliveryZone) => {
    await runMutation(async () => {
      const isExisting = isUuid(z.id) && zones.some((x) => x.id === z.id);
      const payload = {
        name: z.name,
        sub_city: z.subCity,
        estimated_fee: z.estimatedFee.toFixed(2),
        notes: z.notes,
        active: true,
      };
      if (isExisting) {
        await apiRequest(`/delivery-locations/${z.id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/delivery-locations/', { method: 'POST', body: JSON.stringify(payload) });
      }
      await refreshData();
    }, 'Delivery area saved.');
  }, [refreshData, runMutation, zones]);

  const deleteZone = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/delivery-locations/${id}/`, { method: 'DELETE' });
      await refreshData();
    }, 'Delivery area removed.');
  }, [refreshData, runMutation]);

  // ---- promotions & challenges ----
  const savePromotion = useCallback(async (p: Promotion) => {
    await runMutation(async () => {
      const isExisting = isUuid(p.id) && promotions.some((x) => x.id === p.id);
      const payload = {
        name: p.name,
        description: p.description,
        start_date: p.startDate,
        end_date: p.endDate,
        daily_start_time: p.dailyStartTime || null,
        daily_end_time: p.dailyEndTime || null,
        scope: p.scope,
        products: p.scope === 'custom-bundle' || p.scope === 'categories' ? [] : p.productIds,
        categories: p.scope === 'categories' ? p.categories : [],
        brands: p.scope === 'categories' ? (p.brands ?? []) : [],
        tags: p.scope === 'categories' ? (p.tags ?? []) : [],
        min_quantity: p.minQuantity,
        per_item: p.perItem,
        audience: p.audience,
        discount_type: p.discountType,
        discount_value: (p.discountValue ?? 0).toFixed(2),
        active: p.active,
        tiers: p.audience === 'customer-discount' ? [] : p.tiers.map((t) => ({
          min_qty: t.minQty,
          max_qty: t.maxQty,
          discount: t.discount.toFixed(2),
        })),
        rules: p.scope === 'custom-bundle' ? p.rules.map((r, idx) => ({
          target_type: r.targetType,
          product: r.targetType === 'product' ? r.productId : null,
          category: r.targetType === 'category' ? r.category : '',
          brand: r.targetType === 'brand' ? r.brand : '',
          source_tag: r.targetType === 'tag' ? r.sourceTag : '',
          discount_type: r.discountType,
          discount_value: (r.discountValue ?? 0).toFixed(2),
          display_order: idx,
        })) : [],
      };
      if (isExisting) {
        await apiRequest(`/promotions/${p.id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/promotions/', { method: 'POST', body: JSON.stringify(payload) });
      }
      await refreshData();
    }, 'Promotion saved.');
  }, [promotions, refreshData, runMutation]);

  const deletePromotion = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/promotions/${id}/`, { method: 'DELETE' });
      await refreshData();
    }, 'Promotion deleted.');
  }, [refreshData, runMutation]);

  const saveChallenge = useCallback(async (c: SalesChallenge) => {
    await runMutation(async () => {
      const isExisting = isUuid(c.id) && challenges.some((x) => x.id === c.id);
      const payload = {
        name: c.name,
        description: c.description,
        timeframe: c.timeframe,
        start_date: c.startDate,
        end_date: c.endDate || null,
        scope: c.scope,
        products: c.scope === 'single-product' || c.scope === 'products' ? c.productIds : [],
        categories: c.scope === 'categories' ? c.categories : [],
        brands: c.scope === 'categories' ? (c.brands ?? []) : [],
        tags: c.scope === 'categories' ? (c.tags ?? []) : [],
        target_quantity: c.targetQuantity,
        reward_type: c.rewardType,
        bonus_points: c.bonusPoints,
        points_multiplier: c.pointsMultiplier.toFixed(2),
        prize_note: c.prizeNote,
        active: c.active,
      };
      if (isExisting) {
        await apiRequest(`/challenges/${c.id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/challenges/', { method: 'POST', body: JSON.stringify(payload) });
      }
      await refreshData();
    }, `Challenge "${c.name}" saved.`);
  }, [challenges, refreshData, runMutation]);

  const deleteChallenge = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/challenges/${id}/`, { method: 'DELETE' });
      await refreshData();
    }, 'Challenge removed.');
  }, [refreshData, runMutation]);

  const fulfillChallengePrize = useCallback(async (achievementId: string) => {
    await runMutation(async () => {
      await apiRequest(`/challenge-achievements/${achievementId}/fulfill/`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await refreshData();
    }, 'Challenge prize marked fulfilled.');
  }, [refreshData, runMutation]);

  // ---- adjustments ----
  const addAdjustment = useCallback(async (a: Omit<EarningsAdjustment, 'id' | 'status'>) => {
    await runMutation(async () => {
      await apiRequest('/adjustments/', {
        method: 'POST',
        body: JSON.stringify({
          reseller: a.resellerId,
          sale: a.saleId,
          type: a.type,
          label: a.label,
          amount: a.amount.toFixed(2),
          week_key: a.weekKey,
        }),
      });
      await refreshData();
    }, 'Adjustment submitted for approval.');
  }, [refreshData, runMutation]);

  const setAdjustmentStatus = useCallback(async (id: string, status: EarningsAdjustment['status']) => {
    const action = status === 'approved' ? 'approve' : 'reject';
    await runMutation(async () => {
      await apiRequest(`/adjustments/${id}/${action}/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, `Adjustment ${status}.`);
  }, [refreshData, runMutation]);

  // ---- settlements ----
  const createSettlement = useCallback(async (weekKey: string): Promise<Settlement | null> => {
    return runMutation(async () => {
      const wr = weekRange(weekKey);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await apiRequest<any>('/settlements/generate/', {
        method: 'POST',
        body: JSON.stringify({
          period_start: wr.start,
          period_end: wr.end,
          week_key: weekKey,
        }),
      });
      await refreshData();
      return adaptSettlement(created);
    }, `Draft settlement generated for ${weekKey}.`);
  }, [refreshData, runMutation]);

  const approveSettlement = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/settlements/${id}/approve/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, 'Settlement approved.');
  }, [refreshData, runMutation]);

  const recordPayment = useCallback(async (settlementId: string, resellerId: string, amount: number, _kind: 'full' | 'partial', note: string) => {
    await runMutation(async () => {
      await apiRequest(`/settlements/${settlementId}/record-payment/`, {
        method: 'POST',
        body: JSON.stringify({
          reseller: resellerId,
          amount: amount.toFixed(2),
          payment_method: 'bank-transfer',
          note,
        }),
      });
      await refreshData();
    }, `Payment of ${amount} ETB recorded.`);
  }, [refreshData, runMutation]);

  // ---- notifications ----
  const markNotificationRead = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/notifications/${id}/mark-read/`, { method: 'POST', body: JSON.stringify({}) });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    });
  }, [runMutation]);

  const markAllNotificationsRead = useCallback(async () => {
    await runMutation(async () => {
      await apiRequest('/notifications/mark-all-read/', { method: 'POST', body: JSON.stringify({}) });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    }, 'All notifications marked read.');
  }, [runMutation]);

  const updateSettings = useCallback(async (s: AppSettings) => {
    await runMutation(async () => {
      const updated = await apiRequest('/organizations/settings/', {
        method: 'PATCH',
        body: JSON.stringify({
          shop_name: s.shopName,
          owner_name: s.ownerName,
          phone: s.phone,
          currency: s.currency,
          low_stock_threshold: s.lowStockThreshold,
          reservation_expiry_days: s.reservationExpiryDays,
          points_per_birr: s.pointsPerBirr,
          weekly_bonus_points: s.weeklyBonusPoints,
          weekly_bonus_min_points: s.weeklyBonusMinPoints,
          weekly_settlement_day: s.weeklySettlementDay,
          telegram_owner_username: s.telegramOwnerUsername.trim().replace(/^@+/, ''),
          telegram_owner_group_id: s.telegramOwnerGroupId,
          telegram_owner_group_title: s.telegramOwnerGroupTitle,
          telegram_posting_channel_id: s.telegramPostingChannelId,
          telegram_posting_channel_title: s.telegramPostingChannelTitle,
          image_storage_provider: s.imageStorage.provider,
          optimize_images: s.imageStorage.optimizeImages,
          max_photo_kb: s.imageStorage.maxPhotoKb,
          generate_thumbnails: s.imageStorage.generateThumbnails,
        }),
      });
      setSettings(adaptSettings(updated));
      const statusRaw = await apiRequest('/integrations/telegram/delivery-status/').catch(() => null);
      if (statusRaw) setTelegramDeliveryStatus(adaptTelegramDeliveryStatus(statusRaw));
    }, 'Settings saved.');
  }, [runMutation]);

  // ---- branches & stock ops ----
  const saveBranch = useCallback(async (b: Branch) => {
    await runMutation(async () => {
      const isExisting = isUuid(b.id) && branches.some((x) => x.id === b.id);
      const payload = {
        name: b.name,
        area: b.area,
        phone: b.phone,
        staff_name: b.staffName,
        active: b.active,
      };
      if (isExisting) {
        await apiRequest(`/branches/${b.id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/branches/', { method: 'POST', body: JSON.stringify(payload) });
      }
      await refreshData();
    }, `Branch "${b.name}" saved.`);
  }, [branches, refreshData, runMutation]);

  const setBranchActive = useCallback(async (id: string, active: boolean) => {
    await runMutation(async () => {
      await apiRequest(`/branches/${id}/${active ? 'activate' : 'deactivate'}/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, active ? 'Branch activated.' : 'Branch deactivated.');
  }, [refreshData, runMutation]);

  const recordArrival = useCallback(async (input: { productId: string; branchId: string; quantity: number; unitPrice: number; note: string }) => {
    await runMutation(async () => {
      await apiRequest('/stock-batches/receive/', {
        method: 'POST',
        body: JSON.stringify({
          product: input.productId,
          branch: input.branchId,
          quantity: input.quantity,
          ...(input.unitPrice > 0 ? { unit_price: input.unitPrice.toFixed(2) } : {}),
          note: input.note,
        }),
      });
      await refreshData();
    }, `Arrival recorded — ${input.quantity} unit(s).`);
  }, [refreshData, runMutation]);

  const requestTransfer = useCallback(async (input: { productId: string; fromBranchId: string; toBranchId: string; quantity: number; note: string }) => {
    await runMutation(async () => {
      await apiRequest('/stock-transfers/', {
        method: 'POST',
        body: JSON.stringify({
          product: input.productId,
          from_branch: input.fromBranchId,
          to_branch: input.toBranchId,
          quantity: input.quantity,
          note: input.note,
        }),
      });
      await refreshData();
    }, 'Transfer requested.');
  }, [refreshData, runMutation]);

  const setTransferStatus = useCallback(async (id: string, status: StockTransfer['status']) => {
    await runMutation(async () => {
      if (status === 'approved') {
        await apiRequest(`/stock-transfers/${id}/approve/`, { method: 'POST', body: JSON.stringify({}) });
      } else if (status === 'cancelled') {
        await apiRequest(`/stock-transfers/${id}/cancel/`, { method: 'POST', body: JSON.stringify({}) });
      } else if (status === 'received') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const current = await apiRequest<any>(`/stock-transfers/${id}/`);
        if (current.status !== 'dispatched') {
          await apiRequest(`/stock-transfers/${id}/dispatch/`, { method: 'POST', body: JSON.stringify({}) });
        }
        await apiRequest(`/stock-transfers/${id}/receive/`, { method: 'POST', body: JSON.stringify({}) });
      }
      await refreshData();
    }, `Transfer ${status}.`);
  }, [refreshData, runMutation]);

  const adjustStock = useCallback(async (input: { productId: string; branchId: string | null; delta: number; note: string; kind?: StockMovement['kind']; logOnly?: boolean }) => {
    if (input.logOnly || !input.branchId || input.delta === 0) return;
    await runMutation(async () => {
      await apiRequest('/stock-movements/adjust/', {
        method: 'POST',
        body: JSON.stringify({
          product: input.productId,
          branch: input.branchId,
          delta: input.delta,
          kind: input.kind ?? 'adjustment',
          note: input.note,
        }),
      });
      await refreshData();
    }, 'Stock adjustment recorded.');
  }, [refreshData, runMutation]);

  // ---- rewards & points ----
  const saveReward = useCallback(async (r: Omit<Reward, 'createdAt'>) => {
    await runMutation(async () => {
      const isExisting = isUuid(r.id) && rewards.some((x) => x.id === r.id);
      const payload = { name: r.name, description: r.description, points_cost: r.pointsCost, active: r.active };
      if (isExisting) {
        await apiRequest(`/rewards/${r.id}/`, { method: 'PATCH', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/rewards/', { method: 'POST', body: JSON.stringify(payload) });
      }
      await refreshData();
    }, `Reward "${r.name}" saved.`);
  }, [refreshData, rewards, runMutation]);

  const deleteReward = useCallback(async (id: string) => {
    await runMutation(async () => {
      await apiRequest(`/rewards/${id}/`, { method: 'DELETE' });
      await refreshData();
    }, 'Reward removed.');
  }, [refreshData, runMutation]);

  const redeemReward = useCallback(async (rewardId: string) => {
    await runMutation(async () => {
      await apiRequest(`/rewards/${rewardId}/redeem/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, 'Reward redemption submitted.');
  }, [refreshData, runMutation]);

  const transitionRedemption = useCallback(async (id: string, status: 'approved' | 'fulfilled' | 'rejected') => {
    const actionMap = { approved: 'approve', fulfilled: 'fulfill', rejected: 'reject' } as const;
    await runMutation(async () => {
      await apiRequest(`/reward-redemptions/${id}/${actionMap[status]}/`, { method: 'POST', body: JSON.stringify({}) });
      await refreshData();
    }, `Redemption ${status}.`);
  }, [refreshData, runMutation]);

  const adjustPoints = useCallback(async (resellerId: string, points: number, label: string) => {
    await runMutation(async () => {
      await apiRequest('/points/adjust/', {
        method: 'POST',
        body: JSON.stringify({ reseller: resellerId, points, label }),
      });
      await refreshData();
    }, 'Points updated.');
  }, [refreshData, runMutation]);

  const toggleTelegramNotifications = useCallback(async (enabled: boolean) => {
    await runMutation(async () => {
      const res = await updateTelegramNotifications(enabled);
      setCurrentUser((u) => (u ? {
        ...u,
        telegram: {
          linked: u.telegram?.linked ?? true,
          username: u.telegram?.username ?? '',
          notifications_enabled: res.notifications_enabled,
        },
      } : u));
    }, enabled ? 'Telegram notifications enabled.' : 'Telegram notifications paused.');
  }, [runMutation]);

  const unlinkTelegram = useCallback(async () => {
    await runMutation(async () => {
      await unlinkTelegramAccount();
      setCurrentUser((u) => (u ? {
        ...u,
        telegram: { linked: false, username: '', notifications_enabled: false },
      } : u));
    }, 'Telegram account unlinked.');
  }, [runMutation]);

  const setRole = useCallback((r: Role) => {
    setRoleOverride(r);
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      currentUser,
      authChecked,
      signedOut,
      login,
      logout,
      hydrateFromUser,
      refreshData,
      products,
      resellers,
      reservations,
      orders,
      sales,
      adjustments,
      pointsLedger,
      rewards,
      rewardRedemptions,
      settlements,
      zones,
      deliveryRecords,
      promotions,
      promotionTargetingOptions,
      challenges,
      challengeAchievements,
      leaderboard,
      notifications,
      settings,
      branches,
      movements,
      transfers,
      productOptionGroups,
      weeklyReports,
      telegramDeliveryStatus,
      scheduledTelegramPosts,
      initialLoading,
      role,
      currentResellerId,
      currentBranchId,
      setRole,
      setCurrentResellerId,
      setCurrentBranchId,
      toasts,
      pushToast,
      dismissToast,
      saveProduct,
      deleteProduct,
      loadProductHistory,
      refreshScheduledPosts,
      createScheduledPost,
      updateScheduledPost,
      sendScheduledPostNow,
      cancelScheduledPost,
      processDueScheduledPosts,
      updateStock,
      saveOptionGroup,
      deleteOptionGroup,
      seedDefaultOptionGroups,
      requestReservation,
      setReservationStatus,
      recordSale,
      recordManualSale,
      loadLeaderboard,
      recordInShopCheckout,
      correctSaleAttribution,
      correctOrderAttribution,
      updateSaleDelivery,
      setOrderStatus,
      generateCommissionReport,
      submitCommissionReport,
      reviseCommissionReport,
      reconcileCommissionReport,
      saveBankDetails,
      verifyOwnerTelegramGroup,
      verifyTelegramPostingChannel,
      verifyOwnerPrivateTelegram,
      detectTelegramChats,
      addReseller,
      saveReseller,
      setResellerStatus,
      saveZone,
      deleteZone,
      savePromotion,
      deletePromotion,
      saveChallenge,
      deleteChallenge,
      fulfillChallengePrize,
      addAdjustment,
      setAdjustmentStatus,
      approveSettlement,
      recordPayment,
      createSettlement,
      markNotificationRead,
      markAllNotificationsRead,
      updateSettings,
      saveReward,
      deleteReward,
      redeemReward,
      transitionRedemption,
      adjustPoints,
      toggleTelegramNotifications,
      unlinkTelegram,
      saveBranch,
      setBranchActive,
      recordArrival,
      requestTransfer,
      setTransferStatus,
      adjustStock,
      setBranchQuantity,
    }),
    [
      currentUser, authChecked, signedOut, login, logout, hydrateFromUser, refreshData,
      products, resellers, reservations, orders, sales, adjustments, pointsLedger, rewards, rewardRedemptions, settlements, zones,
      deliveryRecords, promotions, promotionTargetingOptions, challenges, challengeAchievements, leaderboard, notifications, settings, branches, movements, transfers,
      productOptionGroups, weeklyReports, telegramDeliveryStatus, scheduledTelegramPosts, initialLoading,
      role, currentResellerId, currentBranchId, setRole,
      toasts, pushToast, dismissToast, saveProduct, deleteProduct, loadProductHistory,
      refreshScheduledPosts, createScheduledPost, updateScheduledPost, sendScheduledPostNow, cancelScheduledPost, processDueScheduledPosts,
      updateStock,
      saveOptionGroup, deleteOptionGroup, seedDefaultOptionGroups,
      requestReservation,
      setReservationStatus, recordSale, recordManualSale, loadLeaderboard, recordInShopCheckout, correctSaleAttribution, correctOrderAttribution,
      updateSaleDelivery, setOrderStatus,
      generateCommissionReport, submitCommissionReport, reviseCommissionReport, reconcileCommissionReport,
      saveBankDetails, verifyOwnerTelegramGroup, verifyTelegramPostingChannel, verifyOwnerPrivateTelegram, detectTelegramChats,
      addReseller, saveReseller,
      setResellerStatus, saveZone, deleteZone, savePromotion, deletePromotion, saveChallenge, deleteChallenge, fulfillChallengePrize, addAdjustment, setAdjustmentStatus,
      approveSettlement, recordPayment, createSettlement, markNotificationRead, markAllNotificationsRead,
      updateSettings, saveReward, deleteReward, redeemReward, transitionRedemption, adjustPoints,
      toggleTelegramNotifications, unlinkTelegram,
      saveBranch, setBranchActive, recordArrival, requestTransfer, setTransferStatus, adjustStock, setBranchQuantity,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
