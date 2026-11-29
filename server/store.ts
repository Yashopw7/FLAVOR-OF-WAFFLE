import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_ADDONS, INITIAL_PRODUCTS, INITIAL_SHOP_SETTINGS } from '../src/data/initialMenu';
import type {
  AddOn,
  CustomerRecord,
  Order,
  OrderStatus,
  PaymentRecord,
  PaymentStatus,
  Product,
  ServerIntegrationStatus,
  ShopSettings,
} from '../src/types/shop';
import { isValidUpiId, recalculateQueuePositions } from '../src/utils/queue';

export interface StoredAdminAuth {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface PersistedStore {
  products: Product[];
  addOns: AddOn[];
  orders: Order[];
  paymentRecords: PaymentRecord[];
  customers: CustomerRecord[];
  nextQueueNumber: number;
  settings: ShopSettings;
  adminAuth: StoredAdminAuth | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const FIREBASE_CONFIG_PATH = path.resolve(process.cwd(), 'firebase-applet-config.json');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessions = new Map<string, { expiresAt: number }>();

let memoryStore: PersistedStore | null = null;

function createSeedStore(): PersistedStore {
  return {
    products: structuredClone(INITIAL_PRODUCTS),
    addOns: structuredClone(INITIAL_ADDONS),
    orders: [],
    paymentRecords: [],
    customers: [],
    nextQueueNumber: 1,
    settings: structuredClone(INITIAL_SHOP_SETTINGS),
    adminAuth: null,
  };
}

function normalizeLegacyOrder(raw: Partial<Order>): Order {
  const rawOrderStatus = String(raw.orderStatus || 'Payment Pending');
  const mappedOrderStatus: OrderStatus =
    rawOrderStatus === 'Awaiting Payment'
      ? 'Payment Pending'
      : rawOrderStatus === 'Ready'
        ? 'Ready for Pickup'
        : (rawOrderStatus as OrderStatus);

  const rawPaymentStatus = String(raw.paymentStatus || 'Payment Pending');
  const mappedPaymentStatus: PaymentStatus =
    rawPaymentStatus === 'Payment Verified' ? 'Payment Verified' : 'Payment Pending';

  const now = new Date().toISOString();
  return {
    id: raw.id || `FOW-${Date.now().toString().slice(-6)}`,
    trackingToken:
      typeof raw.trackingToken === 'string' && raw.trackingToken.length >= 16
        ? raw.trackingToken
        : crypto.randomBytes(16).toString('hex'),
    idempotencyKey: raw.idempotencyKey,
    createdAt: raw.createdAt || now,
    updatedAt: raw.updatedAt || raw.createdAt || now,
    customerName: raw.customerName || 'Customer',
    customerMobile: raw.customerMobile || '',
    specialInstructions: raw.specialInstructions || '',
    items: Array.isArray(raw.items) ? raw.items : [],
    subtotal: Number(raw.subtotal) || 0,
    grandTotal: Number(raw.grandTotal) || 0,
    hasUnpricedAddOns: Boolean(raw.hasUnpricedAddOns),
    paymentStatus: mappedPaymentStatus,
    orderStatus: mappedOrderStatus,
    paymentRef:
      raw.paymentRef || `PAY-${(raw.id || 'ORD').replace(/[^A-Z0-9]/gi, '').slice(-8)}`,
    paymentNote: raw.paymentNote,
    utrReference: raw.utrReference,
    queueNumber: typeof raw.queueNumber === 'number' ? raw.queueNumber : null,
    queuePosition: typeof raw.queuePosition === 'number' ? raw.queuePosition : null,
    ordersAhead: typeof raw.ordersAhead === 'number' ? raw.ordersAhead : null,
    whatsappConsent: Boolean(raw.whatsappConsent),
    notificationLogs: Array.isArray(raw.notificationLogs) ? raw.notificationLogs : [],
  };
}

export function loadStore(): PersistedStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      if (Array.isArray(parsed.products) && parsed.products.length > 0 && parsed.settings) {
        const normalizedOrders = Array.isArray(parsed.orders)
          ? parsed.orders.map((o) => normalizeLegacyOrder(o))
          : [];
        const { updatedOrders } = recalculateQueuePositions(normalizedOrders);
        const maxQueueNum = updatedOrders.reduce(
          (max, o) => (typeof o.queueNumber === 'number' && o.queueNumber > max ? o.queueNumber : max),
          0
        );

        memoryStore = {
          products: parsed.products,
          addOns: Array.isArray(parsed.addOns) ? parsed.addOns : structuredClone(INITIAL_ADDONS),
          orders: updatedOrders,
          paymentRecords: Array.isArray(parsed.paymentRecords) ? parsed.paymentRecords : [],
          customers: Array.isArray(parsed.customers) ? parsed.customers : [],
          nextQueueNumber: Math.max(Number(parsed.nextQueueNumber) || 1, maxQueueNum + 1),
          settings: { ...INITIAL_SHOP_SETTINGS, ...parsed.settings },
          adminAuth: parsed.adminAuth ?? null,
        };
        return memoryStore;
      }
    }
  } catch (err) {
    console.warn('Could not read store.json; initializing fresh menu dataset.', err);
  }
  memoryStore = createSeedStore();
  saveStore(memoryStore);
  return memoryStore;
}

export function saveStore(store: PersistedStore): void {
  const { updatedOrders } = recalculateQueuePositions(store.orders);
  store.orders = updatedOrders;
  memoryStore = store;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function isFirebaseConfigured(): boolean {
  return fs.existsSync(FIREBASE_CONFIG_PATH);
}

export function isWhatsAppCloudApiConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function isPaymentWebhookConfigured(): boolean {
  return Boolean(process.env.PAYMENT_WEBHOOK_SECRET?.trim());
}

export function getServerIntegrationStatus(settings: ShopSettings): ServerIntegrationStatus {
  return {
    firebaseConfigured: isFirebaseConfigured(),
    whatsappApiConfigured: isWhatsAppCloudApiConfigured(),
    paymentWebhookConfigured: isPaymentWebhookConfigured(),
    upiConfigured: isValidUpiId(settings.upiId),
  };
}

export function getAdminAuthStatus(): {
  configuredViaEnv: boolean;
  claimedInStore: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  firebaseConfigured: boolean;
} {
  const store = loadStore();
  const configuredViaEnv = getEnvAdminPassword().length > 0;
  const claimedInStore = Boolean(store.adminAuth?.hash);
  return {
    configuredViaEnv,
    claimedInStore,
    needsSetup: !configuredViaEnv && !claimedInStore,
    supabaseConfigured: isSupabaseConfigured(),
    firebaseConfigured: isFirebaseConfigured(),
  };
}

export function hashPassword(password: string): StoredAdminAuth {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {
    salt,
    hash,
    claimedAt: new Date().toISOString(),
  };
}

export function verifyAdminPassword(candidate: string): boolean {
  if (!candidate || typeof candidate !== 'string') return false;

  const envPassword = getEnvAdminPassword();
  if (envPassword.length > 0) {
    const a = crypto.createHash('sha256').update(candidate).digest();
    const b = crypto.createHash('sha256').update(envPassword).digest();
    return crypto.timingSafeEqual(a, b);
  }

  const store = loadStore();
  if (!store.adminAuth?.salt || !store.adminAuth?.hash) return false;
  const derived = crypto.scryptSync(candidate, store.adminAuth.salt, 64);
  const storedBuf = Buffer.from(store.adminAuth.hash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function claimInitialAdminPassword(password: string): { ok: boolean; error?: string } {
  const status = getAdminAuthStatus();
  if (!status.needsSetup) {
    return { ok: false, error: 'Admin password is already configured.' };
  }
  if (typeof password !== 'string' || password.trim().length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  const store = loadStore();
  store.adminAuth = hashPassword(password.trim());
  saveStore(store);
  return { ok: true };
}

export function createAdminSession(): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

export function verifyAdminSession(token: string | undefined): boolean {
  if (!token) return false;
  const record = sessions.get(token);
  if (!record) return false;
  if (Date.now() > record.expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function revokeAdminSession(token: string | undefined): void {
  if (token) {
    sessions.delete(token);
  }
}
