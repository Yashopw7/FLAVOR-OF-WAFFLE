import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import {
  claimInitialAdminPassword,
  createAdminSession,
  getAdminAuthStatus,
  loadStore,
  revokeAdminSession,
  saveStore,
  verifyAdminPassword,
  verifyAdminSession,
} from './server/store';
import type {
  AddOn,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  PaymentStatus,
  Product,
  ProductCategory,
  ShopSettings,
} from './src/types/shop';
import { calculateItemTotal, isSafeMediaUrl, sanitizeWhatsAppNumber } from './src/utils/pricing';

const PORT = Number(process.env.PORT || 3000);
const VALID_CATEGORIES: ProductCategory[] = ['Popsicle', 'Waffle', 'Stick Waffle'];
const VALID_ORDER_STATUSES: OrderStatus[] = [
  'Awaiting Payment',
  'Payment Verified',
  'Preparing',
  'Ready',
  'Completed',
  'Cancelled',
];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['Awaiting Payment', 'Payment Verified'];

const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  return auth.slice('Bearer '.length).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifyAdminSession(token)) {
    res.status(401).json({ error: 'Unauthorized. Please sign in to the Admin Dashboard.' });
    return;
  }
  next();
}

function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidCategory(val: unknown): val is ProductCategory {
  return typeof val === 'string' && VALID_CATEGORIES.includes(val as ProductCategory);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Ensure uploads dir exists and serve uploaded images safely
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Public bootstrap: products, add-ons, settings (never exposes admin hashes or customer orders)
  app.get('/api/public/bootstrap', (_req, res) => {
    const store = loadStore();
    res.json({
      products: store.products,
      addOns: store.addOns,
      settings: store.settings,
    });
  });

  // Public order creation: server recalculates all prices authoritatively and forces Awaiting Payment
  app.post('/api/orders', (req, res) => {
    const store = loadStore();
    const customerName = sanitizeText(req.body?.customerName, 120);
    const customerMobile = sanitizeText(req.body?.customerMobile, 25);
    const specialInstructions = sanitizeText(req.body?.specialInstructions, 500);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    if (customerName.length < 2) {
      res.status(400).json({ error: 'Please provide a valid customer name.' });
      return;
    }

    const digits = customerMobile.replace(/\D/g, '');
    const validMobile =
      (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) ||
      (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits));
    if (!validMobile) {
      res.status(400).json({ error: 'Please provide a valid 10-digit Indian mobile number.' });
      return;
    }

    if (rawItems.length === 0 || rawItems.length > 50) {
      res.status(400).json({ error: 'Order must contain between 1 and 50 items.' });
      return;
    }

    const productsById = new Map(store.products.map((p) => [p.id, p]));
    const addOnsById = new Map(store.addOns.map((a) => [a.id, a]));

    const itemSnapshots: OrderItemSnapshot[] = [];
    let subtotal = 0;
    let hasUnpricedAddOns = false;

    for (const raw of rawItems) {
      const productId = sanitizeText(raw?.productId, 80);
      const product = productsById.get(productId);
      if (!product) {
        res.status(400).json({ error: `Product "${productId}" was not found.` });
        return;
      }
      if (!product.available) {
        res.status(400).json({ error: `"${product.name}" is currently unavailable.` });
        return;
      }

      const quantity = Math.min(25, Math.max(1, Math.floor(Number(raw?.quantity) || 1)));
      const rawAddOnIds: string[] = Array.isArray(raw?.selectedAddOnIds)
        ? raw.selectedAddOnIds.filter((id: unknown) => typeof id === 'string')
        : [];

      const uniqueAddOnIds = Array.from(new Set(rawAddOnIds));
      const resolvedAddOns = uniqueAddOnIds
        .map((id) => addOnsById.get(id))
        .filter((a): a is AddOn => {
          if (!a || !a.available) return false;
          if (!a.appliesToCategories.includes(product.category)) return false;
          if (a.appliesToProductIds && a.appliesToProductIds.length > 0) {
            return a.appliesToProductIds.includes(product.id);
          }
          return true;
        })
        .map((a) => ({
          id: a.id,
          name: a.name,
          price: a.price,
        }));

      if (resolvedAddOns.some((a) => a.price === null)) {
        hasUnpricedAddOns = true;
      }

      const itemTotal = calculateItemTotal(product.price, resolvedAddOns, quantity);
      subtotal += itemTotal;

      itemSnapshots.push({
        productId: product.id,
        productName: product.name,
        category: product.category,
        quantity,
        basePrice: product.price,
        selectedAddOns: resolvedAddOns,
        itemTotal,
      });
    }

    const order: Order = {
      id: `FOW-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      createdAt: new Date().toISOString(),
      customerName,
      customerMobile,
      specialInstructions,
      items: itemSnapshots,
      subtotal,
      grandTotal: subtotal,
      hasUnpricedAddOns,
      paymentStatus: 'Awaiting Payment',
      orderStatus: 'Awaiting Payment',
    };

    store.orders.unshift(order);
    saveStore(store);
    res.status(201).json({ order });
  });

  // Admin auth status
  app.get('/api/admin/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    const authenticated = verifyAdminSession(token);
    res.json({
      ...getAdminAuthStatus(),
      authenticated,
    });
  });

  // One-time first-run owner password claim
  app.post('/api/admin/auth/setup', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimInitialAdminPassword(password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const token = createAdminSession();
    res.status(201).json({ token });
  });

  // Admin login
  app.post('/api/admin/auth/login', (req, res) => {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!verifyAdminPassword(password)) {
      res.status(401).json({ error: 'Invalid admin password.' });
      return;
    }
    const token = createAdminSession();
    res.json({ token });
  });

  // Admin logout
  app.post('/api/admin/auth/logout', (req, res) => {
    revokeAdminSession(extractBearerToken(req));
    res.json({ ok: true });
  });

  // Protected: Admin full dashboard payload
  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    const store = loadStore();
    res.json({
      products: store.products,
      addOns: store.addOns,
      orders: store.orders,
      settings: store.settings,
      authStatus: getAdminAuthStatus(),
    });
  });

  // Protected: Create product
  app.post('/api/admin/products', requireAdmin, (req, res) => {
    const store = loadStore();
    const name = sanitizeText(req.body?.name, 100);
    const category = req.body?.category;
    const price = Number(req.body?.price);
    const description = sanitizeText(req.body?.description, 320);
    const image = sanitizeText(req.body?.image, 400);
    const available = Boolean(req.body?.available ?? true);
    const priceConfirmedByOwner = Boolean(req.body?.priceConfirmedByOwner ?? true);

    if (name.length < 2) {
      res.status(400).json({ error: 'Product name must be at least 2 characters.' });
      return;
    }
    if (!isValidCategory(category)) {
      res.status(400).json({ error: 'Invalid product category.' });
      return;
    }
    if (!Number.isFinite(price) || price < 0 || price > 50000) {
      res.status(400).json({ error: 'Price must be a valid non-negative INR number.' });
      return;
    }
    if (image && !isSafeMediaUrl(image)) {
      res.status(400).json({ error: 'Image URL must be a safe relative or http(s) URL.' });
      return;
    }

    const newProduct: Product = {
      id: `prod-${crypto.randomBytes(4).toString('hex')}`,
      name,
      category,
      price: Math.round(price),
      description,
      image: image || '/src/assets/images/waffle_triple_chocolate_1795979660699.jpg',
      available,
      priceConfirmedByOwner,
      isVisualStudioRender: !image.startsWith('/uploads/'),
    };

    store.products.push(newProduct);
    saveStore(store);
    res.status(201).json({ product: newProduct });
  });

  // Protected: Update product
  app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const idx = store.products.findIndex((p) => p.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const existing = store.products[idx];
    const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 100) : existing.name;
    const category = req.body?.category !== undefined ? req.body.category : existing.category;
    const price = req.body?.price !== undefined ? Number(req.body.price) : existing.price;
    const description =
      req.body?.description !== undefined
        ? sanitizeText(req.body.description, 320)
        : existing.description;
    const image = req.body?.image !== undefined ? sanitizeText(req.body.image, 400) : existing.image;
    const available =
      req.body?.available !== undefined ? Boolean(req.body.available) : existing.available;
    const priceConfirmedByOwner =
      req.body?.priceConfirmedByOwner !== undefined
        ? Boolean(req.body.priceConfirmedByOwner)
        : existing.priceConfirmedByOwner;

    if (name.length < 2) {
      res.status(400).json({ error: 'Product name must be at least 2 characters.' });
      return;
    }
    if (!isValidCategory(category)) {
      res.status(400).json({ error: 'Invalid category.' });
      return;
    }
    if (!Number.isFinite(price) || price < 0 || price > 50000) {
      res.status(400).json({ error: 'Invalid price.' });
      return;
    }
    if (image && !isSafeMediaUrl(image)) {
      res.status(400).json({ error: 'Image URL must be a safe relative or http(s) URL.' });
      return;
    }

    const updated: Product = {
      ...existing,
      name,
      category,
      price: Math.round(price),
      description,
      image: image || existing.image,
      available,
      priceConfirmedByOwner,
      isVisualStudioRender: image.startsWith('/uploads/') ? false : existing.isVisualStudioRender,
    };

    store.products[idx] = updated;
    saveStore(store);
    res.json({ product: updated });
  });

  // Protected: Confirm all product prices at once
  app.post('/api/admin/products/confirm-all', requireAdmin, (_req, res) => {
    const store = loadStore();
    store.products = store.products.map((p) => ({ ...p, priceConfirmedByOwner: true }));
    saveStore(store);
    res.json({ products: store.products });
  });

  // Protected: Delete product
  app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const before = store.products.length;
    store.products = store.products.filter((p) => p.id !== req.params.id);
    if (store.products.length === before) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  // Protected: Create add-on
  app.post('/api/admin/addons', requireAdmin, (req, res) => {
    const store = loadStore();
    const name = sanitizeText(req.body?.name, 80);
    const rawPrice = req.body?.price;
    const price =
      rawPrice === null || rawPrice === '' || rawPrice === undefined ? null : Number(rawPrice);
    const available = Boolean(req.body?.available ?? true);
    const categories: ProductCategory[] = Array.isArray(req.body?.appliesToCategories)
      ? req.body.appliesToCategories.filter(isValidCategory)
      : [...VALID_CATEGORIES];
    const appliesToProductIds: string[] = Array.isArray(req.body?.appliesToProductIds)
      ? req.body.appliesToProductIds.filter((id: unknown) => typeof id === 'string')
      : [];

    if (name.length < 2) {
      res.status(400).json({ error: 'Add-on name must be at least 2 characters.' });
      return;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0 || price > 10000)) {
      res.status(400).json({ error: 'Add-on price must be empty or a valid non-negative INR number.' });
      return;
    }

    const addOn: AddOn = {
      id: `addon-${crypto.randomBytes(4).toString('hex')}`,
      name,
      price: price === null ? null : Math.round(price),
      available,
      appliesToCategories: categories.length > 0 ? categories : [...VALID_CATEGORIES],
      appliesToProductIds: appliesToProductIds.length > 0 ? appliesToProductIds : undefined,
    };

    store.addOns.push(addOn);
    saveStore(store);
    res.status(201).json({ addOn });
  });

  // Protected: Update add-on
  app.put('/api/admin/addons/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const idx = store.addOns.findIndex((a) => a.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Add-on not found.' });
      return;
    }
    const existing = store.addOns[idx];
    const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 80) : existing.name;
    let price: number | null = existing.price;
    if (req.body?.price !== undefined) {
      price = req.body.price === null || req.body.price === '' ? null : Number(req.body.price);
    }
    const available =
      req.body?.available !== undefined ? Boolean(req.body.available) : existing.available;
    const categories: ProductCategory[] = Array.isArray(req.body?.appliesToCategories)
      ? req.body.appliesToCategories.filter(isValidCategory)
      : existing.appliesToCategories;
    const appliesToProductIds: string[] | undefined =
      req.body?.appliesToProductIds !== undefined
        ? Array.isArray(req.body.appliesToProductIds)
          ? req.body.appliesToProductIds.filter((id: unknown) => typeof id === 'string')
          : []
        : existing.appliesToProductIds;

    if (name.length < 2) {
      res.status(400).json({ error: 'Add-on name must be at least 2 characters.' });
      return;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0 || price > 10000)) {
      res.status(400).json({ error: 'Invalid add-on price.' });
      return;
    }

    const updated: AddOn = {
      ...existing,
      name,
      price: price === null ? null : Math.round(price),
      available,
      appliesToCategories: categories.length > 0 ? categories : existing.appliesToCategories,
      appliesToProductIds:
        appliesToProductIds && appliesToProductIds.length > 0 ? appliesToProductIds : undefined,
    };

    store.addOns[idx] = updated;
    saveStore(store);
    res.json({ addOn: updated });
  });

  // Protected: Delete add-on
  app.delete('/api/admin/addons/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const before = store.addOns.length;
    store.addOns = store.addOns.filter((a) => a.id !== req.params.id);
    if (store.addOns.length === before) {
      res.status(404).json({ error: 'Add-on not found.' });
      return;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  // Protected: Update order status / manual UPI verification
  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const existing = store.orders[idx];
    const orderStatus = req.body?.orderStatus ?? existing.orderStatus;
    const paymentStatus = req.body?.paymentStatus ?? existing.paymentStatus;
    const paymentNote =
      req.body?.paymentNote !== undefined
        ? sanitizeText(req.body.paymentNote, 240)
        : existing.paymentNote;

    if (!VALID_ORDER_STATUSES.includes(orderStatus)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    if (!VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }

    const updated: Order = {
      ...existing,
      orderStatus,
      paymentStatus,
      paymentNote,
    };

    store.orders[idx] = updated;
    saveStore(store);
    res.json({ order: updated });
  });

  // Protected: Update shop settings
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const store = loadStore();
    const rawWa = sanitizeWhatsAppNumber(sanitizeText(req.body?.whatsappNumber, 20));
    const logoUrl = sanitizeText(req.body?.logoUrl, 400);
    if (logoUrl && !isSafeMediaUrl(logoUrl)) {
      res.status(400).json({ error: 'Logo URL must be a safe relative or http(s) URL.' });
      return;
    }

    const updated: ShopSettings = {
      shopName: sanitizeText(req.body?.shopName, 80) || store.settings.shopName,
      tagline: sanitizeText(req.body?.tagline, 140) || store.settings.tagline,
      logoUrl,
      whatsappNumber: rawWa,
      whatsappConfirmed: Boolean(rawWa.length >= 10),
      address: sanitizeText(req.body?.address, 240) || store.settings.address,
      contactPhone: sanitizeText(req.body?.contactPhone, 60) || store.settings.contactPhone,
      contactEmail: sanitizeText(req.body?.contactEmail, 120) || store.settings.contactEmail,
      openingHours: sanitizeText(req.body?.openingHours, 140) || store.settings.openingHours,
      upiNote: sanitizeText(req.body?.upiNote, 360) || store.settings.upiNote,
    };

    store.settings = updated;
    saveStore(store);
    res.json({ settings: updated });
  });

  // Protected: Safe image upload for products or shop logo
  app.post('/api/admin/upload', requireAdmin, (req, res) => {
    const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are allowed.' });
      return;
    }
    const mime = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Image must be under 4 MB.' });
      return;
    }

    const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
    const filename = `waffle-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }

    fs.writeFileSync(targetPath, buffer);
    res.status(201).json({ url: `/uploads/${filename}` });
  });

  // Vite middleware in dev; static dist in prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Flavor of Waffle server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
