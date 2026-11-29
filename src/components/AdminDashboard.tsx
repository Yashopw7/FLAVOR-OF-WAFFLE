import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Cloud,
  Database,
  LogOut,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  signInWithGoogleAdmin,
  signOutFirebaseAdmin,
  subscribeToFirebaseAuth,
  syncAdminStateToFirestore,
  syncSingleOrderToFirestore,
} from '../lib/firebase';
import { SUPABASE_SCHEMA_SQL } from '../lib/supabase';
import type {
  AddOn,
  CustomerRecord,
  NotificationLogEntry,
  Order,
  PaymentRecord,
  Product,
  ProductCategory,
  ServerIntegrationStatus,
  ShopSettings,
  UpiProvider,
  WhatsAppTemplateKey,
} from '../types/shop';
import { formatINR } from '../utils/pricing';
import { AdminLiveQueuePanel } from './AdminLiveQueuePanel';
import { WaffleImage } from './WaffleImage';

interface AdminDashboardProps {
  onBackToStore: () => void;
  onCatalogMutated: () => void;
}

type AdminTab = 'orders' | 'products' | 'addons' | 'settings';

interface AuthStatus {
  configuredViaEnv: boolean;
  claimedInStore: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  firebaseConfigured: boolean;
  authenticated: boolean;
}

const CATEGORIES: ProductCategory[] = ['Popsicle', 'Waffle', 'Stick Waffle'];
const UPI_PROVIDERS: { value: UpiProvider; label: string }[] = [
  { value: 'manual', label: 'Manual UPI QR & Admin Verification' },
  { value: 'razorpay', label: 'Razorpay UPI (Webhook Verified)' },
  { value: 'cashfree', label: 'Cashfree UPI (Webhook Verified)' },
  { value: 'phonepe', label: 'PhonePe UPI (Webhook Verified)' },
];

export function AdminDashboard({
  onBackToStore,
  onCatalogMutated,
}: AdminDashboardProps) {
  // Session token kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Firebase Auth state for real-time Cloud Firestore sync
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [syncingFirestore, setSyncingFirestore] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>('orders');
  const [products, setProducts] = useState<Product[]>([]);
  const [addOns, setAddOns] = useState<AddOn[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [paymentRecords, setPaymentRecords] = useState<PaymentRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [activeQueueCount, setActiveQueueCount] = useState(0);
  const [settings, setSettings] = useState<ShopSettings | null>(null);
  const [integrationStatus, setIntegrationStatus] = useState<ServerIntegrationStatus | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Product editor state
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'All' | ProductCategory>('All');
  const [uploadingImage, setUploadingImage] = useState(false);

  // Add-on form state
  const [newAddOnName, setNewAddOnName] = useState('');
  const [newAddOnPrice, setNewAddOnPrice] = useState('');
  const [newAddOnCategories, setNewAddOnCategories] = useState<ProductCategory[]>([
    'Popsicle',
    'Waffle',
    'Stick Waffle',
  ]);
  const [showSchemaSql, setShowSchemaSql] = useState(false);

  useEffect(() => {
    const unsub = subscribeToFirebaseAuth((u) => setFirebaseUser(u));
    return () => unsub();
  }, []);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const flash = (msg: string) => {
    setErrorMsg(null);
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 3500);
  };

  const fetchAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/auth/status');
      const data = (await res.json()) as AuthStatus;
      setAuthStatus(data);
    } catch {
      setAuthError('Unable to reach server authentication endpoint.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async (activeToken: string) => {
    const res = await fetch('/api/admin/dashboard', {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    if (res.status === 401) {
      setToken(null);
      return;
    }
    if (!res.ok) throw new Error('Could not load dashboard data.');
    const data = await res.json();
    setProducts(data.products);
    setAddOns(data.addOns);
    setOrders(data.orders);
    setPaymentRecords(data.paymentRecords || []);
    setCustomers(data.customers || []);
    setActiveQueueCount(data.activeQueueCount || 0);
    setSettings(data.settings);
    setIntegrationStatus(data.integrationStatus || null);
    setAuthStatus({ ...data.authStatus, authenticated: true });
  }, []);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    if (token) {
      loadDashboard(token).catch((err) => setErrorMsg(err.message));
    }
  }, [token, loadDashboard]);

  // Periodically refresh orders while on the Live Queue tab
  useEffect(() => {
    if (!token || activeTab !== 'orders') return;
    const interval = setInterval(() => {
      loadDashboard(token).catch(() => {});
    }, 8000);
    return () => clearInterval(interval);
  }, [token, activeTab, loadDashboard]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (!authStatus) return;

    if (authStatus.needsSetup) {
      if (passwordInput.trim().length < 8) {
        setAuthError('Choose a password of at least 8 characters.');
        return;
      }
      if (passwordInput !== confirmPasswordInput) {
        setAuthError('Passwords do not match.');
        return;
      }
      const res = await fetch('/api/admin/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Setup failed.');
        return;
      }
      setToken(data.token);
      setPasswordInput('');
      setConfirmPasswordInput('');
      return;
    }

    const res = await fetch('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: passwordInput }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAuthError(data.error || 'Invalid password.');
      return;
    }
    setToken(data.token);
    setPasswordInput('');
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/admin/auth/logout', {
        method: 'POST',
        headers: authHeaders(),
      });
    }
    setToken(null);
    fetchAuthStatus();
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    try {
      await signInWithGoogleAdmin();
      flash('Signed in to Firebase Auth with Google.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleSyncToFirestore = async () => {
    if (!settings) return;
    setSyncingFirestore(true);
    setErrorMsg(null);
    try {
      await syncAdminStateToFirestore({
        products,
        addOns,
        settings,
        orders,
        paymentRecords,
        customers,
      });
      flash('Synced catalog, live queue, orders, customers, and payment records to Cloud Firestore.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not sync to Firestore. Ensure you are signed in with the owner Google account.'
      );
    } finally {
      setSyncingFirestore(false);
    }
  };

  // Product actions
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setErrorMsg(null);
    const isNew = !editingProduct.id;
    const url = isNew ? '/api/admin/products' : `/api/admin/products/${editingProduct.id}`;
    const res = await fetch(url, {
      method: isNew ? 'POST' : 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(editingProduct),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Failed to save product.');
      return;
    }
    setEditingProduct(null);
    if (token) await loadDashboard(token);
    onCatalogMutated();
    flash(isNew ? 'Product added to menu.' : 'Product updated.');
  };

  const handleToggleProductAvailability = async (product: Product) => {
    const res = await fetch(`/api/admin/products/${product.id}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ available: !product.available }),
    });
    if (res.ok && token) {
      await loadDashboard(token);
      onCatalogMutated();
    }
  };

  const handleConfirmAllPrices = async () => {
    const res = await fetch('/api/admin/products/confirm-all', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.ok && token) {
      await loadDashboard(token);
      onCatalogMutated();
      flash('All menu prices marked confirmed by shop owner.');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const res = await fetch(`/api/admin/products/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok && token) {
      await loadDashboard(token);
      onCatalogMutated();
      flash('Product deleted.');
    }
  };

  const handleImageFileUpload = async (
    file: File,
    onSuccessUrl: (url: string) => void
  ) => {
    setUploadingImage(true);
    setErrorMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Could not read file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/admin/upload', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      onSuccessUrl(data.url);
      flash('Image uploaded successfully.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  // Add-on actions
  const handleCreateAddOn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const res = await fetch('/api/admin/addons', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        name: newAddOnName,
        price: newAddOnPrice.trim() === '' ? null : Number(newAddOnPrice),
        available: true,
        appliesToCategories: newAddOnCategories,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not create add-on.');
      return;
    }
    setNewAddOnName('');
    setNewAddOnPrice('');
    if (token) await loadDashboard(token);
    onCatalogMutated();
    flash('Add-on created.');
  };

  const handleUpdateAddOn = async (addon: AddOn, patch: Partial<AddOn>) => {
    const res = await fetch(`/api/admin/addons/${addon.id}`, {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(patch),
    });
    if (res.ok && token) {
      await loadDashboard(token);
      onCatalogMutated();
      flash(`Updated "${addon.name}".`);
    } else {
      const data = await res.json().catch(() => ({}));
      setErrorMsg(data.error || 'Failed to update add-on.');
    }
  };

  const handleDeleteAddOn = async (id: string) => {
    const res = await fetch(`/api/admin/addons/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok && token) {
      await loadDashboard(token);
      onCatalogMutated();
      flash('Add-on deleted.');
    }
  };

  // Live Queue & Order Actions
  const handleOrderAction = async (orderId: string, action: string) => {
    setErrorMsg(null);
    const res = await fetch(`/api/admin/orders/${encodeURIComponent(orderId)}/action`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not update order.');
      return;
    }
    if (token) await loadDashboard(token);
    if (firebaseUser && settings && data.order) {
      syncSingleOrderToFirestore(data.order, activeQueueCount, settings).catch(() => {});
    }
    flash(`Order #${orderId} updated (${data.order?.orderStatus}).`);
  };

  const handleSendWhatsApp = async (
    orderId: string,
    template: WhatsAppTemplateKey
  ): Promise<{ log: NotificationLogEntry; fallbackUrl: string } | null> => {
    setErrorMsg(null);
    const res = await fetch('/api/admin/notifications/whatsapp', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ orderId, template }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Could not dispatch WhatsApp notification.');
      return null;
    }
    if (token) await loadDashboard(token);
    return {
      log: data.log as NotificationLogEntry,
      fallbackUrl: data.fallbackUrl as string,
    };
  };

  // Settings save
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setErrorMsg(null);
    const res = await fetch('/api/admin/settings', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify(settings),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Failed to save settings.');
      return;
    }
    setSettings(data.settings);
    if (data.integrationStatus) setIntegrationStatus(data.integrationStatus);
    onCatalogMutated();
    flash('Shop, UPI, queue, and notification settings saved.');
  };

  // Auth Gate Screen
  if (!token) {
    return (
      <div className="min-h-screen bg-[#140B08] text-[#FAF4EC] flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md rounded-3xl bg-[#1F120D] border border-[#FAF4EC]/12 p-7 sm:p-8 shadow-2xl">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-1.5 text-xs text-[#E9DCCB]/75 hover:text-[#FAF4EC] mb-6 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Storefront</span>
          </button>

          <div className="flex items-center gap-2.5 text-[#D49B54] mb-2">
            <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            <span className="text-xs font-medium tracking-wider uppercase">
              Protected Owner Portal
            </span>
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-semibold">
            {authStatus?.needsSetup
              ? 'Set Owner Admin Password'
              : 'Flavor of Waffle Admin'}
          </h1>

          <p className="text-xs sm:text-sm text-[#E9DCCB]/75 mt-2 leading-relaxed">
            {authLoading
              ? 'Checking server authentication status...'
              : authStatus?.needsSetup
                ? 'First-run setup: claim your shop owner password now. It is salted and hashed on the server. Configuring ADMIN_PASSWORD in server secrets will always take precedence.'
                : 'Sign in with your server-verified owner password to manage live UPI orders, the real-time kitchen queue, 40 menu items, add-ons, and WhatsApp settings.'}
          </p>

          {!authLoading && (
            <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-medium text-[#E9DCCB] mb-1.5"
                >
                  {authStatus?.needsSetup ? 'New Owner Password (min 8 chars)' : 'Owner Password'}
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter secure password"
                  className="w-full px-4 py-3 min-h-[44px] rounded-xl bg-[#140B08] border border-[#FAF4EC]/15 text-sm text-[#FAF4EC] focus:outline-none focus:border-[#D49B54]"
                />
              </div>

              {authStatus?.needsSetup && (
                <div>
                  <label
                    htmlFor="admin-password-confirm"
                    className="block text-xs font-medium text-[#E9DCCB] mb-1.5"
                  >
                    Confirm Owner Password
                  </label>
                  <input
                    id="admin-password-confirm"
                    type="password"
                    required
                    value={confirmPasswordInput}
                    onChange={(e) => setConfirmPasswordInput(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full px-4 py-3 min-h-[44px] rounded-xl bg-[#140B08] border border-[#FAF4EC]/15 text-sm text-[#FAF4EC] focus:outline-none focus:border-[#D49B54]"
                  />
                </div>
              )}

              {authError && (
                <p
                  role="alert"
                  className="p-3 rounded-xl bg-red-950/60 border border-red-400/30 text-xs text-red-200"
                >
                  {authError}
                </p>
              )}

              <button
                type="submit"
                className="w-full py-3 min-h-[46px] rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] transition-colors cursor-pointer"
              >
                {authStatus?.needsSetup ? 'Claim Owner Access' : 'Sign In to Dashboard'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const visibleProducts =
    categoryFilter === 'All'
      ? products
      : products.filter((p) => p.category === categoryFilter);
  const unconfirmedPrices = products.filter((p) => !p.priceConfirmedByOwner).length;

  return (
    <div className="min-h-screen bg-[#FAF4EC] text-[#1E120D]">
      {/* Admin Top Header */}
      <header className="sticky top-0 z-30 bg-[#140B08] text-[#FAF4EC] border-b border-[#FAF4EC]/10">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1.5 text-xs text-[#E9DCCB]/80 hover:text-[#FAF4EC] whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Storefront</span>
            </button>
            <span className="font-display text-lg font-semibold truncate">
              Owner Admin Dashboard
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {firebaseUser ? (
              <button
                type="button"
                disabled={syncingFirestore}
                onClick={handleSyncToFirestore}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#D49B54]/20 border border-[#D49B54]/40 text-[#F3C88B] text-xs font-medium hover:bg-[#D49B54]/30 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>{syncingFirestore ? 'Syncing...' : 'Sync Firestore'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#FAF4EC]/20 text-xs font-medium hover:bg-[#FAF4EC]/10 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Connect Firebase Google</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#FAF4EC]/20 text-xs font-medium hover:bg-[#FAF4EC]/10 transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-8 space-y-6">
        {/* Feedback banners */}
        {feedback && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-900 text-emerald-50 text-sm flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback}</span>
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-red-100 border border-red-300 text-red-900 text-sm"
          >
            {errorMsg}
          </div>
        )}

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
            <span className="text-xs text-[#6B4E3D]">Live Orders / Queue</span>
            <p className="font-mono tabular-nums text-2xl font-bold mt-1">
              {orders.length}{' '}
              <span className="text-xs font-normal text-[#7C4F2B]">
                ({activeQueueCount} in queue)
              </span>
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
            <span className="text-xs text-[#6B4E3D]">Menu Items</span>
            <p className="font-mono tabular-nums text-2xl font-bold mt-1">{products.length}</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
            <span className="text-xs text-[#6B4E3D]">Prices Pending Confirmation</span>
            <p className="font-mono tabular-nums text-2xl font-bold mt-1">{unconfirmedPrices}</p>
          </div>
          <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
            <span className="text-xs text-[#6B4E3D]">Configured Add-ons</span>
            <p className="font-mono tabular-nums text-2xl font-bold mt-1">{addOns.length}</p>
          </div>
        </div>

        {/* Admin Section Tabs */}
        <div
          role="tablist"
          aria-label="Admin sections"
          className="flex flex-wrap gap-1.5 p-1 bg-[#EFE5D8] rounded-xl w-fit"
        >
          {(
            [
              ['orders', `Live Orders & Queue (${orders.length})`],
              ['products', `Products (${products.length})`],
              ['addons', `Add-Ons (${addOns.length})`],
              ['settings', 'Shop Settings'],
            ] as [AdminTab, string][]
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              role="tab"
              aria-selected={activeTab === tabKey}
              onClick={() => setActiveTab(tabKey)}
              className={`px-4 py-2 min-h-[40px] rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === tabKey
                  ? 'bg-[#1E120D] text-[#FAF4EC]'
                  : 'text-[#4B3429] hover:text-[#1E120D]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* TAB 1: LIVE ORDERS & QUEUE */}
        {activeTab === 'orders' && (
          <AdminLiveQueuePanel
            orders={orders}
            activeQueueCount={activeQueueCount}
            integrationStatus={integrationStatus}
            onRefresh={() => {
              if (token) loadDashboard(token).catch(() => {});
            }}
            onOrderAction={handleOrderAction}
            onSendWhatsApp={handleSendWhatsApp}
          />
        )}

        {/* TAB 2: PRODUCTS (All 40 items preserved) */}
        {activeTab === 'products' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {(['All', ...CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                      categoryFilter === cat
                        ? 'bg-[#1E120D] text-[#FAF4EC] border-[#1E120D]'
                        : 'bg-white text-[#4B3429] border-[#1E120D]/15'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {unconfirmedPrices > 0 && (
                  <button
                    type="button"
                    onClick={handleConfirmAllPrices}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#1E120D]/20 bg-white text-xs font-semibold hover:bg-[#EFE5D8] cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Confirm All {unconfirmedPrices} Prices</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setEditingProduct({
                      name: '',
                      category: 'Waffle',
                      price: 150,
                      description: '',
                      image: '/src/assets/images/waffle_triple_chocolate_1795979660699.jpg',
                      available: true,
                      priceConfirmedByOwner: true,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Product</span>
                </button>
              </div>
            </div>

            {editingProduct && (
              <form
                onSubmit={handleSaveProduct}
                className="p-6 rounded-2xl bg-white border border-[#1E120D]/15 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-xl font-semibold">
                    {editingProduct.id ? `Edit ${editingProduct.name}` : 'Add New Menu Item'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="text-xs text-[#6B4E3D] hover:underline cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="prod-name" className="block text-xs font-semibold mb-1">
                      Product Name
                    </label>
                    <input
                      id="prod-name"
                      type="text"
                      required
                      value={editingProduct.name ?? ''}
                      onChange={(e) =>
                        setEditingProduct((p) => ({ ...p, name: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="prod-cat" className="block text-xs font-semibold mb-1">
                      Category
                    </label>
                    <select
                      id="prod-cat"
                      value={editingProduct.category ?? 'Waffle'}
                      onChange={(e) =>
                        setEditingProduct((p) => ({
                          ...p,
                          category: e.target.value as ProductCategory,
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm bg-white"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="prod-price" className="block text-xs font-semibold mb-1">
                      Price (INR)
                    </label>
                    <input
                      id="prod-price"
                      type="number"
                      min={0}
                      required
                      value={editingProduct.price ?? 0}
                      onChange={(e) =>
                        setEditingProduct((p) => ({ ...p, price: Number(e.target.value) }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="prod-desc" className="block text-xs font-semibold mb-1">
                    Description
                  </label>
                  <textarea
                    id="prod-desc"
                    rows={2}
                    value={editingProduct.description ?? ''}
                    onChange={(e) =>
                      setEditingProduct((p) => ({ ...p, description: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                  <div>
                    <label htmlFor="prod-img" className="block text-xs font-semibold mb-1">
                      Image Path or HTTPS URL
                    </label>
                    <input
                      id="prod-img"
                      type="text"
                      value={editingProduct.image ?? ''}
                      onChange={(e) =>
                        setEditingProduct((p) => ({ ...p, image: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono"
                    />
                  </div>

                  <div>
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#1E120D]/20 text-xs font-semibold hover:bg-[#EFE5D8] cursor-pointer">
                      <Upload className="w-4 h-4" />
                      <span>{uploadingImage ? 'Uploading...' : 'Upload Shop Photo'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            handleImageFileUpload(file, (url) =>
                              setEditingProduct((p) => ({ ...p, image: url }))
                            );
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-6 pt-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingProduct.available)}
                      onChange={(e) =>
                        setEditingProduct((p) => ({ ...p, available: e.target.checked }))
                      }
                    />
                    <span>Available for ordering</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(editingProduct.priceConfirmedByOwner)}
                      onChange={(e) =>
                        setEditingProduct((p) => ({
                          ...p,
                          priceConfirmedByOwner: e.target.checked,
                        }))
                      }
                    />
                    <span>Price confirmed by shop owner</span>
                  </label>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>Save Product</span>
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto rounded-2xl bg-white border border-[#1E120D]/10">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#EFE5D8]/70 text-xs text-[#5D4335] border-b border-[#1E120D]/10">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Item</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold">Price (INR)</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E120D]/8">
                  {visibleProducts.map((product) => (
                    <tr key={product.id} className="hover:bg-[#FAF4EC]/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <WaffleImage
                            src={product.image}
                            alt={product.name}
                            className="w-11 h-11 rounded-lg object-cover shrink-0 bg-[#1B0F0B]"
                          />
                          <div>
                            <p className="font-medium text-[#1E120D]">{product.name}</p>
                            <p className="text-xs text-[#6B4E3D] line-clamp-1 max-w-xs">
                              {product.description}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5D4335] whitespace-nowrap">
                        {product.category}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatINR(product.price)}
                        {!product.priceConfirmedByOwner && (
                          <span className="block font-sans text-[11px] font-normal text-[#8A6D5C]">
                            Pending confirmation
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleToggleProductAvailability(product)}
                          className="text-xs font-medium underline underline-offset-2 text-[#4B3429] hover:text-[#1E120D] cursor-pointer"
                        >
                          {product.available ? 'Available' : 'Unavailable'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingProduct(product)}
                            className="px-3 py-1.5 rounded-lg border border-[#1E120D]/15 text-xs font-medium hover:bg-[#EFE5D8] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(product.id)}
                            aria-label={`Delete ${product.name}`}
                            className="p-1.5 rounded-lg text-[#8F2D2D] hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: ADD-ONS */}
        {activeTab === 'addons' && (
          <div className="space-y-6">
            <form
              onSubmit={handleCreateAddOn}
              className="p-6 rounded-2xl bg-white border border-[#1E120D]/10 space-y-4"
            >
              <h2 className="font-display text-xl font-semibold">Create New Add-On</h2>
              <p className="text-xs text-[#6B4E3D]">
                Leave price blank if you prefer to confirm it per order, or enter an exact INR amount to auto-calculate customer totals.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="addon-name" className="block text-xs font-semibold mb-1">
                    Add-On Name
                  </label>
                  <input
                    id="addon-name"
                    type="text"
                    required
                    value={newAddOnName}
                    onChange={(e) => setNewAddOnName(e.target.value)}
                    placeholder="e.g. Roasted Hazelnuts"
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="addon-price" className="block text-xs font-semibold mb-1">
                    Price in INR (Optional)
                  </label>
                  <input
                    id="addon-price"
                    type="number"
                    min={0}
                    value={newAddOnPrice}
                    onChange={(e) => setNewAddOnPrice(e.target.value)}
                    placeholder="Leave empty if unpriced"
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] cursor-pointer"
                  >
                    Create Add-On
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="font-semibold text-[#5D4335]">Applies to:</span>
                {CATEGORIES.map((cat) => (
                  <label key={cat} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newAddOnCategories.includes(cat)}
                      onChange={(e) =>
                        setNewAddOnCategories((prev) =>
                          e.target.checked
                            ? [...prev, cat]
                            : prev.filter((c) => c !== cat)
                        )
                      }
                    />
                    <span>{cat}</span>
                  </label>
                ))}
              </div>
            </form>

            <div className="space-y-3">
              {addOns.map((addon) => (
                <AddOnRow
                  key={addon.id}
                  addon={addon}
                  onUpdate={handleUpdateAddOn}
                  onDelete={handleDeleteAddOn}
                />
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: EXTENDED SHOP, UPI, QUEUE & NOTIFICATION SETTINGS */}
        {activeTab === 'settings' && settings && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-7 p-6 rounded-2xl bg-white border border-[#1E120D]/10 space-y-5"
            >
              <h2 className="font-display text-xl font-semibold">
                Shop, UPI Payment, Queue &amp; WhatsApp Settings
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="set-name" className="block text-xs font-semibold mb-1">
                    Shop Name
                  </label>
                  <input
                    id="set-name"
                    type="text"
                    value={settings.shopName}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, shopName: e.target.value } : s))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="set-wa" className="block text-xs font-semibold mb-1">
                    WhatsApp Business Number (with 91)
                  </label>
                  <input
                    id="set-wa"
                    type="text"
                    value={settings.whatsappNumber}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, whatsappNumber: e.target.value } : s))
                    }
                    placeholder="e.g. 9198XXXXXXXX"
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono"
                  />
                </div>
              </div>

              {/* UPI Payment Configuration */}
              <div className="p-4 rounded-2xl bg-[#FAF4EC] border border-[#1E120D]/10 space-y-3">
                <h3 className="font-display text-base font-semibold">Dynamic UPI Configuration</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="set-upi-provider" className="block text-xs font-semibold mb-1">
                      UPI Payment Mode / Provider
                    </label>
                    <select
                      id="set-upi-provider"
                      value={settings.upiProvider}
                      onChange={(e) =>
                        setSettings((s) =>
                          s ? { ...s, upiProvider: e.target.value as UpiProvider } : s
                        )
                      }
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm bg-white"
                    >
                      {UPI_PROVIDERS.map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="set-upi-id" className="block text-xs font-semibold mb-1">
                      Shop UPI ID / VPA (Enables Dynamic QR)
                    </label>
                    <input
                      id="set-upi-id"
                      type="text"
                      value={settings.upiId}
                      onChange={(e) =>
                        setSettings((s) => (s ? { ...s, upiId: e.target.value } : s))
                      }
                      placeholder="e.g. flavorofwaffle@okaxis"
                      className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono bg-white"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="set-upi-merchant" className="block text-xs font-semibold mb-1">
                    UPI Merchant Display Name
                  </label>
                  <input
                    id="set-upi-merchant"
                    type="text"
                    value={settings.upiMerchantName}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, upiMerchantName: e.target.value } : s))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="set-upi-note" className="block text-xs font-semibold mb-1">
                    UPI Payment Guidance Note
                  </label>
                  <textarea
                    id="set-upi-note"
                    rows={2}
                    value={settings.upiNote}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, upiNote: e.target.value } : s))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm bg-white"
                  />
                </div>
              </div>

              {/* Queue & Notification Settings */}
              <div className="p-4 rounded-2xl bg-[#FAF4EC] border border-[#1E120D]/10 space-y-3">
                <h3 className="font-display text-base font-semibold">
                  Live Queue &amp; WhatsApp Notification Rules
                </h3>

                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoQueueOnAccept}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, autoQueueOnAccept: e.target.checked } : s))
                    }
                  />
                  <span>Automatically place order into Waiting in Queue upon acceptance</span>
                </label>

                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.showEstimatedWait}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, showEstimatedWait: e.target.checked } : s))
                    }
                  />
                  <span>
                    Show estimated wait time on customer tracking page (requires positive prep minutes below)
                  </span>
                </label>

                <div className="max-w-xs">
                  <label htmlFor="set-prep-mins" className="block text-xs font-semibold mb-1">
                    Average Prep Time per Order (minutes)
                  </label>
                  <input
                    id="set-prep-mins"
                    type="number"
                    min={0}
                    max={120}
                    value={settings.avgPrepMinutesPerOrder}
                    onChange={(e) =>
                      setSettings((s) =>
                        s ? { ...s, avgPrepMinutesPerOrder: Number(e.target.value) } : s
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono bg-white"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoSendWhatsapp}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, autoSendWhatsapp: e.target.checked } : s))
                    }
                  />
                  <span>
                    Auto-dispatch WhatsApp Cloud API messages on status transitions (for opted-in customers when server API credentials are configured)
                  </span>
                </label>
              </div>

              <div>
                <label htmlFor="set-address" className="block text-xs font-semibold mb-1">
                  Shop Address
                </label>
                <input
                  id="set-address"
                  type="text"
                  value={settings.address}
                  onChange={(e) =>
                    setSettings((s) => (s ? { ...s, address: e.target.value } : s))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="set-phone" className="block text-xs font-semibold mb-1">
                    Contact Phone
                  </label>
                  <input
                    id="set-phone"
                    type="text"
                    value={settings.contactPhone}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, contactPhone: e.target.value } : s))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="set-hours" className="block text-xs font-semibold mb-1">
                    Opening Hours
                  </label>
                  <input
                    id="set-hours"
                    type="text"
                    value={settings.openingHours}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, openingHours: e.target.value } : s))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="set-logo" className="block text-xs font-semibold mb-1">
                  Shop Logo URL (Optional)
                </label>
                <div className="flex gap-2">
                  <input
                    id="set-logo"
                    type="text"
                    value={settings.logoUrl}
                    onChange={(e) =>
                      setSettings((s) => (s ? { ...s, logoUrl: e.target.value } : s))
                    }
                    placeholder="/uploads/... or https://..."
                    className="flex-1 px-3 py-2 rounded-xl border border-[#1E120D]/15 text-sm font-mono"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#1E120D]/20 text-xs font-semibold hover:bg-[#EFE5D8] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          handleImageFileUpload(file, (url) =>
                            setSettings((s) => (s ? { ...s, logoUrl: url } : s))
                          );
                        }
                      }}
                    />
                  </label>
                </div>
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-semibold hover:bg-[#3A2218] cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Save All Settings</span>
              </button>
            </form>

            {/* Right Column: Firebase Cloud Firestore + Server-Side Integration Status */}
            <div className="lg:col-span-5 space-y-5">
              {/* Firebase Cloud Firestore Card */}
              <div className="p-6 rounded-2xl bg-white border border-[#1E120D]/10 space-y-4">
                <div className="flex items-center gap-2 text-[#7C4F2B]">
                  <Cloud className="w-5 h-5" />
                  <h2 className="font-display text-xl font-semibold text-[#1E120D]">
                    Firebase &amp; Cloud Firestore
                  </h2>
                </div>

                <div className="p-3.5 rounded-xl bg-[#FAF4EC] border border-[#1E120D]/10 text-xs space-y-1.5 font-mono">
                  <p>
                    Project: <strong>{FIREBASE_PROJECT_ID}</strong>
                  </p>
                  <p className="break-all">
                    Database: <strong>{FIRESTORE_DATABASE_ID}</strong>
                  </p>
                  <p>
                    Firebase Auth:{' '}
                    <strong>
                      {firebaseUser ? `${firebaseUser.email}` : 'Not Signed In'}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {!firebaseUser ? (
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      className="px-4 py-2 rounded-full bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] cursor-pointer"
                    >
                      Sign In with Google Owner Account
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={syncingFirestore}
                        onClick={handleSyncToFirestore}
                        className="px-4 py-2 rounded-full bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] disabled:opacity-50 cursor-pointer"
                      >
                        {syncingFirestore ? 'Syncing to Firestore...' : 'Sync All Collections Now'}
                      </button>
                      <button
                        type="button"
                        onClick={() => signOutFirebaseAdmin()}
                        className="px-4 py-2 rounded-full border border-[#1E120D]/20 text-xs font-medium hover:bg-[#EFE5D8] cursor-pointer"
                      >
                        Disconnect Google
                      </button>
                    </>
                  )}
                </div>

                <p className="text-[11px] text-[#6B4E3D] leading-relaxed">
                  Collections secured by deployed <code>firestore.rules</code>: products, categories, addons, orders, queue, customers, shop_settings, payment_records, and admins.
                </p>
              </div>

              {/* Server Secrets & Webhook Readiness (Read-only booleans, never exposes secrets) */}
              <div className="p-6 rounded-2xl bg-white border border-[#1E120D]/10 space-y-3">
                <div className="flex items-center gap-2 text-[#7C4F2B]">
                  <Database className="w-5 h-5" />
                  <h2 className="font-display text-xl font-semibold text-[#1E120D]">
                    Server Integration Readiness
                  </h2>
                </div>

                <ul className="space-y-2 text-xs">
                  <li className="flex items-center justify-between p-2.5 rounded-xl bg-[#FAF4EC]">
                    <span>Dynamic UPI VPA</span>
                    <strong>
                      {integrationStatus?.upiConfigured ? 'Configured' : 'Manual Fallback'}
                    </strong>
                  </li>
                  <li className="flex items-center justify-between p-2.5 rounded-xl bg-[#FAF4EC]">
                    <span>Payment Webhook (HMAC)</span>
                    <strong>
                      {integrationStatus?.paymentWebhookConfigured
                        ? 'Configured'
                        : 'Not Configured'}
                    </strong>
                  </li>
                  <li className="flex items-center justify-between p-2.5 rounded-xl bg-[#FAF4EC]">
                    <span>WhatsApp Business Cloud API</span>
                    <strong>
                      {integrationStatus?.whatsappApiConfigured
                        ? 'Configured'
                        : 'Manual Link Fallback'}
                    </strong>
                  </li>
                </ul>

                <p className="text-[11px] text-[#6B4E3D] leading-relaxed">
                  Server-only env variables (never stored in browser): <code>PAYMENT_WEBHOOK_SECRET</code>,{' '}
                  <code>WHATSAPP_ACCESS_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>. Webhook endpoint:{' '}
                  <code>POST /api/payments/webhook</code>.
                </p>

                <button
                  type="button"
                  onClick={() => setShowSchemaSql((prev) => !prev)}
                  className="text-xs font-semibold text-[#7C4F2B] hover:underline cursor-pointer"
                >
                  {showSchemaSql ? 'Hide Optional Supabase SQL' : 'View Optional Supabase SQL'}
                </button>
                {showSchemaSql && (
                  <pre className="p-3 rounded-xl bg-[#140B08] text-[#FAF4EC] text-[11px] font-mono overflow-x-auto max-h-56">
                    {SUPABASE_SCHEMA_SQL}
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function AddOnRow({
  addon,
  onUpdate,
  onDelete,
}: {
  addon: AddOn;
  onUpdate: (addon: AddOn, patch: Partial<AddOn>) => void;
  onDelete: (id: string) => void;
}) {
  const [priceStr, setPriceStr] = useState(addon.price === null ? '' : String(addon.price));

  useEffect(() => {
    setPriceStr(addon.price === null ? '' : String(addon.price));
  }, [addon.price]);

  return (
    <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h3 className="font-medium text-sm text-[#1E120D]">{addon.name}</h3>
        <p className="text-xs text-[#6B4E3D] mt-0.5">
          Applies to: {addon.appliesToCategories.join(', ')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor={`addon-price-${addon.id}`} className="text-xs text-[#5D4335]">
            INR:
          </label>
          <input
            id={`addon-price-${addon.id}`}
            type="number"
            min={0}
            value={priceStr}
            onChange={(e) => setPriceStr(e.target.value)}
            placeholder="Unset"
            className="w-24 px-2.5 py-1.5 rounded-lg border border-[#1E120D]/15 text-xs font-mono"
          />
          <button
            type="button"
            onClick={() =>
              onUpdate(addon, {
                price: priceStr.trim() === '' ? null : Number(priceStr),
              })
            }
            className="px-3 py-1.5 rounded-lg bg-[#1E120D] text-[#FAF4EC] text-xs font-medium hover:bg-[#3A2218] cursor-pointer"
          >
            Save Price
          </button>
        </div>

        <button
          type="button"
          onClick={() => onUpdate(addon, { available: !addon.available })}
          className="px-3 py-1.5 rounded-lg border border-[#1E120D]/15 text-xs font-medium hover:bg-[#EFE5D8] cursor-pointer"
        >
          {addon.available ? 'Active' : 'Hidden'}
        </button>

        <button
          type="button"
          onClick={() => onDelete(addon.id)}
          aria-label={`Delete add-on ${addon.name}`}
          className="p-1.5 rounded-lg text-[#8F2D2D] hover:bg-red-50 cursor-pointer"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
