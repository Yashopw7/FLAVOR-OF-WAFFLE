import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_ADDONS, INITIAL_PRODUCTS, FEATURED_FLAVOURS } from '../data/initialMenu';
import {
  buildWhatsAppUrl,
  calculateCartTotals,
  calculateItemTotal,
  formatINR,
  formatWhatsAppOrderMessage,
  isSafeMediaUrl,
  validateCheckout,
} from './pricing';
import type { CartItem } from '../types/shop';

test('initial menu contains exact 40 supplied items across all 3 categories', () => {
  assert.equal(INITIAL_PRODUCTS.length, 40);
  assert.equal(INITIAL_PRODUCTS.filter((p) => p.category === 'Popsicle').length, 14);
  assert.equal(INITIAL_PRODUCTS.filter((p) => p.category === 'Waffle').length, 12);
  assert.equal(INITIAL_PRODUCTS.filter((p) => p.category === 'Stick Waffle').length, 14);

  // Spot check exact prices from supplied menu
  const byId = new Map(INITIAL_PRODUCTS.map((p) => [p.id, p]));
  assert.equal(byId.get('pop-milk')?.price, 60);
  assert.equal(byId.get('pop-lotus-biscoff-nutella')?.price, 120);
  assert.equal(byId.get('waf-lotus-biscoff')?.price, 180);
  assert.equal(byId.get('waf-naughty-nutella')?.price, 160);
  assert.equal(byId.get('waf-ultimate-oreo')?.price, 150);
  assert.equal(byId.get('stk-kitkat-nutella')?.price, 210);
  assert.equal(byId.get('stk-dark-white')?.price, 140);
});

test('all 6 featured flavours link to real menu products', () => {
  assert.equal(FEATURED_FLAVOURS.length, 6);
  const productIds = new Set(INITIAL_PRODUCTS.map((p) => p.id));
  for (const flavour of FEATURED_FLAVOURS) {
    assert.ok(productIds.has(flavour.productId), `Missing product ${flavour.productId}`);
  }
});

test('initial add-ons do not invent prices', () => {
  assert.equal(INITIAL_ADDONS.length, 5);
  for (const addon of INITIAL_ADDONS) {
    assert.equal(addon.price, null);
  }
});

test('price calculation adds base price plus priced add-ons times quantity', () => {
  assert.equal(
    calculateItemTotal(
      180,
      [
        { id: 'a1', name: 'Extra Chocolate', price: 30 },
        { id: 'a2', name: 'Ice Cream', price: null },
      ],
      2
    ),
    420
  );
  assert.equal(formatINR(1250), '₹1,250');
});

test('cart totals compute itemCount, subtotal, grandTotal, and unpriced flag', () => {
  const items: CartItem[] = [
    {
      cartItemId: 'waf-naughty-nutella__a1',
      productId: 'waf-naughty-nutella',
      productName: 'Naughty Nutella',
      category: 'Waffle',
      basePrice: 160,
      image: '/src/assets/images/waffle_naughty_nutella_1795979657473.jpg',
      quantity: 2,
      selectedAddOns: [{ id: 'a1', name: 'Extra Chocolate', price: 25 }],
    },
    {
      cartItemId: 'pop-milk__',
      productId: 'pop-milk',
      productName: 'Milk',
      category: 'Popsicle',
      basePrice: 60,
      image: '/src/assets/images/waffle_triple_chocolate_1795979660699.jpg',
      quantity: 1,
      selectedAddOns: [{ id: 'a2', name: 'Oreo', price: null }],
    },
  ];
  const totals = calculateCartTotals(items);
  assert.equal(totals.itemCount, 3);
  assert.equal(totals.subtotal, 430);
  assert.equal(totals.grandTotal, 430);
  assert.equal(totals.hasUnpricedAddOns, true);
});

test('checkout validation rejects empty name, invalid mobile, and empty cart', () => {
  const bad = validateCheckout({ name: 'A', mobile: '12345', instructions: '' }, []);
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.name);
  assert.ok(bad.errors.mobile);
  assert.ok(bad.errors.cart);

  const ok = validateCheckout(
    { name: 'Aarav Sharma', mobile: '9876543210', instructions: 'Less sweet' },
    [
      {
        cartItemId: 'pop-milk__',
        productId: 'pop-milk',
        productName: 'Milk',
        category: 'Popsicle',
        basePrice: 60,
        image: '/x.jpg',
        quantity: 1,
        selectedAddOns: [],
      },
    ]
  );
  assert.equal(ok.valid, true);
});

test('WhatsApp message contains required structured order template and Awaiting Payment status', () => {
  const message = formatWhatsAppOrderMessage({
    orderId: 'FOW-1001',
    customer: { name: 'Riya Patel', mobile: '9820123456', instructions: 'Extra crispy' },
    items: [
      {
        cartItemId: 'waf-lotus-biscoff__a1',
        productId: 'waf-lotus-biscoff',
        productName: 'Lotus Biscoff',
        category: 'Waffle',
        basePrice: 180,
        image: '/x.jpg',
        quantity: 1,
        selectedAddOns: [{ id: 'a1', name: 'Ice Cream', price: 40 }],
      },
    ],
  });

  assert.match(message, /NEW ORDER – FLAVOR OF WAFFLE/);
  assert.match(message, /Customer Name: Riya Patel/);
  assert.match(message, /Customer Mobile: 9820123456/);
  assert.match(message, /Product: Lotus Biscoff \(Waffle\)/);
  assert.match(message, /Base Price: ₹180/);
  assert.match(message, /Selected Add-ons: Ice Cream/);
  assert.match(message, /Item Total: ₹220/);
  assert.match(message, /Grand Total: ₹220/);
  assert.match(message, /Special Instructions: Extra crispy/);
  assert.match(message, /Payment Status: Awaiting Payment\./);

  const url = buildWhatsAppUrl('+91 98201-23456', message);
  assert.ok(url.startsWith('https://wa.me/919820123456?text='));
});

test('isSafeMediaUrl blocks javascript and protocol-relative URLs', () => {
  assert.equal(isSafeMediaUrl('/src/assets/images/test.jpg'), true);
  assert.equal(isSafeMediaUrl('https://example.com/photo.jpg'), true);
  assert.equal(isSafeMediaUrl('javascript:alert(1)'), false);
  assert.equal(isSafeMediaUrl('//evil.com/x.jpg'), false);
  assert.equal(isSafeMediaUrl('/../etc/passwd'), false);
});
