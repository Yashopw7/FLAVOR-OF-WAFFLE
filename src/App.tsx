import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { BrandStoryAndVisit } from './components/BrandStoryAndVisit';
import { CartDrawer } from './components/CartDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FlavourHero } from './components/FlavourHero';
import { MenuShowcase } from './components/MenuShowcase';
import { Navbar } from './components/Navbar';
import { OrderTrackingPage } from './components/OrderTrackingPage';
import { ProductModal } from './components/ProductModal';
import {
  INITIAL_ADDONS,
  INITIAL_PRODUCTS,
  INITIAL_SHOP_SETTINGS,
} from './data/initialMenu';
import { testFirestoreConnection } from './lib/firebase';
import type {
  AddOn,
  CartItem,
  Product,
  PublicBootstrapPayload,
  SelectedAddOn,
  ServerIntegrationStatus,
  ShopSettings,
} from './types/shop';
import { buildCartItemKey, calculateCartTotals } from './utils/pricing';

const CART_STORAGE_KEY = 'fow_cart_v1';

type AppRoute =
  | { view: 'store' }
  | { view: 'admin' }
  | { view: 'track'; orderId: string; trackingToken: string };

function readInitialCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is CartItem =>
        Boolean(item) &&
        typeof item.cartItemId === 'string' &&
        typeof item.productId === 'string' &&
        typeof item.productName === 'string' &&
        typeof item.basePrice === 'number' &&
        typeof item.quantity === 'number' &&
        item.quantity > 0 &&
        Array.isArray(item.selectedAddOns)
    );
  } catch {
    return [];
  }
}

function parseRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') return { view: 'store' };
  const pathname = window.location.pathname;
  if (pathname.startsWith('/admin')) {
    return { view: 'admin' };
  }
  const trackMatch = /^\/track\/([^/]+)/.exec(pathname);
  if (trackMatch) {
    const params = new URLSearchParams(window.location.search);
    return {
      view: 'track',
      orderId: decodeURIComponent(trackMatch[1]),
      trackingToken: params.get('token') || '',
    };
  }
  return { view: 'store' };
}

function FlavorOfWaffleApp() {
  const [route, setRoute] = useState<AppRoute>(parseRouteFromLocation);
  const [products, setProducts] = useState<Product[]>(INITIAL_PRODUCTS);
  const [addOns, setAddOns] = useState<AddOn[]>(INITIAL_ADDONS);
  const [settings, setSettings] = useState<ShopSettings>(INITIAL_SHOP_SETTINGS);
  const [integrationStatus, setIntegrationStatus] = useState<ServerIntegrationStatus | undefined>(
    undefined
  );

  const [cart, setCart] = useState<CartItem[]>(readInitialCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [activeModalProduct, setActiveModalProduct] = useState<Product | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fetchCatalog = useCallback(async () => {
    try {
      const res = await fetch('/api/public/bootstrap');
      if (!res.ok) return;
      const data = (await res.json()) as PublicBootstrapPayload;
      if (Array.isArray(data.products) && data.products.length > 0) {
        setProducts(data.products);
      }
      if (Array.isArray(data.addOns)) {
        setAddOns(data.addOns);
      }
      if (data.settings) {
        setSettings(data.settings);
      }
      if (data.integrationStatus) {
        setIntegrationStatus(data.integrationStatus);
      }
    } catch {
      // Keep deterministic seeded menu if offline
    }
  }, []);

  useEffect(() => {
    fetchCatalog();
    testFirestoreConnection().catch(() => {});
  }, [fetchCatalog]);

  // Sync SPA popstate for / <-> /admin <-> /track/:orderId
  useEffect(() => {
    const onPopState = () => {
      setRoute(parseRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Persist cart to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  const navigateToStore = () => {
    if (window.location.pathname !== '/' || window.location.search !== '') {
      window.history.pushState({}, '', '/');
    }
    setRoute({ view: 'store' });
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigateToAdmin = () => {
    if (window.location.pathname !== '/admin') {
      window.history.pushState({}, '', '/admin');
    }
    setRoute({ view: 'admin' });
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const navigateToTrackOrder = (orderId: string, trackingToken: string) => {
    const url = `/track/${encodeURIComponent(orderId)}?token=${encodeURIComponent(trackingToken)}`;
    window.history.pushState({}, '', url);
    setRoute({ view: 'track', orderId, trackingToken });
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2400);
  };

  const handleAddToCart = (
    product: Product,
    selectedAddOns: SelectedAddOn[],
    quantity: number
  ) => {
    const cartItemId = buildCartItemKey(
      product.id,
      selectedAddOns.map((a) => a.id)
    );
    setCart((prev) => {
      const existingIdx = prev.findIndex((item) => item.cartItemId === cartItemId);
      if (existingIdx !== -1) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: Math.min(25, next[existingIdx].quantity + quantity),
        };
        return next;
      }
      return [
        ...prev,
        {
          cartItemId,
          productId: product.id,
          productName: product.name,
          category: product.category,
          basePrice: product.price,
          image: product.image,
          quantity,
          selectedAddOns,
        },
      ];
    });
    showToast(`Added ${product.name} (${product.category}) to bag`);
  };

  const handleQuickAdd = (product: Product) => {
    handleAddToCart(product, [], 1);
  };

  const handleUpdateQty = (cartItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.cartItemId === cartItemId
            ? { ...item, quantity: Math.min(25, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (cartItemId: string) => {
    setCart((prev) => prev.filter((item) => item.cartItemId !== cartItemId));
  };

  const handleClearCart = () => {
    setCart([]);
  };

  const { itemCount } = calculateCartTotals(cart);

  if (route.view === 'admin') {
    return (
      <AdminDashboard
        onBackToStore={navigateToStore}
        onCatalogMutated={fetchCatalog}
      />
    );
  }

  if (route.view === 'track') {
    return (
      <OrderTrackingPage
        orderId={route.orderId}
        trackingToken={route.trackingToken}
        onBackToStore={navigateToStore}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#140B08] text-[#FAF4EC]">
      <Navbar
        settings={settings}
        cartCount={itemCount}
        onOpenCart={() => setCartOpen(true)}
        onNavigateHome={navigateToStore}
      />

      <main>
        <FlavourHero
          products={products}
          onQuickAdd={handleQuickAdd}
          onCustomize={(product) => setActiveModalProduct(product)}
        />

        <MenuShowcase
          products={products}
          onQuickAdd={handleQuickAdd}
          onSelectProduct={(product) => setActiveModalProduct(product)}
        />

        <BrandStoryAndVisit
          settings={settings}
          onOpenAdmin={navigateToAdmin}
        />
      </main>

      <ProductModal
        product={activeModalProduct}
        addOns={addOns}
        onClose={() => setActiveModalProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartDrawer
        open={cartOpen}
        items={cart}
        settings={settings}
        integrationStatus={integrationStatus}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={handleClearCart}
        onTrackOrder={navigateToTrackOrder}
      />

      {/* Quiet Add-to-Bag Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 px-4 py-3 rounded-2xl bg-[#1E120D] border border-[#D49B54]/45 text-[#FAF4EC] shadow-xl flex items-center gap-4 text-xs sm:text-sm"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => {
              setToastMessage(null);
              setCartOpen(true);
            }}
            className="font-semibold text-[#D49B54] hover:text-[#E7BC7E] whitespace-nowrap cursor-pointer"
          >
            View Bag
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FlavorOfWaffleApp />
    </ErrorBoundary>
  );
}
