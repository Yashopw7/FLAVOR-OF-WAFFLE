import type { CartItem, CustomerCheckoutInfo, SelectedAddOn } from '../types/shop';

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  return `₹${safe.toLocaleString('en-IN')}`;
}

export function calculateAddOnsUnitTotal(selectedAddOns: SelectedAddOn[]): number {
  return selectedAddOns.reduce((sum, addon) => {
    if (typeof addon.price === 'number' && Number.isFinite(addon.price) && addon.price > 0) {
      return sum + addon.price;
    }
    return sum;
  }, 0);
}

export function calculateItemUnitPrice(basePrice: number, selectedAddOns: SelectedAddOn[]): number {
  const safeBase = Number.isFinite(basePrice) && basePrice >= 0 ? basePrice : 0;
  return safeBase + calculateAddOnsUnitTotal(selectedAddOns);
}

export function calculateItemTotal(
  basePrice: number,
  selectedAddOns: SelectedAddOn[],
  quantity: number
): number {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? Math.floor(quantity) : 1;
  return calculateItemUnitPrice(basePrice, selectedAddOns) * safeQty;
}

export function calculateCartTotals(items: CartItem[]): {
  itemCount: number;
  subtotal: number;
  grandTotal: number;
  hasUnpricedAddOns: boolean;
} {
  let itemCount = 0;
  let subtotal = 0;
  let hasUnpricedAddOns = false;

  for (const item of items) {
    const qty = Math.max(1, Math.floor(item.quantity));
    itemCount += qty;
    subtotal += calculateItemTotal(item.basePrice, item.selectedAddOns, qty);
    if (item.selectedAddOns.some((a) => a.price === null)) {
      hasUnpricedAddOns = true;
    }
  }

  return {
    itemCount,
    subtotal,
    grandTotal: subtotal,
    hasUnpricedAddOns,
  };
}

export function buildCartItemKey(productId: string, selectedAddOnIds: string[]): string {
  const sorted = [...selectedAddOnIds].sort().join(',');
  return `${productId}__${sorted}`;
}

export interface CheckoutValidationResult {
  valid: boolean;
  errors: {
    name?: string;
    mobile?: string;
    cart?: string;
  };
}

export function validateCheckout(
  customer: CustomerCheckoutInfo,
  items: CartItem[]
): CheckoutValidationResult {
  const errors: CheckoutValidationResult['errors'] = {};

  if (!items.length) {
    errors.cart = 'Your bag is empty. Add at least one item before checking out.';
  }

  const trimmedName = customer.name.trim();
  if (trimmedName.length < 2) {
    errors.name = 'Please enter your full name (at least 2 characters).';
  }

  const digits = customer.mobile.replace(/\D/g, '');
  // Accept 10-digit Indian mobile numbers or 12-digit numbers starting with 91
  const normalizedValid =
    (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) ||
    (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits));

  if (!normalizedValid) {
    errors.mobile = 'Please enter a valid 10-digit Indian mobile number.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function sanitizeWhatsAppNumber(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function formatWhatsAppOrderMessage(params: {
  orderId?: string;
  customer: CustomerCheckoutInfo;
  items: CartItem[];
  shopName?: string;
}): string {
  const { orderId, customer, items, shopName = 'FLAVOR OF WAFFLE' } = params;
  const totals = calculateCartTotals(items);

  const lines: string[] = [
    `NEW ORDER – ${shopName.toUpperCase()}`,
    ...(orderId ? [`Order Ref: ${orderId}`] : []),
    '',
    `Customer Name: ${customer.name.trim()}`,
    `Customer Mobile: ${customer.mobile.trim()}`,
    '',
    'ORDER DETAILS:',
  ];

  items.forEach((item, index) => {
    const itemTotal = calculateItemTotal(item.basePrice, item.selectedAddOns, item.quantity);
    const addOnNames =
      item.selectedAddOns.length > 0
        ? item.selectedAddOns.map((a) => a.name).join(', ')
        : 'None';
    const addOnPrices =
      item.selectedAddOns.length > 0
        ? item.selectedAddOns
            .map((a) => (a.price !== null ? `${a.name} (${formatINR(a.price)})` : `${a.name} (Owner to confirm)`))
            .join(', ')
        : '₹0';

    lines.push(
      `${index + 1}. Product: ${item.productName} (${item.category})`,
      `Quantity: ${item.quantity}`,
      `Base Price: ${formatINR(item.basePrice)}`,
      `Selected Add-ons: ${addOnNames}`,
      `Add-on Prices: ${addOnPrices}`,
      `Item Total: ${formatINR(itemTotal)}`,
      ''
    );
  });

  lines.push(
    `Subtotal: ${formatINR(totals.subtotal)}`,
    `Grand Total: ${formatINR(totals.grandTotal)}${
      totals.hasUnpricedAddOns ? ' (+ unpriced add-ons to be confirmed by shop)' : ''
    }`,
    '',
    `Special Instructions: ${customer.instructions.trim() || 'None'}`,
    '',
    'Payment Status: Awaiting Payment.'
  );

  return lines.join('\n');
}

export function buildWhatsAppUrl(whatsappNumber: string, message: string): string {
  const digits = sanitizeWhatsAppNumber(whatsappNumber);
  const encoded = encodeURIComponent(message);
  if (!digits) {
    return `https://wa.me/?text=${encoded}`;
  }
  return `https://wa.me/${digits}?text=${encoded}`;
}

export function isSafeMediaUrl(url: string): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
