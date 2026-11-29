import { useEffect, useMemo, useState } from 'react';
import { Check, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import type { AddOn, Product, SelectedAddOn } from '../types/shop';
import { calculateItemTotal, formatINR } from '../utils/pricing';
import { WaffleImage } from './WaffleImage';

interface ProductModalProps {
  product: Product | null;
  addOns: AddOn[];
  onClose: () => void;
  onAddToCart: (product: Product, selectedAddOns: SelectedAddOn[], quantity: number) => void;
}

export function ProductModal({
  product,
  addOns,
  onClose,
  onAddToCart,
}: ProductModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    setSelectedIds([]);
    setQuantity(1);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product, onClose]);

  const eligibleAddOns = useMemo(() => {
    if (!product) return [];
    return addOns.filter((addon) => {
      if (!addon.available) return false;
      if (!addon.appliesToCategories.includes(product.category)) return false;
      if (addon.appliesToProductIds && addon.appliesToProductIds.length > 0) {
        return addon.appliesToProductIds.includes(product.id);
      }
      return true;
    });
  }, [addOns, product]);

  if (!product) return null;

  const selectedAddOns: SelectedAddOn[] = eligibleAddOns
    .filter((a) => selectedIds.includes(a.id))
    .map((a) => ({ id: a.id, name: a.name, price: a.price }));

  const itemTotal = calculateItemTotal(product.price, selectedAddOns, quantity);
  const hasUnpriced = selectedAddOns.some((a) => a.price === null);

  const toggleAddOn = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirm = () => {
    onAddToCart(product, selectedAddOns, quantity);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#0C0604]/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#FAF4EC] text-[#1E120D] shadow-2xl grid grid-cols-1 md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close product customization dialog"
          className="absolute right-4 top-4 z-20 w-10 h-10 rounded-full bg-[#140B08]/80 text-[#FAF4EC] flex items-center justify-center hover:bg-[#140B08] transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Left Media Column */}
        <div className="md:col-span-5 bg-[#1B0F0B] flex flex-col justify-between min-h-[260px]">
          <div className="relative flex-1 min-h-[260px]">
            <WaffleImage
              src={product.image}
              alt={`${product.name} ${product.category}`}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="px-5 py-3 text-[11px] text-[#E9DCCB]/70 border-t border-[#FAF4EC]/10 flex items-center justify-between">
            <span>{product.category}</span>
            <span>
              {product.isVisualStudioRender ? 'Studio serving suggestion' : 'Shop photograph'}
            </span>
          </div>
        </div>

        {/* Right Purchase & Customization Column */}
        <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#7C4F2B] mb-2">
              <span>{product.category}</span>
              <span aria-hidden="true">·</span>
              <span>{product.available ? 'Available Today' : 'Unavailable'}</span>
              {!product.priceConfirmedByOwner && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Price pending owner confirmation</span>
                </>
              )}
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <h2
                id="product-modal-title"
                className="font-display text-2xl sm:text-3xl font-semibold text-[#1E120D]"
              >
                {product.name}
              </h2>
              <span className="font-mono tabular-nums text-xl font-semibold text-[#1E120D] shrink-0">
                {formatINR(product.price)}
              </span>
            </div>

            <p className="text-sm text-[#5A4033] mt-3 leading-relaxed">
              {product.description}
            </p>

            {/* Dynamic Add-ons */}
            <div className="mt-6 pt-5 border-t border-[#1E120D]/12">
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h3 className="font-display text-lg font-semibold text-[#1E120D]">
                  Customize with Add-ons
                </h3>
                <span className="text-xs text-[#6E5040]">Optional</span>
              </div>

              {eligibleAddOns.length === 0 ? (
                <p className="text-xs text-[#6E5040]">
                  No add-ons configured for this category yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {eligibleAddOns.map((addon) => {
                    const checked = selectedIds.includes(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleAddOn(addon.id)}
                        className={`w-full px-4 py-3 min-h-[44px] rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          checked
                            ? 'bg-[#1E120D] text-[#FAF4EC] border-[#1E120D]'
                            : 'bg-white text-[#1E120D] border-[#1E120D]/12 hover:border-[#7C4F2B]'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#D49B54] border-[#D49B54] text-[#140B08]'
                                : 'border-[#1E120D]/25'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <span className="text-sm font-medium">{addon.name}</span>
                        </span>

                        <span
                          className={`font-mono tabular-nums text-xs ${
                            checked ? 'text-[#E7BC7E]' : 'text-[#6E5040]'
                          }`}
                        >
                          {addon.price !== null
                            ? `+ ${formatINR(addon.price)}`
                            : 'Price confirmed by owner'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Contiguous Footer Purchase Module */}
          <div className="pt-5 border-t border-[#1E120D]/12 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-[#5A4033] mr-1">Quantity</span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label="Decrease quantity"
                  className="w-9 h-9 rounded-lg border border-[#1E120D]/15 flex items-center justify-center hover:bg-[#EFE5D8] cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="w-8 text-center font-mono tabular-nums text-sm font-semibold">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(20, q + 1))}
                  aria-label="Increase quantity"
                  className="w-9 h-9 rounded-lg border border-[#1E120D]/15 flex items-center justify-center hover:bg-[#EFE5D8] cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <div className="text-right">
                <span className="block text-[11px] text-[#6E5040]">Item Total</span>
                <span className="font-mono tabular-nums text-xl font-bold text-[#1E120D]">
                  {formatINR(itemTotal)}
                </span>
                {hasUnpriced && (
                  <span className="block text-[11px] text-[#7C4F2B]">
                    + owner-confirmed add-ons
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={!product.available}
              onClick={handleConfirm}
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 min-h-[48px] rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-semibold hover:bg-[#3A2218] disabled:opacity-40 transition-colors cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" aria-hidden="true" />
              <span>
                Add to Bag · {formatINR(itemTotal)}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
