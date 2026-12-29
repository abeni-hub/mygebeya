export type Role = 'owner' | 'stock-operator' | 'branch-staff' | 'reseller';

export type StockMode = 'exact' | 'availability-only';

export type AvailabilityStatus = 'available' | 'sold-out';

export type PhotoAngle = 'Front' | 'Back' | 'Side' | 'Close-up' | 'Packaging' | 'Other';

export const PHOTO_ANGLES: PhotoAngle[] = ['Front', 'Back', 'Side', 'Close-up', 'Packaging', 'Other'];

export interface ProductPhoto {
  id: string;
  url: string;
  thumbnailUrl?: string;
  alt: string;
  angle?: PhotoAngle;
  isMain?: boolean;
  sizeKb?: number;
  file?: File;
}

export interface BranchStock {
  branchId: string;
  quantity: number;
}

export interface AssignedResellerSummary {
  id: string;
  name: string;
  phone?: string;
}

export interface ActiveCustomerPromotion {
  id: string;
  name: string;
  scope: PromotionScope;
  discountType: PromotionDiscountType;
  discountValue: number;
  originalPrice: number;
  discountedPrice: number;
  savingsAmount: number;
  isHappyHour: boolean;
  dailyStartTime: string | null;
  dailyEndTime: string | null;
  ruleLabel: string;
}

export interface Product {
  id: string;
  name: string;
  brand?: string;
  model?: string;
  variant?: string;
  code: string; // unique internal product code (auto-generated PRD-XXXX)
  barcode?: string;
  description: string;
  category?: ProductCategory;
  tags?: string[];
  photos: ProductPhoto[];
  buyingPrice?: number; // ETB, owner cost per unit (private to owner/staff)
  sellingPrice?: number; // ETB, owner selling price per unit
  wholesalePrice: number; // ETB, what the reseller pays the owner
  promotionalPrice?: number | null; // active customer promo / Happy Hour price
  effectiveCustomerPrice?: number; // active promotional price if live, otherwise sellingPrice
  activePromotion?: ActiveCustomerPromotion | null;
  ownerProfit?: number; // ETB, strictly (sellingPrice - buyingPrice) per unit
  points: number; // reward points earned per unit sold
  quantity: number | null; // total across branches; null when stock mode is availability-only
  branchStock: BranchStock[]; // per-branch balances
  stockMode: StockMode;
  status: AvailabilityStatus;
  assignedResellerIds?: string[];
  assignedResellerDetails?: AssignedResellerSummary[];
  isResellerExclusive?: boolean;
  assignedToMe?: boolean;
  createdAt: string; // ISO date
}

export interface ProductStockInLog {
  id: string;
  kind: string;
  kindLabel: string;
  quantity: number;
  previousBalance: number;
  newBalance: number;
  branchId: string | null;
  branchName: string;
  unitPriceAtArrival: number | null;
  recordedByName: string;
  note: string;
  createdAt: string;
}

export interface ProductUnitSaleLog {
  id: string;
  saleId: string;
  saleCode: string;
  unitNumber: number;
  pieceCode: string;
  status: 'sold' | 'pending' | 'returned' | 'cancelled';
  soldAt: string | null;
  createdAt: string;
  branchId: string | null;
  branchName: string;
  buyerName: string;
  buyerPhone: string;
  resellerId: string | null;
  resellerName: string;
  salesChannel: SalesChannel;
  buyingPrice: number;
  sellingPrice: number;
  customerUnitPrice: number;
  ownerProfit: number;
}

export interface ProductHistoryData {
  summary: {
    buyingPrice: number;
    sellingPrice: number;
    ownerProfitPerUnit: number;
    totalStockIn: number;
    totalUnitsSold: number;
    totalPendingUnits: number;
    totalReturnedUnits: number;
    totalAvailable: number | null;
    realizedOwnerProfit: number;
  };
  stockInHistory: ProductStockInLog[];
  unitSalesHistory: ProductUnitSaleLog[];
}

export interface Branch {
  id: string;
  name: string;
  area: string;
  phone: string;
  staffName: string;
  active: boolean;
  createdAt: string;
}

export type MovementKind = 'arrival' | 'transfer-out' | 'transfer-in' | 'sale' | 'adjustment' | 'return';

export interface StockMovement {
  id: string;
  productId: string;
  kind: MovementKind;
  branchId: string | null; // branch affected
  quantity: number; // positive = stock in, negative = stock out
  unitPriceAtArrival?: number;
  recordedBy: string; // display name
  note: string;
  createdAt: string;
}

export type TransferStatus = 'pending' | 'approved' | 'received' | 'cancelled';

export interface StockTransfer {
  id: string;
  productId: string;
  fromBranchId: string;
  toBranchId: string;
  quantity: number;
  status: TransferStatus;
  requestedBy: string;
  note: string;
  createdAt: string;
  receivedAt: string | null;
}

export type ProductCategory = 'Watches' | 'Perfumes' | 'Glasses' | 'Accessories' | 'Other';

export const PRODUCT_CATEGORIES: ProductCategory[] = ['Watches', 'Perfumes', 'Glasses', 'Accessories', 'Other'];

export type SalesChannel = 'reseller-direct' | 'in-shop-assisted' | 'direct-shop';

export interface SelectedProductOption {
  groupId: string;
  groupName: string;
  choiceId: string;
  choiceLabel: string;
  price?: number;
  trackedProductId?: string;
  trackedQuantityPerUnit?: number;
}

export interface ProductOptionChoice {
  id: string;
  label: string;
  price: number;
  allowCustomPrice: boolean;
  displayOrder: number;
  active: boolean;
  trackedProductId: string | null;
  trackedProductName?: string;
  trackedQuantityPerUnit: number;
}

export interface ProductOptionGroup {
  id: string;
  name: string;
  description: string;
  selectionMode: 'single' | 'multiple';
  isRequired: boolean;
  allowCustomNote: boolean;
  applyToAll: boolean;
  categories: ProductCategory[];
  productIds: string[];
  active: boolean;
  displayOrder: number;
  choices: ProductOptionChoice[];
}

export interface Reseller {
  id: string;
  name: string;
  phone: string;
  telegramUsername?: string;
  town: string;
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  joinedAt: string;
  status: 'active' | 'inactive';
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
}

export type ReservationStatus = 'pending' | 'approved' | 'rejected' | 'expired';
export type OrderStatus = 'confirmed' | 'cancelled';

export interface Reservation {
  id: string;
  productId: string;
  resellerId: string;
  customerName: string;
  customerPhone: string;
  note: string;
  quantity: number;
  status: ReservationStatus;
  createdAt: string;
  expiresAt: string;
}

export interface OrderItemDetail {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  productImageUrl?: string;
  productThumbnailUrl?: string;
  wholesalePrice: number;
  unitPrice: number;
  pointsPerUnit: number;
  quantity: number;
  selectedOptions: SelectedProductOption[];
  packagingNotes: string;
  packagingFee: number;
}

export interface Order {
  id: string;
  code?: string;
  productId: string;
  resellerId: string | null;
  resellerName?: string;
  assistedById?: string | null;
  assistedByName?: string;
  salesChannel?: SalesChannel;
  branchId?: string;
  branchName?: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  customerReference?: string;
  itemPhotoUrl?: string;
  deliveryMethod?: DeliveryMethod;
  deliveryZoneName?: string;
  deliveryFee?: number;
  standardCaption?: string;
  quantity: number;
  unitPrice: number; // agreed selling price per unit
  items?: OrderItemDetail[];
  status: OrderStatus;
  createdAt: string;
}

export type DeliveryMethod = 'pickup' | 'delivery';
export type DeliveryFeePayer = 'customer' | 'reseller' | 'owner';
export type DeliveryFeeMethod = 'included' | 'separate' | 'custom';
export type DeliveryStatus = 'pending' | 'in-transit' | 'delivered' | 'failed' | 'returned';

export interface DeliveryZone {
  id: string;
  name: string;
  subCity: string;
  estimatedFee: number;
  notes: string;
}

export interface DeliveryRecord {
  id: string;
  orderId: string;
  method: DeliveryMethod;
  feeMethod: DeliveryFeeMethod;
  estimatedFee: number;
  actualFee: number | null;
  feePayer: DeliveryFeePayer;
  zoneId: string | null;
  customerPhone: string;
  customerAddress: string;
  status: DeliveryStatus;
  failedReason: string;
}

export type SaleStatus = 'completed' | 'pending-approval';

export interface Sale {
  id: string;
  code?: string;
  orderId?: string | null;
  orderCode?: string;
  productId: string;
  isManual?: boolean;
  productName?: string;
  productImageUrl?: string;
  productThumbnailUrl?: string;
  branchId?: string;
  branchName?: string;
  resellerId: string | null;
  resellerName?: string;
  assistedById?: string | null;
  assistedByName?: string;
  salesChannel?: SalesChannel;
  customerName: string;
  customerPhone: string;
  customerAddress?: string;
  customerReference?: string;
  quantity: number;
  buyingPrice?: number;
  sellingPrice?: number;
  unitPrice: number; // customer selling price per unit
  wholesalePrice: number; // snapshot of owner's price at sale time
  pointsPerUnit?: number;
  selectedOptions?: SelectedProductOption[];
  packagingNotes?: string;
  packagingFee?: number;
  additionalExpense?: number;
  expenseNote?: string;
  resellerEarning?: number;
  ownerDue?: number;
  ownerProfit?: number;
  deliveryMethod: DeliveryMethod;
  deliveryFeeMethod: DeliveryFeeMethod;
  deliveryFee: number;
  deliveryFeePayer: DeliveryFeePayer;
  deliveryZoneId: string | null;
  deliveryZoneName?: string;
  deliveryStatus: DeliveryStatus;
  status: SaleStatus;
  pointsEarned: number;
  standardCaption?: string;
  completedAt?: string | null;
  createdAt: string;
  weekKey: string;
}

export type AdjustmentType = 'bonus' | 'deduction';
export type AdjustmentStatus = 'pending' | 'approved' | 'rejected';

export interface EarningsAdjustment {
  id: string;
  resellerId: string;
  saleId: string | null;
  type: AdjustmentType;
  label: string;
  amount: number; // positive number; direction from type
  status: AdjustmentStatus;
  weekKey: string;
}

export type SettlementStatus = 'draft' | 'approved' | 'partially-paid' | 'paid';

export interface SettlementLine {
  resellerId: string;
  salesTotal: number; // amount payable to owner (wholesale side)
  resellerEarnings: number; // reseller margin + approved adjustments
  adjustmentsTotal: number;
  pointsEarned: number;
  salesCount: number;
}

export interface Settlement {
  id: string;
  weekKey: string; // e.g. 2026-W49
  periodStart: string;
  periodEnd: string;
  status: SettlementStatus;
  lines: SettlementLine[];
  payments: SettlementPayment[];
  createdAt: string;
}

export interface SettlementPayment {
  id: string;
  resellerId: string;
  amount: number;
  kind: 'full' | 'partial';
  paidAt: string;
  note: string;
}

export type PromotionScope = 'single-product' | 'products' | 'categories' | 'custom-bundle';
export type PromotionAudience = 'customer-discount' | 'reseller-incentive' | 'owner-price-reduction';
export type PromotionDiscountType = 'none' | 'fixed-off' | 'percent-off' | 'override-price';
export type PromotionRuleTargetType = 'product' | 'category' | 'brand' | 'tag';

export interface DiscountTier {
  id: string;
  minQty: number;
  maxQty: number | null; // null = and above
  discount: number;
}

export interface PromotionRule {
  id: string;
  targetType: PromotionRuleTargetType;
  productId: string | null;
  productName?: string;
  productCode?: string;
  category: string;
  brand: string;
  sourceTag: string;
  discountType: PromotionDiscountType;
  discountValue: number;
  displayOrder?: number;
}

export interface Promotion {
  id: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  dailyStartTime?: string | null;
  dailyEndTime?: string | null;
  scope: PromotionScope;
  productIds: string[];
  categories: ProductCategory[];
  brands: string[];
  tags: string[];
  minQuantity: number;
  tiers: DiscountTier[];
  rules: PromotionRule[];
  perItem: boolean; // true = per item, false = total
  audience: PromotionAudience;
  discountType: PromotionDiscountType;
  discountValue: number;
  active: boolean;
  isLiveNow?: boolean;
  matchingProductCount?: number;
}

export interface PromotionTargetingOptions {
  categories: ProductCategory[];
  brands: string[];
  tags: string[];
}

export type ChallengeTimeframe = 'weekly' | 'daily' | 'single-order';
export type ChallengeScope = 'all' | 'single-product' | 'products' | 'categories';
export type ChallengeRewardType = 'bonus-points' | 'multiplier' | 'prize';
export type ChallengePrizeStatus = 'none' | 'pending' | 'fulfilled';

export interface ChallengeProgress {
  periodKey: string;
  currentValue: number;
  targetValue: number;
  percent: number;
  remaining: number;
  achieved: boolean;
  completionsCount: number;
  bonusPointsAwarded: number;
  achievementId: string | null;
  prizeStatus: ChallengePrizeStatus;
  rewardSummary: string;
}

export interface ChallengeLeaderboardEntry extends ChallengeProgress {
  resellerId: string;
  resellerName: string;
}

export interface SalesChallenge {
  id: string;
  name: string;
  description: string;
  timeframe: ChallengeTimeframe;
  startDate: string;
  endDate: string | null;
  scope: ChallengeScope;
  productIds: string[];
  categories: ProductCategory[];
  brands: string[];
  tags: string[];
  targetQuantity: number;
  rewardType: ChallengeRewardType;
  bonusPoints: number;
  pointsMultiplier: number;
  prizeNote: string;
  active: boolean;
  rewardSummary: string;
  myProgress: ChallengeProgress | null;
  resellerProgress: ChallengeLeaderboardEntry[];
  createdAt: string;
}

export interface ChallengeAchievement {
  id: string;
  challengeId: string;
  challengeName: string;
  resellerId: string;
  resellerName: string;
  periodKey: string;
  progressQuantity: number;
  bonusPointsAwarded: number;
  prizeStatus: ChallengePrizeStatus;
  prizeNoteSnapshot: string;
  unlockedAt: string;
  fulfilledAt: string | null;
}

export interface PointsLedgerEntry {
  id: string;
  resellerId: string;
  saleId: string | null;
  label: string;
  points: number; // may be negative for redemptions
  createdAt: string;
}

export interface Reward {
  id: string;
  name: string;
  description: string;
  pointsCost: number;
  active: boolean;
  createdAt: string;
}

export type RewardRedemptionStatus = 'pending' | 'approved' | 'fulfilled' | 'rejected';

export interface RewardRedemption {
  id: string;
  rewardId: string;
  rewardName: string;
  resellerId: string;
  pointsSpent: number;
  status: RewardRedemptionStatus;
  createdAt: string;
}

export type NotificationKind = 'info' | 'success' | 'warning' | 'error';
export type NotificationAudience = 'owner' | 'reseller';

export interface AppNotification {
  id: string;
  audience: NotificationAudience;
  resellerId: string | null; // null = all resellers / owner-wide
  title: string;
  body: string;
  kind: NotificationKind;
  read: boolean;
  createdAt: string;
}

export interface AppSettings {
  shopName: string;
  ownerName: string;
  phone: string;
  currency: string;
  lowStockThreshold: number;
  reservationExpiryDays: number;
  pointsPerBirr: number;
  weeklyBonusPoints: number;
  weeklyBonusMinPoints: number;
  weeklySettlementDay: string;
  telegramOwnerUsername: string;
  telegramOwnerGroupId: string;
  telegramOwnerGroupTitle: string;
  telegramPostingChannelId: string;
  telegramPostingChannelTitle: string;
  imageStorage: {
    provider: string; // e.g. "Cloudflare R2 (planned)"
    optimizeImages: boolean;
    maxPhotoKb: number;
    generateThumbnails: boolean;
  };
}

export interface TelegramDiscoveredChat {
  chatId: string;
  chatType: 'channel' | 'supergroup' | 'group' | string;
  title: string;
  username: string;
  botStatus: string;
  canPostMessages: boolean;
}

export interface TelegramDeliveryStatus {
  botConfigured: boolean;
  botUsername: string;
  ownerUsername: string;
  groupConfigured: boolean;
  groupTitle: string;
  channelConfigured?: boolean;
  channelId?: string;
  channelTitle?: string;
  ownerLinked: boolean;
  ownerPrivateReady: boolean;
  ownerInstruction: string;
  discoveredChats?: TelegramDiscoveredChat[];
}

export type TelegramPostDestination = 'channel' | 'owner-group' | 'my-telegram';
export type TelegramPostMode = 'now' | 'scheduled';
export type TelegramPostStatus = 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';

export interface ScheduledTelegramPost {
  id: string;
  productId: string;
  productName: string;
  productCode: string;
  productImageUrl: string;
  imageId: string | null;
  imageUrl: string;
  destination: TelegramPostDestination;
  targetChatId: string;
  caption: string;
  mode: TelegramPostMode;
  scheduledFor: string;
  status: TelegramPostStatus;
  attempts: number;
  sentAt: string | null;
  cancelledAt: string | null;
  telegramMessageId: number | null;
  errorMessage: string;
  createdBy: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductTelegramPostInput {
  enabled: boolean;
  destination: TelegramPostDestination;
  targetChatId: string;
  caption: string;
  mode: TelegramPostMode;
  scheduledFor: string;
  imageId?: string | null;
}

export interface TelegramVerifyGroupResult {
  configured: boolean;
  ok: boolean;
  can_send_messages: boolean;
  chat_id: string;
  chat_title: string;
  username?: string;
  chat_type?: string;
  member_status?: string;
  bot_username?: string;
  detail: string;
}

export type CommissionReportStatus = 'draft' | 'ready' | 'sent' | 'failed';
export type CommissionReportDestination = '' | 'owner-username' | 'owner-group' | 'owner-private' | 'both';
export type ReconciliationStatus = 'unreviewed' | 'matched' | 'discrepancy' | 'revised';

export interface WeeklyCommissionReportItem {
  id: string;
  saleId: string | null;
  saleDate: string;
  completedAtSnapshot: string;
  productName: string;
  productCode: string;
  quantity: number;
  sellingTotal: number;
  costTotal: number;
  deductionTotal: number;
  promotionBonus: number;
  commissionAmount: number;
  pointsEarned: number;
  packagingSummary: string;
}

export interface WeeklyCommissionLiveComparison {
  liveSalesCount: number;
  liveTotalCommission: number;
  liveEarnedPoints: number;
  liveBonusPoints: number;
  liveTotalWeeklyPoints: number;
  commissionDifference: number;
  pointsDifference: number;
  hasDrift: boolean;
}

export interface WeeklyCommissionReport {
  id: string;
  resellerId: string;
  resellerName: string;
  resellerPhone: string;
  weekKey: string;
  periodStart: string;
  periodEnd: string;
  revisionNumber: number;
  parentReportId: string | null;
  isLatest: boolean;
  revisionReason: string;
  status: CommissionReportStatus;
  salesCount: number;
  grossSalesTotal: number;
  wholesaleCostTotal: number;
  deductionsTotal: number;
  promotionBonusTotal: number;
  totalCommission: number;
  earnedPoints: number;
  bonusPoints: number;
  totalWeeklyPoints: number;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  renderedMessage: string;
  submissionDestination: CommissionReportDestination;
  submittedAt: string | null;
  submittedByName: string;
  deliveryResult: Record<string, unknown>;
  deliveryError: string;
  reconciliationStatus: ReconciliationStatus;
  reconciliationNotes: string;
  reconciledByName: string;
  reconciledAt: string | null;
  items: WeeklyCommissionReportItem[];
  liveComparison: WeeklyCommissionLiveComparison | null;
  createdAt: string;
  updatedAt: string;
}

export interface InShopCheckoutItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  additionalExpense?: number;
  expenseNote?: string;
  selectedOptions?: { groupId: string; choiceId: string; price?: number }[];
  packagingNotes?: string;
  extraPackagingFee?: number;
}

export interface InShopCheckoutInput {
  salesChannel: SalesChannel;
  resellerId: string | null;
  branchId: string;
  customerName?: string;
  customerPhone: string;
  customerAddress: string;
  customerReference: string;
  deliveryMethod: DeliveryMethod;
  deliveryFeeMethod: DeliveryFeeMethod;
  deliveryFee: number;
  deliveryFeePayer: DeliveryFeePayer;
  zoneId: string | null;
  completeImmediately?: boolean;
  items: InShopCheckoutItemInput[];
}

export type LeaderboardPeriod = 'week' | 'month' | 'all';
export type LeaderboardSortBy = 'revenue' | 'sales' | 'items' | 'points';

export interface ResellerLeaderboardEntry {
  rank: number;
  resellerId: string;
  resellerName: string;
  town: string;
  phone: string;
  isActive: boolean;
  isMe: boolean;
  salesCount: number;
  itemsSold: number;
  totalRevenue: number;
  totalCommission: number | null;
  pointsEarned: number;
  currentBalance: number;
  manualSalesCount: number;
}

export interface ResellerLeaderboardSummary {
  activeResellers: number;
  rankedResellers: number;
  totalSalesCount: number;
  totalItemsSold: number;
  totalRevenue: number;
  totalPointsEarned: number;
  topPerformer: {
    resellerId: string;
    resellerName: string;
    totalRevenue: number;
    salesCount: number;
    itemsSold: number;
    pointsEarned: number;
  } | null;
}

export interface ResellerLeaderboardData {
  period: LeaderboardPeriod;
  periodLabel: string;
  sortBy: LeaderboardSortBy;
  summary: ResellerLeaderboardSummary;
  results: ResellerLeaderboardEntry[];
}

export interface ManualSaleEntryInput {
  resellerId: string;
  branchId?: string;
  productName: string;
  productCode?: string;
  quantity: number;
  unitPrice: number;
  wholesalePrice?: number;
  buyingPrice?: number;
  pointsPerUnit: number;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerReference?: string;
  deliveryMethod: DeliveryMethod;
  deliveryFeeMethod: DeliveryFeeMethod;
  deliveryFee: number;
  deliveryFeePayer: DeliveryFeePayer;
  zoneId?: string | null;
  additionalExpense?: number;
  expenseNote?: string;
  packagingFee?: number;
  packagingNotes?: string;
  completeImmediately: boolean;
  saleDate?: string;
}

export type AiProductDraftLanguage = 'en' | 'bilingual' | 'am';

export interface AiDraftTelemetry {
  provider: string;
  model: string;
  freeTier: boolean;
  latencyMs: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AiProductDraftResult {
  name: string;
  category: ProductCategory;
  brand: string;
  tags: string[];
  description: string;
  telegramCaption: string;
  meta: AiDraftTelemetry;
}

export interface AiStatusData {
  configured: boolean;
  provider: string;
  model: string;
  fallbackModels: string[];
  freeTier: boolean;
  setupUrl: string;
  setupHint: string;
}
