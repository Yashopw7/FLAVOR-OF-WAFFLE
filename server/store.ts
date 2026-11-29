import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { INITIAL_ADDONS, INITIAL_PRODUCTS, INITIAL_SHOP_SETTINGS } from '../src/data/initialMenu';
import type { AddOn, Order, Product, ShopSettings } from '../src/types/shop';

export interface StoredAdminAuth {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface PersistedStore {
  products: Product[];
  addOns: AddOn[];
  orders: Order[];
  settings: ShopSettings;
  adminAuth: StoredAdminAuth | null;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const sessions = new Map<string, { expiresAt: number }>();

let memoryStore: PersistedStore | null = null;

function createSeedStore(): PersistedStore {
  return {
    products: structuredClone(INITIAL_PRODUCTS),
    addOns: structuredClone(INITIAL_ADDONS),
    orders: [],
    settings: structuredClone(INITIAL_SHOP_SETTINGS),
    adminAuth: null,
  };
}

export function loadStore(): PersistedStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      if (Array.isArray(parsed.products) && parsed.products.length > 0 && parsed.settings) {
        memoryStore = {
          products: parsed.products,
          addOns: Array.isArray(parsed.addOns) ? parsed.addOns : structuredClone(INITIAL_ADDONS),
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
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

export function getAdminAuthStatus(): {
  configuredViaEnv: boolean;
  claimedInStore: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
} {
  const store = loadStore();
  const configuredViaEnv = getEnvAdminPassword().length > 0;
  const claimedInStore = Boolean(store.adminAuth?.hash);
  return {
    configuredViaEnv,
    claimedInStore,
    needsSetup: !configuredViaEnv && !claimedInStore,
    supabaseConfigured: isSupabaseConfigured(),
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
