export type ProductCategory = 'Popsicle' | 'Waffle' | 'Stick Waffle';

export interface Product {
  id: string;
  name: string;
  category: ProductCategory;
  price: number;
  description: string;
  image: string;
  available: boolean;
  priceConfirmedByOwner: boolean;
  isVisualStudioRender: boolean;
  featuredSlug?: string;
}

export interface AddOn {
  id: string;
  name: string;
  price: number | null; // null until set by shop owner in Admin Dashboard
  available: boolean;
  appliesToCategories: ProductCategory[];
  appliesToProductIds?: string[]; // empty/undefined means all matching categories
}

export interface SelectedAddOn {
  id: string;
  name: string;
  price: number | null;
}

export interface CartItem {
  cartItemId: string;
  productId: string;
  productName: string;
  category: ProductCategory;
  basePrice: number;
  image: string;
  quantity: number;
  selectedAddOns: SelectedAddOn[];
}

export interface CustomerCheckoutInfo {
  name: string;
  mobile: string;
  instructions: string;
  whatsappConsent?: boolean;
}

export type OrderStatus =
  | 'Payment Pending'
  | 'Payment Verified'
  | 'Order Accepted'
  | 'Waiting in Queue'
  | 'Preparing'
  | 'Ready for Pickup'
  | 'Completed'
  | 'Cancelled';

export type PaymentStatus = 'Payment Pending' | 'Payment Verified';

export type UpiProvider = 'manual' | 'razorpay' | 'cashfree' | 'phonepe';

export type WhatsAppTemplateKey =
  | 'ORDER_ACCEPTED'
  | 'QUEUE_UPDATE'
  | 'ORDER_PREPARING'
  | 'ORDER_READY';

export interface NotificationLogEntry {
  id: string;
  template: WhatsAppTemplateKey;
  recipientMobile: string;
  messagePreview: string;
  channel: 'cloud_api' | 'manual_fallback';
  status: 'sent' | 'failed' | 'unconfigured';
  providerMessageId?: string;
  errorDetail?: string;
  createdAt: string;
}

export interface OrderItemSnapshot {
  productId: string;
  productName: string;
  category: ProductCategory;
  quantity: number;
  basePrice: number;
  selectedAddOns: SelectedAddOn[];
  itemTotal: number;
}

export interface Order {
  id: string;
  trackingToken: string;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
  customerName: string;
  customerMobile: string;
  specialInstructions: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  grandTotal: number;
  hasUnpricedAddOns: boolean;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  paymentRef: string;
  paymentNote?: string;
  utrReference?: string;
  queueNumber: number | null;
  queuePosition: number | null;
  ordersAhead: number | null;
  whatsappConsent: boolean;
  notificationLogs: NotificationLogEntry[];
}

export interface PaymentRecord {
  id: string;
  orderId: string;
  paymentRef: string;
  amount: number;
  provider: UpiProvider;
  status: 'Payment Pending' | 'Payment Verified' | 'Failed';
  utrReference?: string;
  verifiedBy?: string;
  verifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerRecord {
  id: string;
  name: string;
  mobile: string;
  orderCount: number;
  whatsappConsent: boolean;
  lastOrderAt: string;
}

export interface QueueProjection {
  orderId: string;
  queueNumber: number | null;
  queuePosition: number | null;
  ordersAhead: number | null;
  activeQueueCount: number;
  orderStatus: OrderStatus;
  paymentStatus: PaymentStatus;
  estimatedWaitMinutes: number | null;
  grandTotal: number;
  itemCount: number;
  itemSummary: string;
  paymentRef: string;
  utrReference?: string;
  items?: OrderItemSnapshot[];
  hasUnpricedAddOns?: boolean;
  updatedAt: string;
}

export interface ShopSettings {
  shopName: string;
  tagline: string;
  logoUrl: string;
  whatsappNumber: string; // digits only with country code e.g. 91XXXXXXXXXX; empty until owner configures
  whatsappConfirmed: boolean;
  address: string;
  contactPhone: string;
  contactEmail: string;
  openingHours: string;
  upiNote: string;
  upiId: string; // empty until shop owner enters real UPI VPA
  upiMerchantName: string;
  upiProvider: UpiProvider;
  avgPrepMinutesPerOrder: number; // 0 means disabled / not configured
  showEstimatedWait: boolean;
  autoQueueOnAccept: boolean;
  autoSendWhatsapp: boolean;
}

export interface ServerIntegrationStatus {
  firebaseConfigured: boolean;
  whatsappApiConfigured: boolean;
  paymentWebhookConfigured: boolean;
  upiConfigured: boolean;
}

export interface FeaturedFlavourTheme {
  slug: string;
  productId: string;
  displayLabel: string;
  subtitle: string;
  notes: string;
  heroImage: string;
  bgGradient: string;
  bgColor: string;
  accentColor: string;
  textAccent: string;
  particleColors: [string, string, string];
  ingredientTags: [string, string, string];
}

export interface PublicBootstrapPayload {
  products: Product[];
  addOns: AddOn[];
  settings: ShopSettings;
  integrationStatus?: ServerIntegrationStatus;
}
