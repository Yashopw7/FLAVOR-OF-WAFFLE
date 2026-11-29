import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  MessageSquare,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import type {
  NotificationLogEntry,
  Order,
  ServerIntegrationStatus,
  WhatsAppTemplateKey,
} from '../types/shop';
import { formatINR } from '../utils/pricing';
import { ACTIVE_QUEUE_STATUSES } from '../utils/queue';

interface AdminLiveQueuePanelProps {
  orders: Order[];
  activeQueueCount: number;
  integrationStatus: ServerIntegrationStatus | null;
  onRefresh: () => void;
  onOrderAction: (orderId: string, action: string) => Promise<void>;
  onSendWhatsApp: (
    orderId: string,
    template: WhatsAppTemplateKey
  ) => Promise<{ log: NotificationLogEntry; fallbackUrl: string } | null>;
}

type QueueFilter = 'all' | 'active' | 'pending_payment' | 'completed';

const WHATSAPP_TEMPLATE_BUTTONS: { key: WhatsAppTemplateKey; label: string }[] = [
  { key: 'ORDER_ACCEPTED', label: 'Order Accepted' },
  { key: 'QUEUE_UPDATE', label: 'Queue Update' },
  { key: 'ORDER_PREPARING', label: 'Order Preparing' },
  { key: 'ORDER_READY', label: 'Order Ready' },
];

export function AdminLiveQueuePanel({
  orders,
  activeQueueCount,
  integrationStatus,
  onRefresh,
  onOrderAction,
  onSendWhatsApp,
}: AdminLiveQueuePanelProps) {
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [fallbackLinks, setFallbackLinks] = useState<
    Record<string, { url: string; note: string; status: NotificationLogEntry['status'] }>
  >({});

  const pendingPaymentCount = orders.filter(
    (o) => o.paymentStatus === 'Payment Pending' && o.orderStatus !== 'Cancelled'
  ).length;
  const readyCount = orders.filter((o) => o.orderStatus === 'Ready for Pickup').length;

  const filteredOrders = orders.filter((order) => {
    if (filter === 'active') return ACTIVE_QUEUE_STATUSES.has(order.orderStatus);
    if (filter === 'pending_payment') {
      return order.paymentStatus === 'Payment Pending' && order.orderStatus !== 'Cancelled';
    }
    if (filter === 'completed') {
      return (
        order.orderStatus === 'Ready for Pickup' ||
        order.orderStatus === 'Completed' ||
        order.orderStatus === 'Cancelled'
      );
    }
    return true;
  });

  // Sort active queue filter strictly by queuePosition ASC
  const sortedOrders =
    filter === 'active'
      ? [...filteredOrders].sort((a, b) => (a.queuePosition ?? 9999) - (b.queuePosition ?? 9999))
      : filteredOrders;

  const toggleExpand = (orderId: string) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const runAction = async (orderId: string, action: string) => {
    const key = `${orderId}:${action}`;
    setBusyKey(key);
    try {
      await onOrderAction(orderId, action);
    } finally {
      setBusyKey(null);
    }
  };

  const runWhatsApp = async (orderId: string, template: WhatsAppTemplateKey) => {
    const key = `${orderId}:wa:${template}`;
    setBusyKey(key);
    try {
      const result = await onSendWhatsApp(orderId, template);
      if (result) {
        setFallbackLinks((prev) => ({
          ...prev,
          [orderId]: {
            url: result.fallbackUrl,
            status: result.log.status,
            note:
              result.log.status === 'sent'
                ? `Sent via WhatsApp Cloud API (${result.log.providerMessageId || 'ok'}).`
                : result.log.errorDetail ||
                  'WhatsApp Cloud API unavailable. Use manual WhatsApp link below.',
          },
        }));
      }
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="admin-live-queue-panel">
      {/* Live Queue Overview Bar */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-[#140B08] text-[#FAF4EC]">
          <span className="text-xs text-[#E9DCCB]/70">Active In Queue</span>
          <p className="font-mono tabular-nums text-2xl font-bold text-[#D49B54] mt-1">
            {activeQueueCount}
          </p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
          <span className="text-xs text-[#6B4E3D]">Pending UPI Verification</span>
          <p className="font-mono tabular-nums text-2xl font-bold mt-1">{pendingPaymentCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10">
          <span className="text-xs text-[#6B4E3D]">Ready for Pickup</span>
          <p className="font-mono tabular-nums text-2xl font-bold mt-1">{readyCount}</p>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#1E120D]/10 flex flex-col justify-between">
          <span className="text-xs text-[#6B4E3D]">WhatsApp Cloud API</span>
          <p className="text-xs font-semibold mt-1">
            {integrationStatus?.whatsappApiConfigured
              ? 'Configured (Auto/API Send)'
              : 'Not Configured (Manual Link Fallback)'}
          </p>
        </div>
      </div>

      {/* Filters & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', `All Orders (${orders.length})`],
              ['active', `Active Queue (${activeQueueCount})`],
              ['pending_payment', `Pending Payment (${pendingPaymentCount})`],
              ['completed', 'Ready / Completed / Cancelled'],
            ] as [QueueFilter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                filter === key
                  ? 'bg-[#1E120D] text-[#FAF4EC] border-[#1E120D]'
                  : 'bg-white text-[#4B3429] border-[#1E120D]/15 hover:bg-[#EFE5D8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-[#1E120D]/15 bg-white text-xs font-medium hover:bg-[#EFE5D8] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Orders List */}
      {sortedOrders.length === 0 ? (
        <div className="p-12 rounded-2xl bg-white border border-[#1E120D]/10 text-center">
          <p className="font-display text-xl font-semibold">No orders in this view.</p>
          <p className="text-sm text-[#6B4E3D] mt-1">
            Incoming customer orders appear here automatically with unique order numbers, UPI references, and live queue controls.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedOrders.map((order) => {
            const expanded = Boolean(expandedOrderIds[order.id]);
            const isPaid = order.paymentStatus === 'Payment Verified';
            const isCancelled = order.orderStatus === 'Cancelled';
            const isCompleted = order.orderStatus === 'Completed';
            const trackingPath = `/track/${encodeURIComponent(order.id)}?token=${encodeURIComponent(
              order.trackingToken
            )}`;
            const waFeedback = fallbackLinks[order.id];

            return (
              <article
                key={order.id}
                data-testid={`admin-order-card-${order.id}`}
                className="p-5 rounded-2xl bg-white border border-[#1E120D]/12 shadow-sm space-y-4"
              >
                {/* Top Summary Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1E120D]/10 pb-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#7C4F2B]">
                        #{order.id}
                      </span>
                      {order.queuePosition !== null && (
                        <span className="px-2 py-0.5 rounded-md bg-[#140B08] text-[#D49B54] font-mono text-xs font-semibold">
                          Queue #{order.queuePosition} · {order.ordersAhead} ahead
                        </span>
                      )}
                      {order.queueNumber !== null && order.queuePosition === null && (
                        <span className="px-2 py-0.5 rounded-md bg-[#EFE5D8] text-[#5D4335] font-mono text-xs">
                          Token #{order.queueNumber}
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-lg font-semibold text-[#1E120D]">
                      {order.customerName}{' '}
                      <span className="font-mono text-sm font-normal text-[#5D4335]">
                        · {order.customerMobile}
                      </span>
                    </h3>

                    <p className="text-xs text-[#6B4E3D]">
                      {new Date(order.createdAt).toLocaleString('en-IN')} · Ref:{' '}
                      <span className="font-mono">{order.paymentRef}</span>
                      {order.utrReference && (
                        <>
                          {' '}
                          · Customer UTR:{' '}
                          <span className="font-mono font-semibold text-[#1E120D]">
                            {order.utrReference}
                          </span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="text-left sm:text-right space-y-1">
                    <p className="font-mono tabular-nums text-xl font-bold text-[#1E120D]">
                      {formatINR(order.grandTotal)}
                    </p>
                    <p className="text-xs">
                      Payment:{' '}
                      <strong className={isPaid ? 'text-emerald-800' : 'text-[#8A4B16]'}>
                        {order.paymentStatus}
                      </strong>
                    </p>
                    <p className="text-xs">
                      Status:{' '}
                      <strong
                        className={
                          isCancelled
                            ? 'text-red-700'
                            : order.orderStatus === 'Ready for Pickup' || isCompleted
                              ? 'text-emerald-800'
                              : 'text-[#1E120D]'
                        }
                      >
                        {order.orderStatus}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* Compact Items Preview */}
                <ul className="space-y-1 text-sm">
                  {order.items.map((item, idx) => (
                    <li key={idx} className="flex justify-between gap-2">
                      <span>
                        <strong>{item.quantity}x</strong> {item.productName} ({item.category})
                        {item.selectedAddOns.length > 0 && (
                          <span className="text-xs text-[#6B4E3D]">
                            {' '}
                            + {item.selectedAddOns.map((a) => a.name).join(', ')}
                          </span>
                        )}
                      </span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatINR(item.itemTotal)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.specialInstructions && (
                  <p className="text-xs text-[#5D4335] bg-[#FAF4EC] px-3 py-2 rounded-xl border border-[#1E120D]/8">
                    <strong>Notes:</strong> {order.specialInstructions}
                  </p>
                )}

                {/* 8 Queue & Order Action Controls */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#1E120D]/10">
                  <button
                    type="button"
                    onClick={() => toggleExpand(order.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1E120D]/20 text-xs font-medium hover:bg-[#EFE5D8] cursor-pointer"
                  >
                    {expanded ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{expanded ? 'Hide Order' : 'View Order'}</span>
                  </button>

                  {!isPaid && !isCancelled && (
                    <button
                      type="button"
                      disabled={busyKey === `${order.id}:verify_payment`}
                      onClick={() => runAction(order.id, 'verify_payment')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E120D] text-[#FAF4EC] text-xs font-semibold hover:bg-[#3A2218] disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Verify Payment</span>
                    </button>
                  )}

                  {!isCancelled && !isCompleted && (
                    <>
                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:accept_order`}
                        onClick={() => runAction(order.id, 'accept_order')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7C4F2B] text-white text-xs font-semibold hover:bg-[#613C1F] disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Accept Order</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:add_to_queue`}
                        onClick={() => runAction(order.id, 'add_to_queue')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1E120D]/20 text-xs font-semibold hover:bg-[#EFE5D8] disabled:opacity-50 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Add to Queue</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:start_preparing`}
                        onClick={() => runAction(order.id, 'start_preparing')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-800 text-white text-xs font-semibold hover:bg-amber-900 disabled:opacity-50 cursor-pointer"
                      >
                        <Flame className="w-3.5 h-3.5" />
                        <span>Start Preparing</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:mark_ready`}
                        onClick={() => runAction(order.id, 'mark_ready')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Mark as Ready</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:mark_completed`}
                        onClick={() => runAction(order.id, 'mark_completed')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-900/30 text-emerald-900 text-xs font-semibold hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
                      >
                        <span>Mark as Completed</span>
                      </button>

                      <button
                        type="button"
                        disabled={busyKey === `${order.id}:cancel_order`}
                        onClick={() => runAction(order.id, 'cancel_order')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 text-red-800 text-xs font-semibold hover:bg-red-50 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Cancel Order</span>
                      </button>
                    </>
                  )}
                </div>

                {/* WhatsApp Notification Controls */}
                <div className="pt-3 border-t border-[#1E120D]/10 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#4B3429]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#1E6B47]" />
                      <span>WhatsApp Updates</span>
                      <span className="font-normal text-[#6B4E3D]">
                        ({order.whatsappConsent ? 'Customer opted in' : 'No auto-consent'})
                      </span>
                    </div>

                    <a
                      href={trackingPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#7C4F2B] hover:underline"
                    >
                      <span>Open Customer Tracking Page</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {WHATSAPP_TEMPLATE_BUTTONS.map((btn) => (
                      <button
                        key={btn.key}
                        type="button"
                        disabled={busyKey === `${order.id}:wa:${btn.key}`}
                        onClick={() => runWhatsApp(order.id, btn.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FAF4EC] border border-[#1E120D]/15 text-[11px] font-medium text-[#1E120D] hover:bg-[#EFE5D8] disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3 h-3 text-[#1E6B47]" />
                        <span>Send {btn.label}</span>
                      </button>
                    ))}
                  </div>

                  {waFeedback && (
                    <div className="p-3 rounded-xl bg-[#FAF4EC] border border-[#1E120D]/12 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#4B3429]">{waFeedback.note}</span>
                      {waFeedback.status !== 'sent' && (
                        <a
                          href={waFeedback.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#1E6B47] text-white font-semibold hover:bg-[#175438]"
                        >
                          <span>Open WhatsApp Manual Send</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* Expanded Order Details & Notification Delivery Log */}
                {expanded && (
                  <div className="p-4 rounded-xl bg-[#FAF4EC] border border-[#1E120D]/10 space-y-3 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <p>
                        <strong>Order ID:</strong> <span className="font-mono">{order.id}</span>
                      </p>
                      <p>
                        <strong>Payment Ref:</strong>{' '}
                        <span className="font-mono">{order.paymentRef}</span>
                      </p>
                      <p>
                        <strong>Subtotal:</strong>{' '}
                        <span className="font-mono">{formatINR(order.subtotal)}</span>
                      </p>
                      <p>
                        <strong>Grand Total:</strong>{' '}
                        <span className="font-mono">{formatINR(order.grandTotal)}</span>
                      </p>
                      {order.paymentNote && (
                        <p className="sm:col-span-2">
                          <strong>Payment Note:</strong> {order.paymentNote}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-[#1E120D]/10">
                      <p className="font-semibold text-[#1E120D] mb-1.5">
                        WhatsApp Notification Log ({order.notificationLogs.length})
                      </p>
                      {order.notificationLogs.length === 0 ? (
                        <p className="text-[#6B4E3D]">No notifications triggered yet.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {order.notificationLogs.slice(0, 6).map((log) => (
                            <li
                              key={log.id}
                              className="p-2 rounded-lg bg-white border border-[#1E120D]/8"
                            >
                              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                                <span>{log.template}</span>
                                <span
                                  className={
                                    log.status === 'sent'
                                      ? 'text-emerald-800 font-semibold'
                                      : 'text-[#8A4B16]'
                                  }
                                >
                                  {log.status} ({log.channel})
                                </span>
                              </div>
                              {log.errorDetail && (
                                <p className="text-[11px] text-[#6B4E3D] mt-0.5">
                                  {log.errorDetail}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
