import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  RefreshCw,
  Search,
} from 'lucide-react';
import { OrderDTO } from '../types';
import { api, ApiError } from '../lib/api';
import {
  formatOrderStatusLabel,
  formatPortionLabel,
  formatRupees,
  formatTimeShort,
} from '../lib/format';
import { OrderStatusBar } from './OrderStatusBar';

interface OrderTrackerProps {
  initialOrder: OrderDTO | null;
  onBackToMenu: () => void;
  onOrderUpdated: (order: OrderDTO) => void;
}

export function OrderTracker({
  initialOrder,
  onBackToMenu,
  onOrderUpdated,
}: OrderTrackerProps) {
  const [selectedOrder, setSelectedOrder] = useState<OrderDTO | null>(initialOrder);
  const [recentOrders, setRecentOrders] = useState<OrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [lookupNumber, setLookupNumber] = useState('');
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    if (initialOrder) {
      setSelectedOrder(initialOrder);
    }
  }, [initialOrder]);

  const fetchMyOrders = async () => {
    setErrorMsg(null);
    try {
      const res = await api.getMyOrders();
      setRecentOrders(res.orders);
      if (!selectedOrder && res.orders.length > 0) {
        const firstPaid = res.orders.find((o) => o.paymentStatus === 'paid') || res.orders[0];
        setSelectedOrder(firstPaid);
      } else if (selectedOrder) {
        const refreshed = res.orders.find((o) => o.id === selectedOrder.id);
        if (refreshed) {
          setSelectedOrder(refreshed);
          onOrderUpdated(refreshed);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load your orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll active order every 5 seconds
  useEffect(() => {
    if (!selectedOrder) return;
    if (selectedOrder.paymentStatus === 'paid' && selectedOrder.status === 'collected') {
      return;
    }

    const timer = setInterval(async () => {
      try {
        const res = await api.getOrder(selectedOrder.id);
        setSelectedOrder(res.order);
        onOrderUpdated(res.order);
        setRecentOrders((prev) =>
          prev.map((o) => (o.id === res.order.id ? res.order : o))
        );
      } catch {
        // silent background poll failure
      }
    }, 5000);

    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrder?.id, selectedOrder?.status, selectedOrder?.paymentStatus]);

  const handleLookup = async (e: FormEvent) => {
    e.preventDefault();
    setLookupError(null);
    const num = Number.parseInt(lookupNumber.replace(/\D/g, ''), 10);
    if (!Number.isInteger(num) || num <= 0) {
      setLookupError('Enter a valid numeric order number.');
      return;
    }
    setLookupLoading(true);
    try {
      const res = await api.lookupOrder(num, lookupPhone.trim());
      setSelectedOrder(res.order);
      onOrderUpdated(res.order);
      setRecentOrders((prev) => {
        const exists = prev.some((o) => o.id === res.order.id);
        return exists ? prev.map((o) => (o.id === res.order.id ? res.order : o)) : [res.order, ...prev];
      });
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : 'Order not found.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleRetrySandboxOrGateway = async (order: OrderDTO) => {
    setRetrying(true);
    setErrorMsg(null);
    try {
      const resp = await api.retryPayment(order.id);
      if (resp.checkout.mode === 'sandbox') {
        const verified = await api.verifyPayment({
          orderId: resp.order.id,
          razorpayOrderId: resp.checkout.gatewayOrderId,
          sandboxOutcome: 'captured',
        });
        setSelectedOrder(verified.order);
        onOrderUpdated(verified.order);
        await fetchMyOrders();
      } else {
        setErrorMsg('Open your order from the menu checkout to complete Razorpay payment.');
      }
    } catch (err) {
      if (err instanceof ApiError && (err.data as any)?.order) {
        setSelectedOrder((err.data as any).order);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Retry failed.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <section className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1
            className="text-3xl sm:text-4xl font-extrabold tracking-wide text-white uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Track Your Pickup Order
          </h1>
          <p className="text-sm text-zinc-400">
            Live kitchen status updates automatically. Show your name and order number at the counter.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToMenu}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Menu</span>
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={fetchMyOrders}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-900/40 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Selected Order Detail Card */}
      {selectedOrder && (
        <div className="rounded-xl border border-zinc-800 bg-[#111116] p-5 sm:p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-800/80 pb-5">
            <div className="space-y-1">
              <div className="flex items-center gap-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Pickup Order
                </span>
                {selectedOrder.paymentStatus === 'paid' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Paid via Razorpay
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {selectedOrder.paymentStatus === 'issue'
                      ? 'Payment issue'
                      : 'Payment incomplete'}
                  </span>
                )}
              </div>

              <div className="flex items-baseline gap-3">
                <h2
                  className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white font-mono tabular-nums"
                >
                  {selectedOrder.orderNumber != null
                    ? `#${selectedOrder.orderNumber}`
                    : 'Unconfirmed'}
                </h2>
                <span className="text-base font-medium text-zinc-300">
                  for <strong className="text-white">{selectedOrder.customerName}</strong>
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Placed at {formatTimeShort(selectedOrder.placedAt)} · Phone{' '}
                <span className="font-mono tabular-nums text-zinc-300">
                  {selectedOrder.customerPhone}
                </span>
              </p>
            </div>

            <div className="text-right space-y-1">
              <span className="block text-xs text-zinc-400">Order Total</span>
              <span className="font-mono tabular-nums text-2xl font-bold text-red-400">
                {formatRupees(selectedOrder.totalPaise)}
              </span>
            </div>
          </div>

          {/* Status Bar or Payment Retry */}
          {selectedOrder.paymentStatus === 'paid' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-300">
                  Current status:{' '}
                  <span className="text-white">{formatOrderStatusLabel(selectedOrder.status)}</span>
                </span>
                {selectedOrder.status === 'ready_for_pickup' && (
                  <span className="font-semibold text-red-400">
                    Counter ready — give name & #{selectedOrder.orderNumber}
                  </span>
                )}
              </div>
              <OrderStatusBar status={selectedOrder.status} />
            </div>
          ) : (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs">
                <p className="font-semibold text-amber-200">
                  {selectedOrder.paymentStatus === 'issue'
                    ? 'Payment verification issue'
                    : 'Payment not completed'}
                </p>
                <p className="text-zinc-300">
                  {selectedOrder.payment?.errorReason ||
                    'Only verified captured payments receive a pickup number and enter the kitchen queue.'}
                </p>
              </div>
              <button
                type="button"
                disabled={retrying}
                onClick={() => handleRetrySandboxOrGateway(selectedOrder)}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{retrying ? 'Retrying...' : 'Retry Payment'}</span>
              </button>
            </div>
          )}

          {/* Itemized Receipt */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Items in Order
            </h3>
            <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800/80 bg-[#09090c]">
              {selectedOrder.items.map((item) => {
                const portion = formatPortionLabel(item.portion);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between px-4 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono tabular-nums text-xs font-bold text-red-400">
                        {item.quantity}×
                      </span>
                      <span className="font-medium text-white">{item.itemName}</span>
                      {portion && (
                        <span className="text-xs text-zinc-400">({portion})</span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-zinc-200">
                      {formatRupees(item.lineTotalPaise)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Lookup by Order # + Phone */}
      <div className="grid gap-6 md:grid-cols-2">
        <form
          onSubmit={handleLookup}
          className="rounded-xl border border-zinc-800/90 bg-[#111116] p-5 space-y-4"
        >
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-white">Find an Order</h3>
            <p className="text-xs text-zinc-400">
              Enter your sequential order number and checkout phone number.
            </p>
          </div>
          {lookupError && (
            <p className="text-xs font-medium text-red-400">{lookupError}</p>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="lookup-num" className="block text-xs text-zinc-400">
                Order Number
              </label>
              <input
                id="lookup-num"
                type="text"
                inputMode="numeric"
                required
                value={lookupNumber}
                onChange={(e) => setLookupNumber(e.target.value)}
                placeholder="e.g. 101"
                className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3 py-2 font-mono text-sm text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="lookup-phone" className="block text-xs text-zinc-400">
                Phone Number
              </label>
              <input
                id="lookup-phone"
                type="tel"
                inputMode="numeric"
                required
                value={lookupPhone}
                onChange={(e) => setLookupPhone(e.target.value)}
                placeholder="10-digit mobile"
                className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3 py-2 font-mono text-sm text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={lookupLoading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-zinc-800 px-4 py-2.5 text-xs font-semibold text-white hover:bg-zinc-700 cursor-pointer disabled:opacity-50"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{lookupLoading ? 'Searching...' : 'Look Up Order'}</span>
          </button>
        </form>

        {/* Recent Session Orders */}
        <div className="rounded-xl border border-zinc-800/90 bg-[#111116] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-white">Your Recent Orders</h3>
            <button
              type="button"
              onClick={fetchMyOrders}
              className="text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
            >
              Refresh
            </button>
          </div>
          {loading ? (
            <p className="text-xs text-zinc-400 py-4">Loading recent orders...</p>
          ) : recentOrders.length === 0 ? (
            <p className="text-xs text-zinc-400 py-4">
              No orders placed in this browser session yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800/80">
              {recentOrders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedOrder(o)}
                  className={`flex w-full items-center justify-between py-2.5 px-2 rounded-md text-left transition-colors cursor-pointer ${
                    selectedOrder?.id === o.id
                      ? 'bg-red-950/30 text-white'
                      : 'hover:bg-zinc-900 text-zinc-300'
                  }`}
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span className="font-mono tabular-nums text-white">
                        {o.orderNumber != null ? `#${o.orderNumber}` : 'Unpaid'}
                      </span>
                      <span className="text-xs text-zinc-400">
                        · {o.paymentStatus === 'paid' ? formatOrderStatusLabel(o.status) : o.paymentStatus}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500">
                      {o.items.length} item{o.items.length === 1 ? '' : 's'} · {formatTimeShort(o.placedAt)}
                    </p>
                  </div>
                  <span className="font-mono tabular-nums text-sm font-semibold text-red-400">
                    {formatRupees(o.totalPaise)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
