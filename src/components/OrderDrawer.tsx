import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import {
  CartItem,
  MenuItemDTO,
  OrderDTO,
  PortionType,
  StoreSettingsDTO,
} from '../types';
import { formatPortionLabel, formatRupees } from '../lib/format';
import { api, ApiError, CheckoutResponse } from '../lib/api';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: any) => void) => void;
    };
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (window.Razorpay) return true;
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface OrderDrawerProps {
  open: boolean;
  onClose: () => void;
  cartItems: CartItem[];
  menuItems: MenuItemDTO[];
  settings: StoreSettingsDTO;
  onUpdateQty: (menuItemId: number, portion: PortionType, delta: number) => void;
  onClearCart: () => void;
  onOrderPaid: (order: OrderDTO) => void;
}

export function OrderDrawer({
  open,
  onClose,
  cartItems,
  menuItems,
  settings,
  onUpdateQty,
  onClearCart,
  onOrderPaid,
}: OrderDrawerProps) {
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingOrder, setPendingOrder] = useState<OrderDTO | null>(null);
  const [sandboxCheckout, setSandboxCheckout] = useState<CheckoutResponse | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const menuById = new Map(menuItems.map((m) => [m.id, m]));

  const detailedLines = cartItems
    .map((ci) => {
      const item = menuById.get(ci.menuItemId);
      if (!item) return null;
      const unitPricePaise =
        ci.portion === 'half'
          ? item.halfPricePaise
          : ci.portion === 'full'
            ? item.fullPricePaise
            : item.singlePricePaise;
      if (unitPricePaise == null) return null;
      return {
        ...ci,
        item,
        unitPricePaise,
        lineTotalPaise: unitPricePaise * ci.quantity,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const totalPaise = detailedLines.reduce((acc, l) => acc + l.lineTotalPaise, 0);
  const hasOutOfStock = detailedLines.some((l) => !l.item.isAvailable);

  const launchGateway = async (checkoutResp: CheckoutResponse) => {
    setPendingOrder(checkoutResp.order);

    if (checkoutResp.checkout.mode === 'sandbox') {
      setSandboxCheckout(checkoutResp);
      return;
    }

    if (checkoutResp.checkout.mode === 'unconfigured') {
      setErrorMsg('Online payment gateway is not configured yet.');
      return;
    }

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setErrorMsg('Unable to load Razorpay Checkout. Check your internet connection and retry.');
      return;
    }

    const rzp = new window.Razorpay({
      key: checkoutResp.checkout.keyId,
      amount: checkoutResp.checkout.amountPaise,
      currency: checkoutResp.checkout.currency,
      name: 'HOT MESS',
      description: 'Late Night Pickup Order',
      order_id: checkoutResp.checkout.gatewayOrderId,
      prefill: {
        name: checkoutResp.order.customerName,
        contact: checkoutResp.order.customerPhone,
      },
      theme: {
        color: '#dc2626',
      },
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        setSubmitting(true);
        setErrorMsg(null);
        try {
          const verified = await api.verifyPayment({
            orderId: checkoutResp.order.id,
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          });
          onClearCart();
          setPendingOrder(null);
          onOrderPaid(verified.order);
        } catch (err) {
          if (err instanceof ApiError && (err.data as any)?.order) {
            setPendingOrder((err.data as any).order);
          }
          setErrorMsg(
            err instanceof Error ? err.message : 'Payment verification failed. You can retry below.'
          );
        } finally {
          setSubmitting(false);
        }
      },
      modal: {
        ondismiss: async () => {
          try {
            const cancelled = await api.markPaymentCancelled(
              checkoutResp.order.id,
              'Payment window closed before completion.'
            );
            setPendingOrder(cancelled.order);
          } catch {
            // ignore
          }
          setErrorMsg('Payment was cancelled. You can retry payment whenever ready.');
        },
      },
    });

    rzp.on('payment.failed', async (resp: any) => {
      const reason = resp?.error?.description || 'Payment failed at gateway.';
      try {
        const failed = await api.markPaymentCancelled(checkoutResp.order.id, reason);
        setPendingOrder(failed.order);
      } catch {
        // ignore
      }
      setErrorMsg(`${reason} Please retry payment.`);
    });

    rzp.open();
  };

  const handleSubmitCheckout = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!settings.acceptingOrders) {
      setErrorMsg('Kitchen is currently paused and not accepting new orders.');
      return;
    }
    if (detailedLines.length === 0) {
      setErrorMsg('Your order is empty.');
      return;
    }
    if (hasOutOfStock) {
      setErrorMsg('Remove out-of-stock items before checking out.');
      return;
    }

    setSubmitting(true);
    try {
      const resp = await api.startCheckout({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        items: detailedLines.map((l) => ({
          menuItemId: l.menuItemId,
          portion: l.portion,
          quantity: l.quantity,
        })),
      });
      await launchGateway(resp);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Checkout failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!pendingOrder) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const resp = await api.retryPayment(pendingOrder.id);
      await launchGateway(resp);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to retry payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxAction = async (outcome: 'captured' | 'failed' | 'mismatch') => {
    if (!sandboxCheckout) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.verifyPayment({
        orderId: sandboxCheckout.order.id,
        razorpayOrderId: sandboxCheckout.checkout.gatewayOrderId,
        sandboxOutcome: outcome,
      });
      setSandboxCheckout(null);
      setPendingOrder(null);
      onClearCart();
      onOrderPaid(res.order);
    } catch (err) {
      setSandboxCheckout(null);
      if (err instanceof ApiError && (err.data as any)?.order) {
        setPendingOrder((err.data as any).order);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Payment did not complete. Retry below.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Your HOT MESS Order"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-[#0b0b0f] shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="h-5 w-5 text-red-500" />
            <h2
              className="text-2xl font-bold tracking-wide text-white uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Your Order
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order drawer"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-600 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Sandbox Razorpay Modal when keys aren't configured in dev */}
          {sandboxCheckout && (
            <div className="rounded-xl border border-red-500/50 bg-[#140c0f] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-red-400">
                  Razorpay Test Mode (Local Sandbox)
                </span>
                <span className="font-mono tabular-nums text-sm font-bold text-white">
                  {formatRupees(sandboxCheckout.checkout.amountPaise)}
                </span>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Test server signature verification, capture validation, and retry flows locally. Set{' '}
                <code className="text-zinc-100">RAZORPAY_KEY_ID</code> &{' '}
                <code className="text-zinc-100">RAZORPAY_KEY_SECRET</code> to launch Razorpay
                Standard Checkout.
              </p>
              <div className="grid gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSandboxAction('captured')}
                  className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
                >
                  {submitting
                    ? 'Verifying...'
                    : `Complete Test Payment (${formatRupees(sandboxCheckout.checkout.amountPaise)})`}
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSandboxAction('failed')}
                    className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                  >
                    Simulate Failure
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSandboxAction('mismatch')}
                    className="rounded-lg border border-amber-700/60 bg-amber-950/40 px-3 py-2 text-xs font-medium text-amber-200 hover:bg-amber-900/40 cursor-pointer"
                  >
                    Simulate Mismatch
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Pending Payment Retry Banner */}
          {pendingOrder && pendingOrder.paymentStatus !== 'paid' && !sandboxCheckout && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs">
                  <p className="font-semibold text-amber-200">
                    {pendingOrder.paymentStatus === 'issue'
                      ? 'Payment verification issue — order not confirmed'
                      : 'Payment incomplete'}
                  </p>
                  <p className="text-zinc-300">
                    {pendingOrder.payment?.errorReason ||
                      'Your payment was not captured. No pickup order was sent to the kitchen.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleRetryPayment}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry Payment ({formatRupees(pendingOrder.totalPaise)})</span>
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-500/50 bg-red-950/40 px-3.5 py-3 text-xs text-red-200"
            >
              <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {detailedLines.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-400">
                <ShoppingBag className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-white">Your order is empty</p>
                <p className="text-xs text-zinc-400">
                  Add crispy chicken, rolls, fries, or tikka from the menu.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Itemized List */}
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-[#111116]">
                {detailedLines.map((line) => {
                  const portionLabel = formatPortionLabel(line.portion);
                  return (
                    <div key={line.key} className="flex items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-semibold text-white">
                            {line.item.name}
                          </p>
                          {!line.item.isAvailable && (
                            <span className="text-[11px] font-semibold text-red-400">
                              Out of stock
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-zinc-400">
                          {portionLabel ? `${portionLabel} · ` : ''}
                          <span className="font-mono tabular-nums">
                            {formatRupees(line.unitPricePaise)}
                          </span>{' '}
                          each
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="inline-flex items-center rounded-lg border border-zinc-700 bg-[#09090c]">
                          <button
                            type="button"
                            aria-label={`Decrease ${line.item.name}`}
                            onClick={() => onUpdateQty(line.menuItemId, line.portion, -1)}
                            className="flex h-8 w-8 items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                          >
                            {line.quantity === 1 ? (
                              <Trash2 className="h-3.5 w-3.5 text-zinc-400" />
                            ) : (
                              <Minus className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <span className="w-6 text-center font-mono tabular-nums text-xs font-bold text-white">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={!line.item.isAvailable}
                            aria-label={`Increase ${line.item.name}`}
                            onClick={() => onUpdateQty(line.menuItemId, line.portion, 1)}
                            className="flex h-8 w-8 items-center justify-center text-zinc-300 hover:text-white cursor-pointer disabled:opacity-40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <span className="w-14 text-right font-mono tabular-nums text-sm font-semibold text-white">
                          {formatRupees(line.lineTotalPaise)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Totals Summary */}
              <div className="rounded-xl border border-zinc-800/80 bg-[#111116] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>Order type</span>
                  <span className="font-medium text-zinc-200">Pickup only (Counter)</span>
                </div>
                <div className="flex items-center justify-between border-t border-zinc-800 pt-2.5 text-base font-bold text-white">
                  <span>Total</span>
                  <span className="font-mono tabular-nums text-red-400">
                    {formatRupees(totalPaise)}
                  </span>
                </div>
              </div>

              {/* Pickup Details Form (Name & Phone ONLY - No room number) */}
              <form id="checkout-form" onSubmit={handleSubmitCheckout} className="space-y-3.5">
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Pickup Details
                  </h3>
                  <p className="text-xs text-zinc-500">
                    Give your name and order number when collecting at the counter.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="student-name" className="block text-xs font-medium text-zinc-200">
                    Your Name
                  </label>
                  <input
                    id="student-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Aarav Sharma"
                    className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="student-phone" className="block text-xs font-medium text-zinc-200">
                    Phone Number
                  </label>
                  <input
                    id="student-phone"
                    type="tel"
                    required
                    inputMode="numeric"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile number"
                    className="w-full rounded-lg border border-zinc-700 bg-[#09090c] px-3.5 py-2.5 font-mono text-sm text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-red-500 focus:outline-none"
                  />
                </div>
              </form>
            </>
          )}
        </div>

        {/* Drawer Footer */}
        {detailedLines.length > 0 && (
          <div className="border-t border-zinc-800 bg-[#09090c] p-4 space-y-2.5">
            <button
              type="submit"
              form="checkout-form"
              disabled={submitting || !settings.acceptingOrders || hasOutOfStock}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-red-500 cursor-pointer disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed"
            >
              <Lock className="h-4 w-4" />
              <span>
                {!settings.acceptingOrders
                  ? 'Orders Currently Paused'
                  : hasOutOfStock
                    ? 'Remove Out-of-Stock Items'
                    : submitting
                      ? 'Preparing Razorpay...'
                      : `Pay ${formatRupees(totalPaise)} & Place Order`}
              </span>
              {!submitting && settings.acceptingOrders && !hasOutOfStock && (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
            <p className="text-center text-[11px] text-zinc-500">
              Secured by Razorpay Standard Checkout ·{' '}
              {settings.razorpayMode === 'sandbox' ? 'Test Mode Sandbox' : 'INR Prepaid Pickup'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
