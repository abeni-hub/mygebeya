export type Role = 'owner' | 'stock-operator' | 'branch-staff' | 'reseller';

export type StockMode = 'exact' | 'availability-only';

export type AvailabilityStatus = 'available' | 'sold-out';

export type PhotoAngle = 'Front' | 'Back' | 'Side' | 'Close-up' | 'Packaging' | 'Other';

export const PHOTO_ANGLES: PhotoAngle[] = ['Front', 'Back', 'Side', 'Close-up', 'Packaging', 'Other'];

export interface ProductPhoto {
  id: string;
  url: string;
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

export interface Product {
  id: string;
  name: string; // original name exactly as entered by the owner
  brand: string; // e.g. Fossil, Patek Philippe
  model?: string; // optional official model name, e.g. Grant Chronograph
  variant?: string; // optional distinguishing characteristic, e.g. Black, 42mm
  code: string; // unique internal product code / SKU (auto-generated)
  barcode?: string; // optional manufacturer barcode
  description: string;
  category: ProductCategory;
  photos: ProductPhoto[];
  wholesalePrice: number; // ETB, what the reseller pays the owner
  points: number; // reward points earned per unit sold
  quantity: number | null; // total across branches; null when stock mode is availability-only
  branchStock: BranchStock[]; // per-branch balances
  stockMode: StockMode;
  status: AvailabilityStatus;
  createdAt: string; // ISO date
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

export type ProductCategory = 'Watches' | 'Perfumes' | 'Glasses' | 'Accessories';

export const PRODUCT_CATEGORIES: ProductCategory[] = ['Watches', 'Perfumes', 'Glasses', 'Accessories'];

export interface Reseller {
  id: string;
  name: string;
  phone: string;
  telegramUsername?: string;
  town: string;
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

export interface Order {
  id: string;
  productId: string;
  resellerId: string;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  quantity: number;
  unitPrice: number; // agreed selling price per unit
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
  productId: string;
  resellerId: string;
  customerName: string;
  customerPhone: string;
  quantity: number;
  unitPrice: number; // customer selling price per unit
  wholesalePrice: number; // snapshot of owner's price at sale time
  deliveryMethod: DeliveryMethod;
  deliveryFeeMethod: DeliveryFeeMethod;
  deliveryFee: number;
  deliveryFeePayer: DeliveryFeePayer;
  deliveryZoneId: string | null;
  deliveryStatus: DeliveryStatus;
  status: SaleStatus;
  pointsEarned: number;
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

export type PromotionScope = 'products' | 'categories';
export type PromotionAudience = 'reseller-incentive' | 'owner-price-reduction';

export interface DiscountTier {
  id: string;
  minQty: number;
  maxQty: number | null; // null = and above
  discount: number;
}

export interface Promotion {
  id: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  scope: PromotionScope;
  productIds: string[];
  categories: ProductCategory[];
  minQuantity: number;
  tiers: DiscountTier[];
  perItem: boolean; // true = per item, false = total
  audience: PromotionAudience;
  active: boolean;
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
  weeklySettlementDay: string;
  imageStorage: {
    provider: string; // e.g. "Cloudflare R2 (planned)"
    optimizeImages: boolean;
    maxPhotoKb: number;
    generateThumbnails: boolean;
  };
}
