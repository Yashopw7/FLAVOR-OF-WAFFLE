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
  getServerIntegrationStatus,
  isPaymentWebhookConfigured,
  isWhatsAppCloudApiConfigured,
  loadStore,
  revokeAdminSession,
  saveStore,
  verifyAdminPassword,
  verifyAdminSession,
} from './server/store';
import type {
  AddOn,
  CustomerRecord,
  NotificationLogEntry,
  Order,
  OrderItemSnapshot,
  OrderStatus,
  PaymentRecord,
  PaymentStatus,
  Product,
  ProductCategory,
  ShopSettings,
  UpiProvider,
  WhatsAppTemplateKey,
} from './src/types/shop';
import {
  buildWhatsAppUrl,
  calculateItemTotal,
  isSafeMediaUrl,
  sanitizeWhatsAppNumber,
} from './src/utils/pricing';
import {
  ALL_ORDER_STATUSES,
  buildQueueProjection,
  buildUpiPaymentUri,
  buildWhatsAppNotificationText,
  isValidUpiId,
  normalizeIndianMobileE164,
  recalculateQueuePositions,
} from './src/utils/queue';

const PORT = Number(process.env.PORT || 3000);
const VALID_CATEGORIES: ProductCategory[] = ['Popsicle', 'Waffle', 'Stick Waffle'];
const VALID_PAYMENT_STATUSES: PaymentStatus[] = ['Payment Pending', 'Payment Verified'];
const VALID_UPI_PROVIDERS: UpiProvider[] = ['manual', 'razorpay', 'cashfree', 'phonepe'];
const VALID_TEMPLATES: WhatsAppTemplateKey[] = [
  'ORDER_ACCEPTED',
  'QUEUE_UPDATE',
  'ORDER_PREPARING',
  'ORDER_READY',
];

const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

// Live SSE subscribers keyed by orderId -> Set<{ res, token }>
const orderStreams = new Map<string, Set<{ res: Response; token: string }>>();

function safeTokenCompare(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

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

function buildPublicTrackingUrl(req: Request, order: Order): string {
  const configuredBase = process.env.APP_URL?.trim().replace(/\/$/, '');
  const host = req.get('host');
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0] || req.protocol || 'http';
  const base = configuredBase || (host ? `${proto}://${host}` : `http://localhost:${PORT}`);
  return `${base}/track/${encodeURIComponent(order.id)}?token=${encodeURIComponent(order.trackingToken)}`;
}

function broadcastAllActiveStreams(): void {
  const store = loadStore();
  const { activeCount } = recalculateQueuePositions(store.orders);
  const ordersById = new Map(store.orders.map((o) => [o.id, o]));

  for (const [orderId, clients] of orderStreams.entries()) {
    const order = ordersById.get(orderId);
    if (!order) continue;
    const projection = buildQueueProjection(order, activeCount, store.settings, true);
    const payload = `data: ${JSON.stringify(projection)}\n\n`;
    for (const client of clients) {
      try {
        client.res.write(payload);
      } catch {
        clients.delete(client);
      }
    }
    if (clients.size === 0) {
      orderStreams.delete(orderId);
    }
  }
}

async function dispatchWhatsAppNotification(params: {
  order: Order;
  template: WhatsAppTemplateKey;
  trackingUrl: string;
}): Promise<{ log: NotificationLogEntry; fallbackUrl: string }> {
  const { order, template, trackingUrl } = params;
  const mobileE164 = normalizeIndianMobileE164(order.customerMobile);
  const text = buildWhatsAppNotificationText({
    template,
    orderId: order.id,
    queuePosition: order.queuePosition,
    ordersAhead: order.ordersAhead,
    trackingUrl,
  });
  const fallbackUrl = buildWhatsAppUrl(mobileE164, text);
  const now = new Date().toISOString();

  if (!isWhatsAppCloudApiConfigured()) {
    const log: NotificationLogEntry = {
      id: `notif-${crypto.randomBytes(4).toString('hex')}`,
      template,
      recipientMobile: mobileE164,
      messagePreview: text,
      channel: 'manual_fallback',
      status: 'unconfigured',
      errorDetail:
        'WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID are not configured on the server. Use manual WhatsApp link to send.',
      createdAt: now,
    };
    return { log, fallbackUrl };
  }

  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN!.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID!.trim();

  try {
    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: mobileE164,
          type: 'text',
          text: { preview_url: true, body: text },
        }),
      }
    );

    const body = (await response.json().catch(() => ({}))) as {
      messages?: { id?: string }[];
      error?: { message?: string };
    };

    if (!response.ok) {
      const log: NotificationLogEntry = {
        id: `notif-${crypto.randomBytes(4).toString('hex')}`,
        template,
        recipientMobile: mobileE164,
        messagePreview: text,
        channel: 'cloud_api',
        status: 'failed',
        errorDetail: body?.error?.message || `WhatsApp API returned HTTP ${response.status}`,
        createdAt: now,
      };
      return { log, fallbackUrl };
    }

    const log: NotificationLogEntry = {
      id: `notif-${crypto.randomBytes(4).toString('hex')}`,
      template,
      recipientMobile: mobileE164,
      messagePreview: text,
      channel: 'cloud_api',
      status: 'sent',
      providerMessageId: body?.messages?.[0]?.id,
      createdAt: now,
    };
    return { log, fallbackUrl };
  } catch (err) {
    const log: NotificationLogEntry = {
      id: `notif-${crypto.randomBytes(4).toString('hex')}`,
      template,
      recipientMobile: mobileE164,
      messagePreview: text,
      channel: 'cloud_api',
      status: 'failed',
      errorDetail: err instanceof Error ? err.message : 'Network error reaching WhatsApp Cloud API',
      createdAt: now,
    };
    return { log, fallbackUrl };
  }
}

async function startServer() {
  const app = express();
  app.use(
    express.json({
      limit: '6mb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Ensure uploads dir exists and serve uploaded images safely
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(UPLOADS_DIR));

  // Public bootstrap: products, add-ons, settings, and read-only integration readiness booleans
  app.get('/api/public/bootstrap', (_req, res) => {
    const store = loadStore();
    res.json({
      products: store.products,
      addOns: store.addOns,
      settings: store.settings,
      integrationStatus: getServerIntegrationStatus(store.settings),
    });
  });

  // Public order creation: idempotent via idempotencyKey, server-authoritative pricing, forces Payment Pending
  app.post('/api/orders', (req, res) => {
    const store = loadStore();
    const idempotencyKey = sanitizeText(req.body?.idempotencyKey, 100);

    // Idempotency guard: prevent duplicate orders & duplicate payments on retry/double-click
    if (idempotencyKey) {
      const existingOrder = store.orders.find((o) => o.idempotencyKey === idempotencyKey);
      if (existingOrder) {
        const existingPayment = store.paymentRecords.find((p) => p.orderId === existingOrder.id);
        const upiUri = buildUpiPaymentUri({
          upiId: store.settings.upiId,
          merchantName: store.settings.upiMerchantName || store.settings.shopName,
          amount: existingOrder.grandTotal,
          paymentRef: existingOrder.paymentRef,
          orderId: existingOrder.id,
        });
        res.status(200).json({
          order: existingOrder,
          paymentRecord: existingPayment ?? null,
          trackingUrl: buildPublicTrackingUrl(req, existingOrder),
          upiUri,
          deduplicated: true,
        });
        return;
      }
    }

    const customerName = sanitizeText(req.body?.customerName, 120);
    const customerMobile = sanitizeText(req.body?.customerMobile, 25);
    const specialInstructions = sanitizeText(req.body?.specialInstructions, 500);
    const whatsappConsent = Boolean(req.body?.whatsappConsent ?? true);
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

    const now = new Date().toISOString();
    const orderId = `FOW-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const paymentRef = `PAY-${Date.now().toString().slice(-6)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const trackingToken = crypto.randomBytes(16).toString('hex');

    const order: Order = {
      id: orderId,
      trackingToken,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: now,
      updatedAt: now,
      customerName,
      customerMobile,
      specialInstructions,
      items: itemSnapshots,
      subtotal,
      grandTotal: subtotal,
      hasUnpricedAddOns,
      paymentStatus: 'Payment Pending',
      orderStatus: 'Payment Pending',
      paymentRef,
      queueNumber: null,
      queuePosition: null,
      ordersAhead: null,
      whatsappConsent,
      notificationLogs: [],
    };

    const paymentRecord: PaymentRecord = {
      id: `pmt-${crypto.randomBytes(5).toString('hex')}`,
      orderId: order.id,
      paymentRef,
      amount: order.grandTotal,
      provider: store.settings.upiProvider,
      status: 'Payment Pending',
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    // Upsert customer record keyed by normalized mobile
    const normalizedMobile = normalizeIndianMobileE164(customerMobile);
    const customerId = `cust-${crypto.createHash('sha256').update(normalizedMobile).digest('hex').slice(0, 12)}`;
    const existingCustomerIdx = store.customers.findIndex((c) => c.id === customerId);
    if (existingCustomerIdx !== -1) {
      store.customers[existingCustomerIdx] = {
        ...store.customers[existingCustomerIdx],
        name: customerName,
        orderCount: store.customers[existingCustomerIdx].orderCount + 1,
        whatsappConsent,
        lastOrderAt: now,
      };
    } else {
      const customerRecord: CustomerRecord = {
        id: customerId,
        name: customerName,
        mobile: customerMobile,
        orderCount: 1,
        whatsappConsent,
        lastOrderAt: now,
      };
      store.customers.unshift(customerRecord);
    }

    store.orders.unshift(order);
    store.paymentRecords.unshift(paymentRecord);
    saveStore(store);

    const upiUri = buildUpiPaymentUri({
      upiId: store.settings.upiId,
      merchantName: store.settings.upiMerchantName || store.settings.shopName,
      amount: order.grandTotal,
      paymentRef: order.paymentRef,
      orderId: order.id,
    });

    res.status(201).json({
      order,
      paymentRecord,
      trackingUrl: buildPublicTrackingUrl(req, order),
      upiUri,
    });
  });

  // Customer submits optional UPI UTR reference note for manual admin review (NEVER auto-confirms payment)
  app.post('/api/orders/:orderId/utr', (req, res) => {
    const store = loadStore();
    const order = store.orders.find((o) => o.id === req.params.orderId);
    const token = sanitizeText(req.body?.token, 128);
    if (!order || !safeTokenCompare(order.trackingToken, token)) {
      res.status(404).json({ error: 'Order not found or tracking token invalid.' });
      return;
    }

    const utrReference = sanitizeText(req.body?.utrReference, 64);
    if (utrReference.length < 6) {
      res.status(400).json({ error: 'Please enter a valid UPI UTR / transaction reference (at least 6 characters).' });
      return;
    }

    const now = new Date().toISOString();
    order.utrReference = utrReference;
    order.updatedAt = now;

    const payment = store.paymentRecords.find((p) => p.orderId === order.id);
    if (payment) {
      payment.utrReference = utrReference;
      payment.updatedAt = now;
    }

    // CRITICAL: Never change paymentStatus to Payment Verified here!
    saveStore(store);
    broadcastAllActiveStreams();

    res.json({
      ok: true,
      utrReference,
      paymentStatus: order.paymentStatus,
      message: 'UTR reference saved for shop owner verification. Payment remains pending until confirmed.',
    });
  });

  // Public non-PII live order tracking snapshot (authorized by order-specific trackingToken)
  app.get('/api/orders/:orderId/track', (req, res) => {
    const store = loadStore();
    const order = store.orders.find((o) => o.id === req.params.orderId);
    const token = sanitizeText(req.query?.token, 128);
    if (!order || !safeTokenCompare(order.trackingToken, token)) {
      res.status(404).json({ error: 'Tracking link is invalid or expired.' });
      return;
    }

    const { activeCount } = recalculateQueuePositions(store.orders);
    const projection = buildQueueProjection(order, activeCount, store.settings, true);
    const upiUri = buildUpiPaymentUri({
      upiId: store.settings.upiId,
      merchantName: store.settings.upiMerchantName || store.settings.shopName,
      amount: order.grandTotal,
      paymentRef: order.paymentRef,
      orderId: order.id,
    });

    res.json({
      projection,
      upiUri,
      shopName: store.settings.shopName,
      address: store.settings.address,
      upiId: store.settings.upiId,
      upiProvider: store.settings.upiProvider,
      upiNote: store.settings.upiNote,
      whatsappNumber: store.settings.whatsappNumber,
      paymentWebhookConfigured: isPaymentWebhookConfigured(),
    });
  });

  // Live SSE stream for customer order tracking (updates immediately without page refresh)
  app.get('/api/orders/:orderId/stream', (req, res) => {
    const store = loadStore();
    const order = store.orders.find((o) => o.id === req.params.orderId);
    const token = sanitizeText(req.query?.token, 128);
    if (!order || !safeTokenCompare(order.trackingToken, token)) {
      res.status(404).json({ error: 'Invalid tracking stream credentials.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const { activeCount } = recalculateQueuePositions(store.orders);
    const initialProjection = buildQueueProjection(order, activeCount, store.settings, true);
    res.write(`data: ${JSON.stringify(initialProjection)}\n\n`);

    const client = { res, token };
    let bucket = orderStreams.get(order.id);
    if (!bucket) {
      bucket = new Set();
      orderStreams.set(order.id, bucket);
    }
    bucket.add(client);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      bucket?.delete(client);
      if (bucket && bucket.size === 0) {
        orderStreams.delete(order.id);
      }
    });
  });

  // Server-side Payment Provider Webhook (HMAC-SHA256 verified against PAYMENT_WEBHOOK_SECRET)
  app.post('/api/payments/webhook', (req, res) => {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET?.trim();
    if (!secret) {
      res.status(503).json({
        error:
          'Payment webhook verification is not configured. Set PAYMENT_WEBHOOK_SECRET in server environment secrets, or verify payments manually in the Admin Dashboard.',
      });
      return;
    }

    const signatureHeader =
      (req.headers['x-webhook-signature'] as string | undefined) ||
      (req.headers['x-razorpay-signature'] as string | undefined) ||
      '';
    const rawBody = (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
    const expectedSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

    if (!safeTokenCompare(signatureHeader.trim(), expectedSig)) {
      res.status(401).json({ error: 'Invalid payment webhook signature.' });
      return;
    }

    const store = loadStore();
    const paymentRef = sanitizeText(req.body?.paymentRef || req.body?.reference_id, 80);
    const orderId = sanitizeText(req.body?.orderId, 80);
    const amount = Number(req.body?.amount);
    const status = sanitizeText(req.body?.status, 40).toLowerCase();
    const providerUtr = sanitizeText(req.body?.utr || req.body?.transactionId, 80);

    const order = store.orders.find(
      (o) => (paymentRef && o.paymentRef === paymentRef) || (orderId && o.id === orderId)
    );
    if (!order) {
      res.status(404).json({ error: 'Matching order not found.' });
      return;
    }

    if (Number.isFinite(amount) && Math.round(amount) !== Math.round(order.grandTotal)) {
      res.status(400).json({ error: 'Webhook payment amount does not match order total.' });
      return;
    }

    if (!['captured', 'paid', 'success', 'verified', 'completed'].includes(status)) {
      res.status(200).json({ ok: true, ignored: true, reason: `Non-terminal status "${status}"` });
      return;
    }

    // Idempotent verification
    if (order.paymentStatus === 'Payment Verified') {
      res.status(200).json({ ok: true, alreadyVerified: true, orderId: order.id });
      return;
    }

    const now = new Date().toISOString();
    order.paymentStatus = 'Payment Verified';
    if (order.orderStatus === 'Payment Pending') {
      order.orderStatus = 'Payment Verified';
    }
    if (providerUtr) {
      order.utrReference = providerUtr;
    }
    order.paymentNote = 'Verified via payment provider webhook';
    order.updatedAt = now;

    const payment = store.paymentRecords.find((p) => p.orderId === order.id);
    if (payment) {
      payment.status = 'Payment Verified';
      payment.verifiedBy = 'payment_webhook';
      payment.verifiedAt = now;
      if (providerUtr) payment.utrReference = providerUtr;
      payment.updatedAt = now;
    }

    saveStore(store);
    broadcastAllActiveStreams();
    res.status(200).json({ ok: true, orderId: order.id, paymentStatus: order.paymentStatus });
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
    const { activeCount } = recalculateQueuePositions(store.orders);
    res.json({
      products: store.products,
      addOns: store.addOns,
      orders: store.orders,
      paymentRecords: store.paymentRecords,
      customers: store.customers,
      activeQueueCount: activeCount,
      settings: store.settings,
      authStatus: getAdminAuthStatus(),
      integrationStatus: getServerIntegrationStatus(store.settings),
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

  // Protected: Structured Live Queue & Order Action Endpoint
  app.post('/api/admin/orders/:id/action', requireAdmin, async (req, res) => {
    const store = loadStore();
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const action = sanitizeText(req.body?.action, 40);
    const note = sanitizeText(req.body?.note, 240);
    const order = store.orders[idx];
    const now = new Date().toISOString();
    const payment = store.paymentRecords.find((p) => p.orderId === order.id);
    let autoTemplate: WhatsAppTemplateKey | null = null;

    switch (action) {
      case 'verify_payment':
        order.paymentStatus = 'Payment Verified';
        if (order.orderStatus === 'Payment Pending') {
          order.orderStatus = 'Payment Verified';
        }
        if (note) order.paymentNote = note;
        if (payment) {
          payment.status = 'Payment Verified';
          payment.verifiedBy = 'admin_manual';
          payment.verifiedAt = now;
          payment.updatedAt = now;
        }
        break;

      case 'revert_payment':
        order.paymentStatus = 'Payment Pending';
        if (order.orderStatus === 'Payment Verified') {
          order.orderStatus = 'Payment Pending';
        }
        if (payment) {
          payment.status = 'Payment Pending';
          payment.verifiedBy = undefined;
          payment.verifiedAt = null;
          payment.updatedAt = now;
        }
        break;

      case 'accept_order':
        if (order.queueNumber === null) {
          order.queueNumber = store.nextQueueNumber;
          store.nextQueueNumber += 1;
        }
        order.orderStatus = store.settings.autoQueueOnAccept ? 'Waiting in Queue' : 'Order Accepted';
        autoTemplate = 'ORDER_ACCEPTED';
        break;

      case 'add_to_queue':
        if (order.queueNumber === null) {
          order.queueNumber = store.nextQueueNumber;
          store.nextQueueNumber += 1;
        }
        order.orderStatus = 'Waiting in Queue';
        autoTemplate = 'QUEUE_UPDATE';
        break;

      case 'start_preparing':
        if (order.queueNumber === null) {
          order.queueNumber = store.nextQueueNumber;
          store.nextQueueNumber += 1;
        }
        order.orderStatus = 'Preparing';
        autoTemplate = 'ORDER_PREPARING';
        break;

      case 'mark_ready':
        order.orderStatus = 'Ready for Pickup';
        autoTemplate = 'ORDER_READY';
        break;

      case 'mark_completed':
        order.orderStatus = 'Completed';
        break;

      case 'cancel_order':
        order.orderStatus = 'Cancelled';
        break;

      default:
        res.status(400).json({ error: `Unsupported order action "${action}".` });
        return;
    }

    order.updatedAt = now;
    saveStore(store);

    // Re-read recalculated order after saveStore
    const refreshedOrder = store.orders.find((o) => o.id === order.id)!;
    let notificationResult: { log: NotificationLogEntry; fallbackUrl: string } | null = null;

    if (autoTemplate && store.settings.autoSendWhatsapp && refreshedOrder.whatsappConsent) {
      notificationResult = await dispatchWhatsAppNotification({
        order: refreshedOrder,
        template: autoTemplate,
        trackingUrl: buildPublicTrackingUrl(req, refreshedOrder),
      });
      refreshedOrder.notificationLogs.unshift(notificationResult.log);
      saveStore(store);
    }

    broadcastAllActiveStreams();

    res.json({
      order: refreshedOrder,
      orders: store.orders,
      paymentRecords: store.paymentRecords,
      notificationResult,
    });
  });

  // Protected: Direct PATCH order status / payment status (kept compatible + recalculates queue)
  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const store = loadStore();
    const idx = store.orders.findIndex((o) => o.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const existing = store.orders[idx];
    const orderStatus = (req.body?.orderStatus ?? existing.orderStatus) as OrderStatus;
    const paymentStatus = (req.body?.paymentStatus ?? existing.paymentStatus) as PaymentStatus;
    const paymentNote =
      req.body?.paymentNote !== undefined
        ? sanitizeText(req.body.paymentNote, 240)
        : existing.paymentNote;

    if (!ALL_ORDER_STATUSES.includes(orderStatus)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }
    if (!VALID_PAYMENT_STATUSES.includes(paymentStatus)) {
      res.status(400).json({ error: 'Invalid payment status.' });
      return;
    }

    let queueNumber = existing.queueNumber;
    if (
      queueNumber === null &&
      (orderStatus === 'Order Accepted' ||
        orderStatus === 'Waiting in Queue' ||
        orderStatus === 'Preparing')
    ) {
      queueNumber = store.nextQueueNumber;
      store.nextQueueNumber += 1;
    }

    const now = new Date().toISOString();
    const updated: Order = {
      ...existing,
      orderStatus,
      paymentStatus,
      paymentNote,
      queueNumber,
      updatedAt: now,
    };

    const payment = store.paymentRecords.find((p) => p.orderId === existing.id);
    if (payment) {
      payment.status = paymentStatus;
      payment.verifiedBy = paymentStatus === 'Payment Verified' ? 'admin_manual' : undefined;
      payment.verifiedAt = paymentStatus === 'Payment Verified' ? now : null;
      payment.updatedAt = now;
    }

    store.orders[idx] = updated;
    saveStore(store);
    broadcastAllActiveStreams();

    const refreshed = store.orders.find((o) => o.id === updated.id)!;
    res.json({ order: refreshed, orders: store.orders });
  });

  // Protected: Trigger WhatsApp notification (Cloud API when configured, honest fallback link otherwise)
  app.post('/api/admin/notifications/whatsapp', requireAdmin, async (req, res) => {
    const store = loadStore();
    const orderId = sanitizeText(req.body?.orderId, 80);
    const template = sanitizeText(req.body?.template, 40) as WhatsAppTemplateKey;

    if (!VALID_TEMPLATES.includes(template)) {
      res.status(400).json({ error: 'Invalid WhatsApp notification template.' });
      return;
    }

    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const result = await dispatchWhatsAppNotification({
      order,
      template,
      trackingUrl: buildPublicTrackingUrl(req, order),
    });

    order.notificationLogs.unshift(result.log);
    order.updatedAt = new Date().toISOString();
    saveStore(store);

    res.json({
      log: result.log,
      fallbackUrl: result.fallbackUrl,
      whatsappApiConfigured: isWhatsAppCloudApiConfigured(),
      order,
    });
  });

  // Protected: Update shop settings (including UPI, queue & notification configuration)
  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const store = loadStore();
    const rawWa = sanitizeWhatsAppNumber(sanitizeText(req.body?.whatsappNumber, 20));
    const logoUrl = sanitizeText(req.body?.logoUrl, 400);
    if (logoUrl && !isSafeMediaUrl(logoUrl)) {
      res.status(400).json({ error: 'Logo URL must be a safe relative or http(s) URL.' });
      return;
    }

    const upiId = sanitizeText(req.body?.upiId, 100);
    if (upiId && !isValidUpiId(upiId)) {
      res.status(400).json({ error: 'Enter a valid UPI ID (e.g. yourshop@okaxis) or leave blank.' });
      return;
    }

    const rawProvider = sanitizeText(req.body?.upiProvider, 20) as UpiProvider;
    const upiProvider: UpiProvider = VALID_UPI_PROVIDERS.includes(rawProvider)
      ? rawProvider
      : store.settings.upiProvider;

    const avgPrepRaw = Number(req.body?.avgPrepMinutesPerOrder ?? store.settings.avgPrepMinutesPerOrder);
    const avgPrepMinutesPerOrder = Number.isFinite(avgPrepRaw)
      ? Math.max(0, Math.min(120, Math.round(avgPrepRaw)))
      : 0;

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
      upiId,
      upiMerchantName:
        sanitizeText(req.body?.upiMerchantName, 100) ||
        store.settings.upiMerchantName ||
        store.settings.shopName,
      upiProvider,
      avgPrepMinutesPerOrder,
      showEstimatedWait: Boolean(req.body?.showEstimatedWait),
      autoQueueOnAccept: Boolean(req.body?.autoQueueOnAccept ?? true),
      autoSendWhatsapp: Boolean(req.body?.autoSendWhatsapp),
    };

    store.settings = updated;
    saveStore(store);
    broadcastAllActiveStreams();
    res.json({
      settings: updated,
      integrationStatus: getServerIntegrationStatus(updated),
    });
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
