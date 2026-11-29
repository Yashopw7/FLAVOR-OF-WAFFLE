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
}

export type OrderStatus =
  | 'Awaiting Payment'
  | 'Payment Verified'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled';

export type PaymentStatus = 'Awaiting Payment' | 'Payment Verified';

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
  createdAt: string;
  customerName: string;
  customerMobile: string;
  specialInstructions: string;
  items: OrderItemSnapshot[];
  subtotal: number;
  grandTotal: number;
  hasUnpricedAddOns: boolean;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  paymentNote?: string;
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
}
