import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  QrCode,
  Radio,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import type { Order, QueueProjection, ShopSettings } from '../types/shop';
import { formatINR } from '../utils/pricing';

interface UpiPaymentStepProps {
  order: Order;
  upiUri: string | null;
  whatsappUrl: string;
  whatsappMessage: string;
  trackingUrl: string;
  settings: ShopSettings;
  paymentWebhookConfigured?: boolean;
  onTrackOrder: (orderId: string, trackingToken: string) => void;
  onStartNewOrder: () => void;
}

export function UpiPaymentStep({
  order,
  upiUri,
  whatsappUrl,
  whatsappMessage,
  trackingUrl,
  settings,
  paymentWebhookConfigured = false,
  onTrackOrder,
  onStartNewOrder,
}: UpiPaymentStepProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<{
    paymentStatus: Order['paymentStatus'];
    orderStatus: Order['orderStatus'];
    queuePosition: number | null;
    ordersAhead: number | null;
  }>({
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    queuePosition: order.queuePosition,
    ordersAhead: order.ordersAhead,
  });

  const [utrInput, setUtrInput] = useState(order.utrReference || '');
  const [utrSaving, setUtrSaving] = useState(false);
  const [utrFeedback, setUtrFeedback] = useState<string | null>(null);
  const [utrError, setUtrError] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [showMessagePreview, setShowMessagePreview] = useState(false);

  // Generate dynamic UPI QR data URL whenever a real Shop UPI URI exists
  useEffect(() => {
    let active = true;
    if (!upiUri) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(upiUri, {
      width: 240,
      margin: 2,
      color: {
        dark: '#140B08',
        light: '#FAF4EC',
      },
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
  }, [upiUri]);

  // Listen live via SSE so payment verification or queue acceptance updates immediately
  useEffect(() => {
    const streamUrl = `/api/orders/${encodeURIComponent(order.id)}/stream?token=${encodeURIComponent(
      order.trackingToken
    )}`;
    const es = new EventSource(streamUrl);
    es.onmessage = (event) => {
      try {
        const proj = JSON.parse(event.data) as QueueProjection;
        setLiveStatus({
          paymentStatus: proj.paymentStatus,
          orderStatus: proj.orderStatus,
          queuePosition: proj.queuePosition,
          ordersAhead: proj.ordersAhead,
        });
      } catch {
        // ignore malformed frames
      }
    };
    return () => {
      es.close();
    };
  }, [order.id, order.trackingToken]);

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setUtrError(null);
    setUtrFeedback(null);
    if (utrInput.trim().length < 6) {
      setUtrError('Enter at least 6 characters from your UPI UTR / transaction ID.');
      return;
    }
    setUtrSaving(true);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/utr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: order.trackingToken,
          utrReference: utrInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not save UTR reference.');
      }
      setUtrFeedback(data.message);
    } catch (err) {
      setUtrError(err instanceof Error ? err.message : 'Could not save UTR reference.');
    } finally {
      setUtrSaving(false);
    }
  };

  const handleCopy = async (text: string, type: 'msg' | 'ref') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'msg') {
        setCopiedMsg(true);
        setTimeout(() => setCopiedMsg(false), 2000);
      } else {
        setCopiedRef(true);
        setTimeout(() => setCopiedRef(false), 2000);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  const isVerified = liveStatus.paymentStatus === 'Payment Verified';

  return (
    <div className="space-y-5" data-testid="upi-payment-step">
      {/* Live Payment Status Banner */}
      <div
        className={`p-4 rounded-2xl border space-y-2 ${
          isVerified
            ? 'bg-emerald-950/10 border-emerald-800/30'
            : 'bg-[#EFE5D8] border-[#1E120D]/12'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#5D4335]">
          <span>Order #{order.id}</span>
          <button
            type="button"
            onClick={() => handleCopy(order.paymentRef, 'ref')}
            className="inline-flex items-center gap-1 hover:text-[#1E120D] cursor-pointer"
          >
            <span>Ref: {order.paymentRef}</span>
            {copiedRef ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <p className="text-xs text-[#6B4E3D]">Exact Payable Amount</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-[#1E120D]">
              {formatINR(order.grandTotal)}
            </p>
          </div>
          <div className="text-right">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                isVerified ? 'text-emerald-800' : 'text-[#8A4B16]'
              }`}
            >
              {isVerified ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <Clock className="w-4 h-4" />
              )}
              <span>{liveStatus.paymentStatus}</span>
            </span>
            <p className="text-[11px] text-[#5D4335] mt-0.5">
              Status: <strong>{liveStatus.orderStatus}</strong>
            </p>
          </div>
        </div>

        {order.hasUnpricedAddOns && (
          <p className="text-[11px] text-[#7C4F2B] pt-1 border-t border-[#1E120D]/10">
            Note: Your order includes add-on(s) whose final pricing will be confirmed by the shop owner.
          </p>
        )}
      </div>

      {/* Dynamic UPI QR OR Honest Manual UPI Fallback */}
      {!isVerified && (
        <div className="p-5 rounded-2xl bg-white border border-[#1E120D]/12 space-y-4">
          {upiUri && qrDataUrl ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-[#7C4F2B]" />
                  <h3 className="font-display text-base font-semibold text-[#1E120D]">
                    Dynamic UPI QR Payment
                  </h3>
                </div>
                <span className="text-[11px] font-mono text-[#6B4E3D]">
                  {settings.upiProvider === 'manual'
                    ? 'Manual Verification'
                    : `${settings.upiProvider.toUpperCase()} UPI`}
                </span>
              </div>

              <div className="flex flex-col items-center justify-center py-2">
                <div className="p-3 rounded-2xl bg-[#FAF4EC] border border-[#1E120D]/12 shadow-sm">
                  <img
                    src={qrDataUrl}
                    alt={`Dynamic UPI QR code for ${formatINR(order.grandTotal)}`}
                    className="w-48 h-48 block"
                  />
                </div>
                <p className="mt-2.5 text-xs font-mono text-[#4B3429]">{settings.upiId}</p>
                <p className="text-[11px] text-[#6B4E3D] text-center mt-1 max-w-xs">
                  Pre-filled with exact amount {formatINR(order.grandTotal)} and reference{' '}
                  {order.paymentRef}.
                </p>
              </div>

              <a
                href={upiUri}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[46px] rounded-full bg-[#1E120D] text-[#FAF4EC] text-sm font-semibold hover:bg-[#3A2218] transition-colors"
              >
                <Smartphone className="w-4 h-4" />
                <span>Open UPI App · {formatINR(order.grandTotal)}</span>
              </a>
            </>
          ) : (
            <div className="space-y-3" data-testid="manual-upi-fallback">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#8A4B16] shrink-0 mt-0.5" />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#1E120D]">
                    Manual UPI QR Fallback
                  </h3>
                  <p className="text-xs text-[#5D4335] mt-1 leading-relaxed">
                    Automatic payment gateway / Shop UPI VPA is not yet configured in the Admin Dashboard. Please complete your {formatINR(order.grandTotal)} UPI payment at the counter QR or via our shop WhatsApp chat.
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-[#6B4E3D] bg-[#FAF4EC] p-3 rounded-xl border border-[#1E120D]/10 leading-relaxed">
                {settings.upiNote}
              </p>
            </div>
          )}

          {/* Verification Honesty Disclosure + Optional UTR Note */}
          <div className="pt-3 border-t border-[#1E120D]/10 space-y-3">
            <p className="text-[11px] text-[#5D4335] leading-relaxed">
              {paymentWebhookConfigured
                ? 'Payment is verified automatically via our server payment webhook, or by the shop owner. Screenshots or UTR notes never auto-confirm payment.'
                : 'Payment verification is performed manually by our shop owner in the Admin Dashboard. Submitting your UTR reference below helps us match your transfer faster, and never auto-confirms payment.'}
            </p>

            <form onSubmit={handleSubmitUtr} className="flex gap-2">
              <input
                type="text"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                placeholder="Optional: 12-digit UPI UTR / Ref ID"
                aria-label="Optional UPI UTR reference"
                className="flex-1 px-3 py-2 min-h-[40px] rounded-xl bg-[#FAF4EC] border border-[#1E120D]/15 text-xs font-mono text-[#1E120D] focus:outline-none focus:border-[#7C4F2B]"
              />
              <button
                type="submit"
                disabled={utrSaving}
                className="px-4 py-2 min-h-[40px] rounded-xl border border-[#1E120D]/20 text-xs font-semibold text-[#1E120D] hover:bg-[#EFE5D8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {utrSaving ? 'Saving...' : 'Save UTR'}
              </button>
            </form>

            {utrFeedback && (
              <p className="text-[11px] text-emerald-800 font-medium">{utrFeedback}</p>
            )}
            {utrError && <p className="text-[11px] text-[#9E2A2B]">{utrError}</p>}
          </div>
        </div>
      )}

      {/* Primary Action: Live Queue & Order Tracking Page */}
      <div className="p-4 rounded-2xl bg-[#140B08] text-[#FAF4EC] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#D49B54]">
            <Radio className="w-4 h-4" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Live Queue Tracking
            </span>
          </div>
          {liveStatus.queuePosition !== null && (
            <span className="font-mono text-xs text-[#FAF4EC]">
              Position #{liveStatus.queuePosition}
            </span>
          )}
        </div>
        <p className="text-xs text-[#E9DCCB]/80 leading-relaxed">
          Track payment verification, your live queue number, orders ahead, and pickup readiness in real time without refreshing.
        </p>
        <button
          type="button"
          onClick={() => onTrackOrder(order.id, order.trackingToken)}
          data-testid="open-live-tracking-btn"
          className="w-full py-3 px-5 min-h-[46px] rounded-full bg-[#D49B54] text-[#140B08] text-sm font-semibold hover:bg-[#E7BC7E] transition-colors cursor-pointer"
        >
          Open Live Order Tracking
        </button>
        <p className="text-[11px] font-mono text-[#E9DCCB]/60 truncate">{trackingUrl}</p>
      </div>

      {/* Preserved WhatsApp Order Summary Actions */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-3 min-h-[44px] rounded-full bg-[#1E6B47] text-white text-xs sm:text-sm font-semibold hover:bg-[#175438] transition-colors"
          >
            <span>Send Summary on WhatsApp</span>
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => handleCopy(whatsappMessage, 'msg')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-3 min-h-[44px] rounded-full border border-[#1E120D]/20 text-[#1E120D] text-xs sm:text-sm font-medium hover:bg-[#EFE5D8] transition-colors cursor-pointer"
          >
            {copiedMsg ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedMsg ? 'Copied' : 'Copy Text'}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowMessagePreview((p) => !p)}
          className="text-xs font-medium text-[#6B4E3D] hover:underline cursor-pointer"
        >
          {showMessagePreview ? 'Hide WhatsApp Message Preview' : 'View Formatted WhatsApp Message'}
        </button>

        {showMessagePreview && (
          <pre className="p-4 rounded-2xl bg-[#1E120D] text-[#FAF4EC] text-xs font-mono whitespace-pre-wrap leading-relaxed overflow-x-auto">
            {whatsappMessage}
          </pre>
        )}
      </div>

      <button
        type="button"
        onClick={onStartNewOrder}
        className="w-full py-3 rounded-full border border-[#1E120D]/20 text-sm font-medium text-[#1E120D] hover:bg-[#EFE5D8] transition-colors cursor-pointer"
      >
        Start Another Order
      </button>
    </div>
  );
}
