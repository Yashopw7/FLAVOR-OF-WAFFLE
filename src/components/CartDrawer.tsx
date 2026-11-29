import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { CartItem, CustomerCheckoutInfo, Order, ShopSettings } from '../types/shop';
import {
  buildWhatsAppUrl,
  calculateCartTotals,
  calculateItemTotal,
  formatINR,
  formatWhatsAppOrderMessage,
  validateCheckout,
} from '../utils/pricing';
import { WaffleImage } from './WaffleImage';

interface CartDrawerProps {
  open: boolean;
  items: CartItem[];
  settings: ShopSettings;
  onClose: () => void;
  onUpdateQty: (cartItemId: string, delta: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onClearCart: () => void;
}

export function CartDrawer({
  open,
  items,
  settings,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
}: CartDrawerProps) {
  const [customer, setCustomer] = useState<CustomerCheckoutInfo>({
    name: '',
    mobile: '',
    instructions: '',
  });
  const [fieldErrors, setFieldErrors] = useState<{
    name?: string;
    mobile?: string;
    cart?: string;
  }>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<{
    order: Order;
    message: string;
    whatsappUrl: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const totals = calculateCartTotals(items);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const validation = validateCheckout(customer, items);
    setFieldErrors(validation.errors);
    if (!validation.valid) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customer.name.trim(),
          customerMobile: customer.mobile.trim(),
          specialInstructions: customer.instructions.trim(),
          items: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            selectedAddOnIds: item.selectedAddOns.map((a) => a.id),
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not prepare your order.');
      }

      const createdOrder: Order = data.order;
      const message = formatWhatsAppOrderMessage({
        orderId: createdOrder.id,
        customer,
        items,
        shopName: settings.shopName,
      });
      const whatsappUrl = buildWhatsAppUrl(settings.whatsappNumber, message);

      setSubmittedOrder({
        order: createdOrder,
        message,
        whatsappUrl,
      });
      onClearCart();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyMessage = async () => {
    if (!submittedOrder) return;
    try {
      await navigator.clipboard.writeText(submittedOrder.message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const resetForNewOrder = () => {
    setSubmittedOrder(null);
    setFieldErrors({});
    setSubmitError(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-[#0B0503]/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg h-full bg-[#FAF4EC] text-[#1E120D] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#1E120D]/12 flex items-center justify-between gap-4">
          <div>
            <h2 id="cart-drawer-title" className="font-display text-2xl font-semibold">
              {submittedOrder ? 'WhatsApp Order Ready' : 'Your Waffle Bag'}
            </h2>
            {!submittedOrder && (
              <p className="text-xs text-[#6B4E3D] mt-0.5 font-mono tabular-nums">
                {totals.itemCount} {totals.itemCount === 1 ? 'item' : 'items'} · {formatINR(totals.grandTotal)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shopping bag"
            className="w-10 h-10 rounded-full border border-[#1E120D]/15 flex items-center justify-center hover:bg-[#EFE5D8] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {submittedOrder ? (
            <div className="space-y-5" data-testid="whatsapp-order-ready">
              <div className="p-4 rounded-2xl bg-[#EFE5D8] border border-[#1E120D]/10 space-y-2">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#5D4335]">
                  <span>Ref: {submittedOrder.order.id}</span>
                  <span>Payment Status: Awaiting Payment</span>
                </div>
                <p className="text-sm font-semibold text-[#1E120D]">
                  Important: Press Send inside WhatsApp to transmit your order.
                </p>
                <p className="text-xs text-[#5D4335] leading-relaxed">
                  Your order summary has been prepared below. Sending the message on WhatsApp notifies our kitchen in Kavesar, Thane West.
                </p>
              </div>

              {!settings.whatsappNumber && (
                <div className="p-4 rounded-xl bg-amber-100/80 border border-amber-900/20 text-xs text-amber-950 leading-relaxed">
                  Shop WhatsApp number has not been configured yet by the owner in the Admin Dashboard. Clicking below opens WhatsApp with your pre-filled order so you can choose the shop contact, or copy the message below.
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3">
                <a
                  href={submittedOrder.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3.5 min-h-[48px] rounded-full bg-[#1E6B47] text-white text-sm font-semibold hover:bg-[#175438] transition-colors"
                >
                  <span>Open WhatsApp to Send</span>
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3.5 min-h-[48px] rounded-full border border-[#1E120D]/20 text-[#1E120D] text-sm font-medium hover:bg-[#EFE5D8] transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copied' : 'Copy Text'}</span>
                </button>
              </div>

              {/* Manual UPI 6-step transparency */}
              <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10 space-y-2">
                <h3 className="font-display text-base font-semibold text-[#1E120D]">
                  Manual UPI Payment Process
                </h3>
                <ol className="text-xs text-[#4B3429] space-y-1.5 list-decimal list-inside leading-relaxed">
                  <li>Send your pre-filled order message on WhatsApp.</li>
                  <li>Our shop owner reviews your order and availability.</li>
                  <li>We share our official shop UPI QR code in WhatsApp.</li>
                  <li>Complete the UPI payment from your preferred app.</li>
                  <li>Our owner manually verifies payment receipt.</li>
                  <li>We confirm your order and bake your waffles fresh.</li>
                </ol>
              </div>

              {/* Formatted Message Preview */}
              <div>
                <p className="text-xs font-medium text-[#6B4E3D] mb-2">
                  Formatted WhatsApp Message Preview
                </p>
                <pre className="p-4 rounded-2xl bg-[#1E120D] text-[#FAF4EC] text-xs font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto">
                  {submittedOrder.message}
                </pre>
              </div>

              <button
                type="button"
                onClick={resetForNewOrder}
                className="w-full py-3 rounded-full border border-[#1E120D]/20 text-sm font-medium text-[#1E120D] hover:bg-[#EFE5D8] transition-colors cursor-pointer"
              >
                Start Another Order
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <ShoppingBag className="w-10 h-10 text-[#9B7A65] mb-3" aria-hidden="true" />
              <h3 className="font-display text-xl font-semibold text-[#1E120D]">
                Your bag is empty
              </h3>
              <p className="text-sm text-[#5D4335] mt-1 max-w-xs">
                Explore our signature waffles, popsicles, and stick waffles to start building your order.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-5 px-6 py-3 rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-semibold hover:bg-[#3A2218] transition-colors cursor-pointer"
              >
                Browse Menu
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Cart Items List */}
              <ul className="divide-y divide-[#1E120D]/10" aria-label="Items in your bag">
                {items.map((item) => {
                  const lineTotal = calculateItemTotal(
                    item.basePrice,
                    item.selectedAddOns,
                    item.quantity
                  );
                  return (
                    <li key={item.cartItemId} className="py-4 first:pt-0 flex gap-3.5">
                      <WaffleImage
                        src={item.image}
                        alt={item.productName}
                        className="w-18 h-18 rounded-xl object-cover shrink-0 bg-[#1B0F0B]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] text-[#7C4F2B]">{item.category}</p>
                            <h3 className="font-display text-base font-semibold text-[#1E120D] leading-snug">
                              {item.productName}
                            </h3>
                          </div>
                          <span className="font-mono tabular-nums text-sm font-semibold text-[#1E120D] shrink-0">
                            {formatINR(lineTotal)}
                          </span>
                        </div>

                        <p className="text-xs text-[#6B4E3D] font-mono tabular-nums mt-0.5">
                          Base {formatINR(item.basePrice)}
                        </p>

                        {item.selectedAddOns.length > 0 && (
                          <p className="text-xs text-[#5D4335] mt-1">
                            Add-ons:{' '}
                            {item.selectedAddOns
                              .map((a) =>
                                a.price !== null
                                  ? `${a.name} (+${formatINR(a.price)})`
                                  : `${a.name} (owner to confirm)`
                              )
                              .join(', ')}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-3 mt-3">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.cartItemId, -1)}
                              aria-label={`Decrease quantity of ${item.productName}`}
                              className="w-8 h-8 rounded-lg border border-[#1E120D]/15 flex items-center justify-center hover:bg-[#EFE5D8] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-7 text-center font-mono tabular-nums text-xs font-semibold">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => onUpdateQty(item.cartItemId, 1)}
                              aria-label={`Increase quantity of ${item.productName}`}
                              className="w-8 h-8 rounded-lg border border-[#1E120D]/15 flex items-center justify-center hover:bg-[#EFE5D8] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.cartItemId)}
                            aria-label={`Remove ${item.productName} from bag`}
                            className="inline-flex items-center gap-1 text-xs text-[#8F2D2D] hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Totals Summary */}
              <div className="p-4 rounded-2xl bg-[#EFE5D8]/70 border border-[#1E120D]/10 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#5D4335]">Subtotal</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatINR(totals.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-base font-bold pt-2 border-t border-[#1E120D]/10">
                  <span>Grand Total</span>
                  <span className="font-mono tabular-nums">{formatINR(totals.grandTotal)}</span>
                </div>
                {totals.hasUnpricedAddOns && (
                  <p className="text-[11px] text-[#7C4F2B]">
                    Includes add-on(s) whose prices will be confirmed by the shop owner on WhatsApp.
                  </p>
                )}
              </div>

              {/* Customer Checkout Form */}
              <form
                id="checkout-form"
                onSubmit={handleCheckoutSubmit}
                noValidate
                className="space-y-4 pt-2"
              >
                <h3 className="font-display text-lg font-semibold text-[#1E120D]">
                  Customer Details
                </h3>

                <div>
                  <label
                    htmlFor="checkout-name"
                    className="block text-xs font-semibold text-[#4B3429] mb-1"
                  >
                    Customer Name *
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={customer.name}
                    onChange={(e) => {
                      setCustomer((prev) => ({ ...prev, name: e.target.value }));
                      if (fieldErrors.name) setFieldErrors((f) => ({ ...f, name: undefined }));
                    }}
                    placeholder="Enter your full name"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white border border-[#1E120D]/15 text-sm text-[#1E120D] focus:outline-none focus:border-[#7C4F2B]"
                  />
                  {fieldErrors.name && (
                    <p role="alert" className="text-xs text-[#9E2A2B] mt-1">
                      {fieldErrors.name}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-mobile"
                    className="block text-xs font-semibold text-[#4B3429] mb-1"
                  >
                    Mobile Number (WhatsApp) *
                  </label>
                  <input
                    id="checkout-mobile"
                    type="tel"
                    inputMode="numeric"
                    required
                    value={customer.mobile}
                    onChange={(e) => {
                      setCustomer((prev) => ({ ...prev, mobile: e.target.value }));
                      if (fieldErrors.mobile) setFieldErrors((f) => ({ ...f, mobile: undefined }));
                    }}
                    placeholder="10-digit mobile number"
                    className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white border border-[#1E120D]/15 text-sm text-[#1E120D] font-mono focus:outline-none focus:border-[#7C4F2B]"
                  />
                  {fieldErrors.mobile && (
                    <p role="alert" className="text-xs text-[#9E2A2B] mt-1">
                      {fieldErrors.mobile}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="checkout-instructions"
                    className="block text-xs font-semibold text-[#4B3429] mb-1"
                  >
                    Special Instructions (Optional)
                  </label>
                  <textarea
                    id="checkout-instructions"
                    rows={2}
                    value={customer.instructions}
                    onChange={(e) =>
                      setCustomer((prev) => ({ ...prev, instructions: e.target.value }))
                    }
                    placeholder="e.g., extra crispy, less sweet, pickup time..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#1E120D]/15 text-sm text-[#1E120D] focus:outline-none focus:border-[#7C4F2B]"
                  />
                </div>

                {submitError && (
                  <p
                    role="alert"
                    className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800"
                  >
                    {submitError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 px-6 min-h-[48px] rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-semibold hover:bg-[#3A2218] disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {submitting
                    ? 'Preparing WhatsApp Order...'
                    : `Generate WhatsApp Order · ${formatINR(totals.grandTotal)}`}
                </button>

                <p className="text-[11px] text-[#6B4E3D] text-center leading-relaxed">
                  No online card or payment gateway required. Payment Status starts as Awaiting Payment until verified manually via UPI on WhatsApp.
                </p>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
