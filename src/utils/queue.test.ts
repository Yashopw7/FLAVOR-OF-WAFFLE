import assert from 'node:assert/strict';
import test from 'node:test';
import type { Order } from '../types/shop';
import {
  buildUpiPaymentUri,
  buildWhatsAppNotificationText,
  calculateEstimatedWaitMinutes,
  getTrackingStepIndex,
  isValidUpiId,
  normalizeIndianMobileE164,
  recalculateQueuePositions,
} from './queue';

function makeOrder(partial: Partial<Order> & { id: string }): Order {
  return {
    id: partial.id,
    trackingToken: 'a'.repeat(32),
    createdAt: partial.createdAt ?? '2026-01-01T10:00:00.000Z',
    updatedAt: partial.updatedAt ?? '2026-01-01T10:00:00.000Z',
    customerName: 'Aarav Shah',
    customerMobile: '9876543210',
    specialInstructions: '',
    items: [],
    subtotal: 180,
    grandTotal: 180,
    hasUnpricedAddOns: false,
    paymentStatus: partial.paymentStatus ?? 'Payment Verified',
    orderStatus: partial.orderStatus ?? 'Waiting in Queue',
    paymentRef: 'PAY-TEST-001',
    queueNumber: partial.queueNumber ?? null,
    queuePosition: partial.queuePosition ?? null,
    ordersAhead: partial.ordersAhead ?? null,
    whatsappConsent: true,
    notificationLogs: [],
  };
}

test('isValidUpiId validates real UPI VPA syntax and rejects placeholders/empty values', () => {
  assert.equal(isValidUpiId('flavorofwaffle@okaxis'), true);
  assert.equal(isValidUpiId('shop.thane-01@ybl'), true);
  assert.equal(isValidUpiId(''), false);
  assert.equal(isValidUpiId('not-a-vpa'), false);
  assert.equal(isValidUpiId('bad id@upi'), false);
});

test('buildUpiPaymentUri returns exact NPCI intent URI or null if VPA unconfigured', () => {
  assert.equal(
    buildUpiPaymentUri({
      upiId: '',
      merchantName: 'Flavor of Waffle',
      amount: 340,
      paymentRef: 'PAY-1001',
      orderId: 'FOW-1001',
    }),
    null
  );

  const uri = buildUpiPaymentUri({
    upiId: 'flavorofwaffle@icici',
    merchantName: 'Flavor of Waffle',
    amount: 340,
    paymentRef: 'PAY-1001',
    orderId: 'FOW-1001',
  });
  assert.ok(uri);
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=flavorofwaffle%40icici'));
  assert.ok(uri.includes('am=340.00'));
  assert.ok(uri.includes('cu=INR'));
  assert.ok(uri.includes('tr=PAY-1001'));
});

test('recalculateQueuePositions orders active queue by queueNumber ASC and excludes completed/cancelled/pending', () => {
  const orders: Order[] = [
    makeOrder({ id: 'ord-4', orderStatus: 'Waiting in Queue', queueNumber: 4 }),
    makeOrder({ id: 'ord-1', orderStatus: 'Completed', queueNumber: 1 }),
    makeOrder({ id: 'ord-2', orderStatus: 'Preparing', queueNumber: 2 }),
    makeOrder({ id: 'ord-3', orderStatus: 'Cancelled', queueNumber: 3 }),
    makeOrder({ id: 'ord-5', orderStatus: 'Order Accepted', queueNumber: 5 }),
    makeOrder({ id: 'ord-6', orderStatus: 'Payment Pending', queueNumber: null, paymentStatus: 'Payment Pending' }),
    makeOrder({ id: 'ord-7', orderStatus: 'Ready for Pickup', queueNumber: 0 }),
  ];

  const { updatedOrders, activeCount } = recalculateQueuePositions(orders);
  assert.equal(activeCount, 3);

  const byId = new Map(updatedOrders.map((o) => [o.id, o]));
  assert.equal(byId.get('ord-2')?.queuePosition, 1);
  assert.equal(byId.get('ord-2')?.ordersAhead, 0);

  assert.equal(byId.get('ord-4')?.queuePosition, 2);
  assert.equal(byId.get('ord-4')?.ordersAhead, 1);

  assert.equal(byId.get('ord-5')?.queuePosition, 3);
  assert.equal(byId.get('ord-5')?.ordersAhead, 2);

  // Completed, Cancelled, Payment Pending, Ready for Pickup have null queuePosition
  assert.equal(byId.get('ord-1')?.queuePosition, null);
  assert.equal(byId.get('ord-3')?.queuePosition, null);
  assert.equal(byId.get('ord-6')?.queuePosition, null);
  assert.equal(byId.get('ord-7')?.queuePosition, null);

  // Completing ord-2 automatically shifts ord-4 to #1 (0 ahead) and ord-5 to #2 (1 ahead)
  const afterComplete = updatedOrders.map((o) =>
    o.id === 'ord-2' ? { ...o, orderStatus: 'Completed' as const } : o
  );
  const shifted = recalculateQueuePositions(afterComplete);
  assert.equal(shifted.activeCount, 2);
  const byId2 = new Map(shifted.updatedOrders.map((o) => [o.id, o]));
  assert.equal(byId2.get('ord-4')?.queuePosition, 1);
  assert.equal(byId2.get('ord-4')?.ordersAhead, 0);
  assert.equal(byId2.get('ord-5')?.queuePosition, 2);
  assert.equal(byId2.get('ord-5')?.ordersAhead, 1);
});

test('calculateEstimatedWaitMinutes only returns estimate when reliably enabled by admin', () => {
  assert.equal(
    calculateEstimatedWaitMinutes(3, { showEstimatedWait: false, avgPrepMinutesPerOrder: 6 }),
    null
  );
  assert.equal(
    calculateEstimatedWaitMinutes(3, { showEstimatedWait: true, avgPrepMinutesPerOrder: 0 }),
    null
  );
  assert.equal(
    calculateEstimatedWaitMinutes(null, { showEstimatedWait: true, avgPrepMinutesPerOrder: 6 }),
    null
  );
  assert.equal(
    calculateEstimatedWaitMinutes(3, { showEstimatedWait: true, avgPrepMinutesPerOrder: 6 }),
    18
  );
});

test('getTrackingStepIndex maps all 8 order statuses accurately', () => {
  assert.equal(getTrackingStepIndex('Payment Pending'), -1);
  assert.equal(getTrackingStepIndex('Payment Verified'), -1);
  assert.equal(getTrackingStepIndex('Order Accepted'), 0);
  assert.equal(getTrackingStepIndex('Waiting in Queue'), 1);
  assert.equal(getTrackingStepIndex('Preparing'), 2);
  assert.equal(getTrackingStepIndex('Ready for Pickup'), 3);
  assert.equal(getTrackingStepIndex('Completed'), 4);
  assert.equal(getTrackingStepIndex('Cancelled'), -1);
});

test('buildWhatsAppNotificationText formats all 4 required templates accurately', () => {
  const accepted = buildWhatsAppNotificationText({
    template: 'ORDER_ACCEPTED',
    orderId: 'FOW-1042',
    queuePosition: 3,
    ordersAhead: 2,
    trackingUrl: 'https://flavorofwaffle.in/track/FOW-1042?token=abc',
  });
  assert.ok(accepted.includes('FLAVOR OF WAFFLE'));
  assert.ok(accepted.includes('Your order has been accepted.'));
  assert.ok(accepted.includes('Order Number: #FOW-1042'));
  assert.ok(accepted.includes('Queue Position: #3'));
  assert.ok(accepted.includes('Orders Ahead: 2'));
  assert.ok(accepted.includes('Track live status:'));

  const queueUpdate = buildWhatsAppNotificationText({
    template: 'QUEUE_UPDATE',
    orderId: 'FOW-1042',
    queuePosition: 1,
    ordersAhead: 0,
  });
  assert.ok(queueUpdate.includes('Your Queue Position is now #1.'));
  assert.ok(queueUpdate.includes('Orders Ahead: 0.'));

  const preparing = buildWhatsAppNotificationText({
    template: 'ORDER_PREPARING',
    orderId: 'FOW-1042',
  });
  assert.ok(preparing.includes('Your waffle is now being freshly prepared.'));
  assert.ok(preparing.includes('Order Number: #FOW-1042'));

  const ready = buildWhatsAppNotificationText({
    template: 'ORDER_READY',
    orderId: 'FOW-1042',
  });
  assert.ok(ready.includes('Your order #FOW-1042 is ready for pickup.'));
  assert.ok(ready.includes('Please collect it from the counter.'));
});

test('normalizeIndianMobileE164 prefixes 91 to 10-digit Indian numbers', () => {
  assert.equal(normalizeIndianMobileE164('98765 43210'), '919876543210');
  assert.equal(normalizeIndianMobileE164('+91-9876543210'), '919876543210');
});
