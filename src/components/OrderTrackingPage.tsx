import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Flame,
  QrCode,
  ShieldAlert,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { subscribeToQueueTracking } from '../lib/firebase';
import type { QueueProjection } from '../types/shop';
import { formatINR } from '../utils/pricing';
import { getTrackingStepIndex, TRACKING_STEPS } from '../utils/queue';

interface OrderTrackingPageProps {
  orderId: string;
  trackingToken: string;
  onBackToStore: () => void;
}

interface TrackingResponsePayload {
  projection: QueueProjection;
  upiUri: string | null;
  shopName: string;
  address: string;
  upiId: string;
  upiProvider: string;
  upiNote: string;
  paymentWebhookConfigured: boolean;
}

export function OrderTrackingPage({
  orderId,
  trackingToken,
  onBackToStore,
}: OrderTrackingPageProps) {
  const [data, setData] = useState<TrackingResponsePayload | null>(null);
  const [projection, setProjection] = useState<QueueProjection | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [utrInput, setUtrInput] = useState('');
  const [utrSaving, setUtrSaving] = useState(false);
  const [utrMessage, setUtrMessage] = useState<string | null>(null);

  const queueNumRef = useRef<HTMLParagraphElement | null>(null);
  const prevPositionRef = useRef<number | null>(null);

  // Initial snapshot fetch
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    if (!orderId || !trackingToken) {
      setError('This tracking link is missing its order verification token.');
      setLoading(false);
      return;
    }

    fetch(
      `/api/orders/${encodeURIComponent(orderId)}/track?token=${encodeURIComponent(trackingToken)}`
    )
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Unable to load order status.');
        return json as TrackingResponsePayload;
      })
      .then((payload) => {
        if (!active) return;
        setData(payload);
        setProjection(payload.projection);
        setUtrInput(payload.projection.utrReference || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load order status.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [orderId, trackingToken]);

  // Dual real-time subscriptions: Express SSE + Firestore onSnapshot on /queue/{trackingToken}
  useEffect(() => {
    if (!orderId || !trackingToken) return;

    const es = new EventSource(
      `/api/orders/${encodeURIComponent(orderId)}/stream?token=${encodeURIComponent(trackingToken)}`
    );
    es.onmessage = (event) => {
      try {
        const next = JSON.parse(event.data) as QueueProjection;
        setProjection((prev) => ({
          ...next,
          items: next.items ?? prev?.items,
        }));
      } catch {
        // ignore malformed frames
      }
    };

    const unsubFirestore = subscribeToQueueTracking(trackingToken, (fsProjection) => {
      setProjection((prev) => {
        if (!prev) return fsProjection;
        if (fsProjection.updatedAt >= prev.updatedAt) {
          return {
            ...prev,
            ...fsProjection,
            items: prev.items,
          };
        }
        return prev;
      });
    });

    return () => {
      es.close();
      unsubFirestore();
    };
  }, [orderId, trackingToken]);

  // Animate queue position number smoothly whenever it shifts
  useEffect(() => {
    const pos = projection?.queuePosition ?? null;
    if (
      pos !== null &&
      prevPositionRef.current !== null &&
      prevPositionRef.current !== pos &&
      queueNumRef.current
    ) {
      gsap.fromTo(
        queueNumRef.current,
        { scale: 1.25, color: '#F3C88B' },
        { scale: 1, color: '#FAF4EC', duration: 0.65, ease: 'power3.out' }
      );
    }
    prevPositionRef.current = pos;
  }, [projection?.queuePosition]);

  // Render dynamic QR if UPI URI is available and payment is pending
  useEffect(() => {
    let active = true;
    if (!data?.upiUri || projection?.paymentStatus === 'Payment Verified') {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(data.upiUri, {
      width: 220,
      margin: 2,
      color: { dark: '#140B08', light: '#FAF4EC' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [data?.upiUri, projection?.paymentStatus]);

  const handleSaveUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (utrInput.trim().length < 6) return;
    setUtrSaving(true);
    setUtrMessage(null);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/utr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: trackingToken, utrReference: utrInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save UTR.');
      setUtrMessage(json.message);
    } catch (err) {
      setUtrMessage(err instanceof Error ? err.message : 'Failed to save UTR.');
    } finally {
      setUtrSaving(false);
    }
  };

  const stepIndex = projection ? getTrackingStepIndex(projection.orderStatus) : -1;
  const isCancelled = projection?.orderStatus === 'Cancelled';
  const isReady = projection?.orderStatus === 'Ready for Pickup';
  const isCompleted = projection?.orderStatus === 'Completed';

  return (
    <div
      className="min-h-screen bg-[#140B08] text-[#FAF4EC] pb-16"
      data-testid="order-tracking-page"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 bg-[#140B08]/90 backdrop-blur-md border-b border-[#FAF4EC]/10">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToStore}
            className="inline-flex items-center gap-1.5 text-xs text-[#E9DCCB]/80 hover:text-[#FAF4EC] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Menu</span>
          </button>
          <span className="font-display text-sm sm:text-base tracking-wide font-semibold text-[#D49B54]">
            FLAVOR OF WAFFLE
          </span>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
        {loading ? (
          <div className="p-10 rounded-3xl bg-[#1F120D] border border-[#FAF4EC]/10 text-center">
            <p className="text-sm text-[#E9DCCB]/75">Loading live order status...</p>
          </div>
        ) : error || !projection ? (
          <div className="p-8 rounded-3xl bg-[#1F120D] border border-[#FAF4EC]/10 text-center space-y-4">
            <XCircle className="w-10 h-10 text-[#D49B54] mx-auto" />
            <h1 className="font-display text-2xl font-semibold">Order Tracking Unavailable</h1>
            <p className="text-sm text-[#E9DCCB]/75">
              {error || 'We could not verify this order tracking link.'}
            </p>
            <button
              type="button"
              onClick={onBackToStore}
              className="px-6 py-3 rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] cursor-pointer"
            >
              Return to Flavor of Waffle
            </button>
          </div>
        ) : (
          <>
            {/* Brand & Order Number Hero Card */}
            <section className="p-6 sm:p-8 rounded-3xl bg-gradient-to-b from-[#26150E] to-[#1B0E0A] border border-[#D49B54]/25 shadow-2xl space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.2em] text-[#D49B54] font-semibold">
                    FLAVOR OF WAFFLE · LIVE ORDER TRACKER
                  </p>
                  <h1
                    className="font-display text-2xl sm:text-3xl font-semibold mt-1"
                    data-testid="tracking-order-number"
                  >
                    Your Order #{projection.orderId}
                  </h1>
                </div>

                <div className="text-left sm:text-right">
                  <span className="text-[11px] text-[#E9DCCB]/65 block">Current Status</span>
                  <span
                    data-testid="tracking-current-status"
                    className={`inline-flex items-center gap-1.5 mt-0.5 text-sm font-semibold ${
                      isCancelled
                        ? 'text-red-300'
                        : isReady || isCompleted
                          ? 'text-emerald-300'
                          : 'text-[#F3C88B]'
                    }`}
                  >
                    {isCancelled ? (
                      <XCircle className="w-4 h-4" />
                    ) : isReady || isCompleted ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : projection.orderStatus === 'Preparing' ? (
                      <Flame className="w-4 h-4" />
                    ) : (
                      <Clock className="w-4 h-4" />
                    )}
                    <span>{projection.orderStatus}</span>
                  </span>
                </div>
              </div>

              {/* Queue Position & Orders Ahead Highlight Strip */}
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                <div className="p-4 sm:p-5 rounded-2xl bg-[#140B08]/85 border border-[#FAF4EC]/10">
                  <p className="text-xs text-[#E9DCCB]/70">Your Queue Position</p>
                  <p
                    ref={queueNumRef}
                    data-testid="tracking-queue-position"
                    className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-[#FAF4EC] mt-1"
                  >
                    {projection.queuePosition !== null
                      ? `#${projection.queuePosition}`
                      : isReady
                        ? 'Ready'
                        : isCompleted
                          ? 'Done'
                          : '—'}
                  </p>
                  {projection.queueNumber !== null && (
                    <p className="text-[11px] font-mono text-[#D49B54] mt-1">
                      Token #{projection.queueNumber}
                    </p>
                  )}
                </div>

                <div className="p-4 sm:p-5 rounded-2xl bg-[#140B08]/85 border border-[#FAF4EC]/10">
                  <p className="text-xs text-[#E9DCCB]/70">Orders Ahead</p>
                  <p
                    data-testid="tracking-orders-ahead"
                    className="font-mono tabular-nums text-3xl sm:text-4xl font-bold text-[#FAF4EC] mt-1"
                  >
                    {projection.ordersAhead !== null ? projection.ordersAhead : '—'}
                  </p>
                  <p className="text-[11px] text-[#E9DCCB]/60 mt-1">
                    {projection.estimatedWaitMinutes !== null
                      ? `Est. wait: ~${projection.estimatedWaitMinutes} mins`
                      : projection.paymentStatus === 'Payment Pending'
                        ? 'Enters queue after acceptance'
                        : isReady
                          ? 'Collect from counter now'
                          : isCompleted
                            ? 'Thank you for ordering'
                            : 'Updates automatically'}
                  </p>
                </div>
              </div>

              {/* Ready for Pickup Highlight */}
              {isReady && (
                <div className="p-4 rounded-2xl bg-emerald-950/60 border border-emerald-400/35 flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-emerald-300 shrink-0" />
                  <p className="text-sm text-emerald-100 font-medium">
                    Your fresh waffle order #{projection.orderId} is ready for pickup at the Flavor of Waffle counter!
                  </p>
                </div>
              )}

              {/* Cancelled Banner */}
              {isCancelled && (
                <div className="p-4 rounded-2xl bg-red-950/60 border border-red-400/35 text-sm text-red-100">
                  This order was cancelled. Please contact the shop counter if you have any questions.
                </div>
              )}

              {/* 5-Step Progress Indicator */}
              {!isCancelled && (
                <div className="pt-2">
                  <p className="text-xs text-[#E9DCCB]/70 mb-4">Live Preparation Progress</p>
                  <ol
                    className="grid grid-cols-5 gap-1.5 sm:gap-2"
                    aria-label="Order progress steps"
                  >
                    {TRACKING_STEPS.map((step, idx) => {
                      const done = stepIndex >= idx;
                      const current = stepIndex === idx;
                      return (
                        <li
                          key={step.key}
                          className="flex flex-col items-center text-center gap-2"
                        >
                          <div
                            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-xs font-mono font-semibold border transition-colors ${
                              done
                                ? 'bg-[#D49B54] text-[#140B08] border-[#D49B54]'
                                : 'bg-[#140B08] text-[#E9DCCB]/50 border-[#FAF4EC]/15'
                            } ${current ? 'ring-4 ring-[#D49B54]/25' : ''}`}
                          >
                            {done ? <Check className="w-4 h-4" /> : idx + 1}
                          </div>
                          <span
                            className={`text-[10px] sm:text-xs leading-tight ${
                              done ? 'text-[#FAF4EC] font-medium' : 'text-[#E9DCCB]/50'
                            }`}
                          >
                            {step.label}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}
            </section>

            {/* Payment Status / Dynamic UPI Card when still pending */}
            {projection.paymentStatus === 'Payment Pending' && !isCancelled && data && (
              <section className="p-6 rounded-3xl bg-[#FAF4EC] text-[#1E120D] space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#6B4E3D] font-mono">Ref: {projection.paymentRef}</p>
                    <h2 className="font-display text-xl font-semibold">
                      Complete UPI Payment · {formatINR(projection.grandTotal)}
                    </h2>
                  </div>
                  <span className="text-xs font-semibold text-[#8A4B16]">Payment Pending</span>
                </div>

                {data.upiUri && qrDataUrl ? (
                  <div className="flex flex-col sm:flex-row items-center gap-5 pt-1">
                    <div className="p-2.5 rounded-2xl bg-white border border-[#1E120D]/12 shrink-0">
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR code for ${formatINR(projection.grandTotal)}`}
                        className="w-40 h-40 block"
                      />
                    </div>
                    <div className="space-y-3 flex-1">
                      <div className="flex items-center gap-1.5 text-xs text-[#5D4335] font-mono">
                        <QrCode className="w-4 h-4 text-[#7C4F2B]" />
                        <span>{data.upiId}</span>
                      </div>
                      <p className="text-xs text-[#5D4335] leading-relaxed">
                        Scan with any UPI app or tap below. This screen updates live once your payment is verified.
                      </p>
                      <a
                        href={data.upiUri}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-full bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218]"
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>Open UPI App</span>
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-[#EFE5D8] border border-[#1E120D]/10 flex items-start gap-2.5">
                    <ShieldAlert className="w-5 h-5 text-[#8A4B16] shrink-0 mt-0.5" />
                    <div className="text-xs text-[#4B3429] leading-relaxed space-y-1">
                      <p className="font-semibold text-[#1E120D]">Manual UPI QR Fallback</p>
                      <p>{data.upiNote}</p>
                    </div>
                  </div>
                )}

                <form onSubmit={handleSaveUtr} className="flex flex-col sm:flex-row gap-2 pt-2">
                  <input
                    type="text"
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value)}
                    placeholder="Optional: Enter UPI UTR reference for verification"
                    className="flex-1 px-3.5 py-2.5 min-h-[42px] rounded-xl bg-white border border-[#1E120D]/15 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    disabled={utrSaving}
                    className="px-4 py-2.5 min-h-[42px] rounded-xl bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] cursor-pointer"
                  >
                    {utrSaving ? 'Saving...' : 'Submit UTR'}
                  </button>
                </form>
                {utrMessage && <p className="text-xs text-[#4B3429]">{utrMessage}</p>}
              </section>
            )}

            {/* Order Items Summary */}
            <section className="p-6 rounded-3xl bg-[#1F120D] border border-[#FAF4EC]/10 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold">Order Summary</h2>
                <span className="text-xs font-mono text-[#D49B54]">
                  Payment: {projection.paymentStatus}
                </span>
              </div>

              {projection.items && projection.items.length > 0 ? (
                <ul className="divide-y divide-[#FAF4EC]/10 text-sm">
                  {projection.items.map((item, idx) => (
                    <li key={idx} className="py-3 first:pt-0 flex justify-between gap-3">
                      <div>
                        <p className="font-medium text-[#FAF4EC]">
                          {item.quantity}x {item.productName}{' '}
                          <span className="text-xs text-[#E9DCCB]/65">({item.category})</span>
                        </p>
                        {item.selectedAddOns.length > 0 && (
                          <p className="text-xs text-[#E9DCCB]/70 mt-0.5">
                            Add-ons: {item.selectedAddOns.map((a) => a.name).join(', ')}
                          </p>
                        )}
                      </div>
                      <span className="font-mono tabular-nums text-[#FAF4EC] shrink-0">
                        {formatINR(item.itemTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#E9DCCB]/80">{projection.itemSummary}</p>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-[#FAF4EC]/10">
                <span className="text-sm text-[#E9DCCB]/80">Total</span>
                <span className="font-mono tabular-nums text-lg font-bold text-[#FAF4EC]">
                  {formatINR(projection.grandTotal)}
                </span>
              </div>

              {data?.address && (
                <p className="text-xs text-[#E9DCCB]/60 pt-2 border-t border-[#FAF4EC]/10">
                  Pickup Counter: {data.shopName} · {data.address}
                </p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
