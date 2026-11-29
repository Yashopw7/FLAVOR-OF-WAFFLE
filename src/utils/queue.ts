import type {
  Order,
  OrderStatus,
  QueueProjection,
  ShopSettings,
  WhatsAppTemplateKey,
} from '../types/shop';

export const ALL_ORDER_STATUSES: OrderStatus[] = [
  'Payment Pending',
  'Payment Verified',
  'Order Accepted',
  'Waiting in Queue',
  'Preparing',
  'Ready for Pickup',
  'Completed',
  'Cancelled',
];

/**
 * Statuses that actively occupy a slot in the live preparation queue.
 * Ready for Pickup, Completed, Cancelled, Payment Pending, and Payment Verified
 * are excluded from active waiting positions.
 */
export const ACTIVE_QUEUE_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'Order Accepted',
  'Waiting in Queue',
  'Preparing',
]);

export function isValidUpiId(upiId: string): boolean {
  const trimmed = upiId.trim();
  if (!trimmed || trimmed.length > 100) return false;
  return /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/.test(trimmed);
}

/**
 * Generates an NPCI-compliant UPI payment intent URI for dynamic QR codes and UPI app deep links.
 * Returns null if no valid shop UPI VPA is configured (never fabricates a VPA).
 */
export function buildUpiPaymentUri(params: {
  upiId: string;
  merchantName: string;
  amount: number;
  paymentRef: string;
  orderId: string;
}): string | null {
  const pa = params.upiId.trim();
  if (!isValidUpiId(pa)) return null;

  const safeAmount = Number.isFinite(params.amount) ? Math.max(0, params.amount) : 0;
  if (safeAmount <= 0) return null;

  const pn = (params.merchantName || 'Flavor of Waffle').trim().slice(0, 60);
  const tr = params.paymentRef.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 35);
  const tn = `Flavor of Waffle Order ${params.orderId}`.slice(0, 60);

  const query = new URLSearchParams({
    pa,
    pn,
    tr,
    tn,
    am: safeAmount.toFixed(2),
    cu: 'INR',
  });

  return `upi://pay?${query.toString()}`;
}

/**
 * Pure queue recalculation: sorts all active queue orders by ascending queueNumber
 * (falling back to createdAt) and assigns sequential 1-based queuePosition and ordersAhead.
 * Completed, Cancelled, Ready for Pickup, Payment Pending, and Payment Verified orders
 * receive queuePosition = null and ordersAhead = null.
 */
export function recalculateQueuePositions<
  T extends Pick<Order, 'id' | 'orderStatus' | 'queueNumber' | 'createdAt' | 'queuePosition' | 'ordersAhead'>
>(orders: T[]): { updatedOrders: T[]; activeCount: number } {
  const active = orders
    .filter((o) => ACTIVE_QUEUE_STATUSES.has(o.orderStatus) && typeof o.queueNumber === 'number')
    .sort((a, b) => {
      const qa = a.queueNumber ?? Number.MAX_SAFE_INTEGER;
      const qb = b.queueNumber ?? Number.MAX_SAFE_INTEGER;
      if (qa !== qb) return qa - qb;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const posById = new Map<string, { queuePosition: number; ordersAhead: number }>();
  active.forEach((order, index) => {
    posById.set(order.id, {
      queuePosition: index + 1,
      ordersAhead: index,
    });
  });

  const updatedOrders = orders.map((order) => {
    const slot = posById.get(order.id);
    if (slot) {
      return {
        ...order,
        queuePosition: slot.queuePosition,
        ordersAhead: slot.ordersAhead,
      };
    }
    return {
      ...order,
      queuePosition: null,
      ordersAhead: null,
    };
  });

  return {
    updatedOrders,
    activeCount: active.length,
  };
}

/**
 * Computes estimated wait time ONLY when reliably enabled by the shop owner
 * (showEstimatedWait === true and avgPrepMinutesPerOrder > 0).
 * Returns null otherwise so fake wait times are never displayed.
 */
export function calculateEstimatedWaitMinutes(
  queuePosition: number | null,
  settings: Pick<ShopSettings, 'showEstimatedWait' | 'avgPrepMinutesPerOrder'>
): number | null {
  if (!settings.showEstimatedWait) return null;
  if (!Number.isFinite(settings.avgPrepMinutesPerOrder) || settings.avgPrepMinutesPerOrder <= 0) {
    return null;
  }
  if (queuePosition === null || queuePosition <= 0) return null;
  return Math.round(queuePosition * settings.avgPrepMinutesPerOrder);
}

/**
 * Builds the non-PII live tracking projection for /queue/{trackingToken} and customer tracking UI.
 */
export function buildQueueProjection(
  order: Order,
  activeQueueCount: number,
  settings: Pick<ShopSettings, 'showEstimatedWait' | 'avgPrepMinutesPerOrder'>,
  includeItems = false
): QueueProjection {
  const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const itemSummary = order.items
    .map((item) => `${item.quantity}x ${item.productName}`)
    .join(', ')
    .slice(0, 380);

  return {
    orderId: order.id,
    queueNumber: order.queueNumber,
    queuePosition: order.queuePosition,
    ordersAhead: order.ordersAhead,
    activeQueueCount,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    estimatedWaitMinutes: calculateEstimatedWaitMinutes(order.queuePosition, settings),
    grandTotal: order.grandTotal,
    itemCount: Math.max(1, itemCount),
    itemSummary,
    paymentRef: order.paymentRef,
    utrReference: order.utrReference,
    ...(includeItems
      ? {
          items: order.items,
          hasUnpricedAddOns: order.hasUnpricedAddOns,
        }
      : {}),
    updatedAt: order.updatedAt || order.createdAt,
  };
}

export const TRACKING_STEPS = [
  { key: 'accepted', label: 'Order Accepted' },
  { key: 'queue', label: 'In Queue' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'completed', label: 'Completed' },
] as const;

/**
 * Maps the 8 backend order statuses to the 5-step customer progress bar index (-1 before acceptance, 0..4 during flow).
 */
export function getTrackingStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'Order Accepted':
      return 0;
    case 'Waiting in Queue':
      return 1;
    case 'Preparing':
      return 2;
    case 'Ready for Pickup':
      return 3;
    case 'Completed':
      return 4;
    default:
      return -1;
  }
}

export function normalizeIndianMobileE164(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  return digits;
}

/**
 * Formats the 4 official FLAVOR OF WAFFLE WhatsApp notification templates.
 */
export function buildWhatsAppNotificationText(params: {
  template: WhatsAppTemplateKey;
  orderId: string;
  queuePosition?: number | null;
  ordersAhead?: number | null;
  trackingUrl?: string;
}): string {
  const { template, orderId, queuePosition, ordersAhead, trackingUrl } = params;
  const posText = queuePosition !== null && queuePosition !== undefined ? `#${queuePosition}` : 'Pending';
  const aheadText = ordersAhead !== null && ordersAhead !== undefined ? String(ordersAhead) : '0';
  const linkLine = trackingUrl ? `\nTrack live status:\n${trackingUrl}` : '';

  switch (template) {
    case 'ORDER_ACCEPTED':
      return [
        'FLAVOR OF WAFFLE',
        'Your order has been accepted.',
        `Order Number: #${orderId}`,
        `Queue Position: ${posText}`,
        `Orders Ahead: ${aheadText}`,
        ...(linkLine ? [linkLine.trim()] : []),
      ].join('\n');

    case 'QUEUE_UPDATE':
      return [
        'FLAVOR OF WAFFLE',
        `Your Queue Position is now ${posText}.`,
        `Orders Ahead: ${aheadText}.`,
        ...(linkLine ? [linkLine.trim()] : []),
      ].join('\n');

    case 'ORDER_PREPARING':
      return [
        'FLAVOR OF WAFFLE',
        'Your waffle is now being freshly prepared.',
        `Order Number: #${orderId}`,
        ...(linkLine ? [linkLine.trim()] : []),
      ].join('\n');

    case 'ORDER_READY':
      return [
        'FLAVOR OF WAFFLE',
        `Your order #${orderId} is ready for pickup.`,
        'Please collect it from the counter.',
      ].join('\n');
  }
}
