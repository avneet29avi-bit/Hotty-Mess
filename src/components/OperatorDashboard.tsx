import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  LogOut,
  Power,
  RefreshCw,
} from 'lucide-react';
import {
  OperatorDashboardDTO,
  OperatorUserDTO,
  OrderDTO,
  OrderStatus,
} from '../types';
import { api, ApiError } from '../lib/api';
import {
  formatOrderStatusLabel,
  formatPortionLabel,
  formatRupees,
  formatTimeShort,
} from '../lib/format';
import { OperatorAuthCard } from './OperatorAuthCard';

type OrderFilterTab = 'open' | 'ready_for_pickup' | 'collected' | 'all';

const STATUS_SEQUENCE: OrderStatus[] = [
  'placed',
  'preparing',
  'ready_for_pickup',
  'collected',
];

function getNextStatusAction(status: OrderStatus): {
  next: OrderStatus;
  label: string;
} | null {
  switch (status) {
    case 'placed':
      return { next: 'preparing', label: 'Start Preparing' };
    case 'preparing':
      return { next: 'ready_for_pickup', label: 'Mark Ready for Pickup' };
    case 'ready_for_pickup':
      return { next: 'collected', label: 'Mark Collected' };
    case 'collected':
      return null;
  }
}

interface OperatorDashboardProps {
  onSettingsOrMenuChanged: () => void;
  onOpenPrepBoard?: () => void;
}

export function OperatorDashboard({
  onSettingsOrMenuChanged,
  onOpenPrepBoard,
}: OperatorDashboardProps) {
  const [authLoading, setAuthLoading] = useState(true);
  const [operator, setOperator] = useState<OperatorUserDTO | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dashboard state
  const [dashboard, setDashboard] = useState<OperatorDashboardDTO | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<OrderFilterTab>('open');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [togglingStore, setTogglingStore] = useState(false);

  const loadAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const status = await api.getOperatorAuthStatus();
      setOperator(status.operator);
      setNeedsSetup(status.needsSetup);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to check operator session.');
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    setDashError(null);
    try {
      const data = await api.getOperatorDashboard();
      setDashboard(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setOperator(null);
        setDashboard(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      setDashError(err instanceof Error ? err.message : 'Unable to load operator dashboard.');
    } finally {
      setDashLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (!operator) return;
    loadDashboard();
    const interval = setInterval(() => {
      api
        .getOperatorDashboard()
        .then((data) => setDashboard(data))
        .catch(() => undefined);
    }, 8000);
    return () => clearInterval(interval);
  }, [operator, loadDashboard]);

  const handleLogout = async () => {
    try {
      await api.logoutOperator();
    } finally {
      setOperator(null);
      setDashboard(null);
    }
  };

  const handleToggleAcceptingOrders = async () => {
    if (!dashboard) return;
    setTogglingStore(true);
    setDashError(null);
    try {
      const res = await api.updateAcceptingOrders(!dashboard.settings.acceptingOrders);
      setDashboard((prev) => (prev ? { ...prev, settings: res.settings } : prev));
      onSettingsOrMenuChanged();
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Failed to toggle order acceptance.');
    } finally {
      setTogglingStore(false);
    }
  };

  const handleStatusChange = async (order: OrderDTO, newStatus: OrderStatus) => {
    setBusyOrderId(order.id);
    setDashError(null);
    try {
      const res = await api.updateOrderStatus(order.id, newStatus);
      setDashboard((prev) => {
        if (!prev) return prev;
        const orders = prev.orders.map((o) => (o.id === res.order.id ? res.order : o));
        let openCount = 0;
        let readyCount = 0;
        let collectedCount = 0;
        for (const o of orders) {
          if (o.status === 'placed' || o.status === 'preparing') openCount += 1;
          else if (o.status === 'ready_for_pickup') readyCount += 1;
          else if (o.status === 'collected') collectedCount += 1;
        }
        return {
          ...prev,
          orders,
          summary: {
            ...prev.summary,
            openCount,
            readyCount,
            collectedCount,
          },
        };
      });
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Failed to update order status.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleToggleItemAvailability = async (itemId: number, nextAvailable: boolean) => {
    setBusyItemId(itemId);
    setDashError(null);
    try {
      const res = await api.updateItemAvailability(itemId, nextAvailable);
      setDashboard((prev) => {
        if (!prev || !res.item) return prev;
        return {
          ...prev,
          menuItems: prev.menuItems.map((m) => (m.id === itemId ? res.item : m)),
        };
      });
      onSettingsOrMenuChanged();
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Failed to update item availability.');
    } finally {
      setBusyItemId(null);
    }
  };

  if (authLoading) {
    return (
      <section className="mx-auto max-w-md px-4 py-16 text-center space-y-3">
        <p className="text-sm text-zinc-400">Checking operator access...</p>
      </section>
    );
  }

  if (!operator) {
    return (
      <OperatorAuthCard
        needsSetup={needsSetup}
        authError={authError}
        onAuthenticated={(op) => {
          setOperator(op);
          setNeedsSetup(false);
          setAuthError(null);
        }}
      />
    );
  }

  const filteredOrders =
    dashboard?.orders.filter((o) => {
      if (activeTab === 'open') return o.status === 'placed' || o.status === 'preparing';
      if (activeTab === 'ready_for_pickup') return o.status === 'ready_for_pickup';
      if (activeTab === 'collected') return o.status === 'collected';
      return true;
    }) ?? [];

  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      {/* Prominent Top Operator Control Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#111116] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span>Operator: {operator.name}</span>
            <span aria-hidden="true">·</span>
            <span>{dashboard?.settings.hoursLabel || '10:30 PM–2:00 AM'}</span>
          </div>
          <h1
            className="text-3xl font-extrabold tracking-wide text-white uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Kitchen Order Queue
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Prominent Accept New Orders Toggle */}
          {dashboard && (
            <button
              type="button"
              disabled={togglingStore}
              onClick={handleToggleAcceptingOrders}
              aria-pressed={dashboard.settings.acceptingOrders}
              className={`inline-flex items-center gap-3 rounded-lg border px-4 py-2.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                dashboard.settings.acceptingOrders
                  ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200 hover:bg-emerald-900/40'
                  : 'border-red-500/50 bg-red-950/40 text-red-200 hover:bg-red-900/40'
              }`}
            >
              <Power className="h-4 w-4 shrink-0" />
              <span>
                Accept new orders:{' '}
                <strong className="text-white">
                  {dashboard.settings.acceptingOrders ? 'Open' : 'Paused'}
                </strong>
              </span>
            </button>
          )}

          {onOpenPrepBoard && (
            <button
              type="button"
              onClick={onOpenPrepBoard}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer"
            >
              <ChefHat className="h-3.5 w-3.5 text-red-400" />
              <span>Prep Board</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadDashboard}
            disabled={dashLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${dashLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {dashError && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
          <span>{dashError}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-900/40 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {!dashboard ? (
        dashLoading ? (
          <div className="rounded-xl border border-zinc-800 bg-[#111116] p-10 text-center text-sm text-zinc-400">
            Loading kitchen dashboard...
          </div>
        ) : null
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Primary Left Column: Order Queue (8 cols) */}
          <div className="space-y-4 lg:col-span-8">
            {/* Order Group Tabs */}
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#111116] p-1.5">
              {(
                [
                  { id: 'open', label: 'Open orders', count: dashboard.summary.openCount },
                  {
                    id: 'ready_for_pickup',
                    label: 'Ready for pickup',
                    count: dashboard.summary.readyCount,
                  },
                  {
                    id: 'collected',
                    label: 'Collected',
                    count: dashboard.summary.collectedCount,
                  },
                  {
                    id: 'all',
                    label: 'All orders',
                    count: dashboard.summary.totalPaidOrders,
                  },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex-1 min-w-[120px] inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-red-600 text-white'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-white'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono tabular-nums text-xs ${
                        active ? 'text-red-100' : 'text-zinc-500'
                      }`}
                    >
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Order Cards */}
            {filteredOrders.length === 0 ? (
              <div className="rounded-xl border border-zinc-800/80 bg-[#111116] p-10 text-center space-y-1">
                <p className="text-sm font-semibold text-white">No orders in this group</p>
                <p className="text-xs text-zinc-400">
                  Verified prepaid orders appear here automatically as students check out.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((order) => {
                  const nextAction = getNextStatusAction(order.status);
                  const isBusy = busyOrderId === order.id;

                  return (
                    <article
                      key={order.id}
                      className="rounded-xl border border-zinc-800 bg-[#111116] p-4 sm:p-5 space-y-4"
                    >
                      {/* Top Row: Order #, Customer, Total, Payment */}
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-mono tabular-nums text-2xl font-extrabold text-white">
                              #{order.orderNumber}
                            </span>
                            <span className="text-base font-semibold text-white">
                              {order.customerName}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-zinc-400">
                              {order.customerPhone}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs text-zinc-400">
                            <span>{formatTimeShort(order.placedAt)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Paid (Razorpay)
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-zinc-200">
                              {formatOrderStatusLabel(order.status)}
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <span className="font-mono tabular-nums text-xl font-bold text-red-400">
                            {formatRupees(order.totalPaise)}
                          </span>
                        </div>
                      </div>

                      {/* Items List */}
                      <ul className="space-y-1.5 text-sm">
                        {order.items.map((item) => {
                          const portion = formatPortionLabel(item.portion);
                          return (
                            <li
                              key={item.id}
                              className="flex items-center justify-between text-zinc-200"
                            >
                              <span>
                                <strong className="font-mono tabular-nums text-red-400 mr-2">
                                  {item.quantity}×
                                </strong>
                                <span className="font-medium text-white">{item.itemName}</span>
                                {portion && (
                                  <span className="ml-1.5 text-xs text-zinc-400">({portion})</span>
                                )}
                              </span>
                              <span className="font-mono tabular-nums text-xs text-zinc-400">
                                {formatRupees(item.lineTotalPaise)}
                              </span>
                            </li>
                          );
                        })}
                      </ul>

                      {/* Status Progression Controls */}
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#09090c] p-1 border border-zinc-800/80">
                          {STATUS_SEQUENCE.map((st) => {
                            const active = order.status === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={isBusy || active}
                                onClick={() => handleStatusChange(order, st)}
                                className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:cursor-default ${
                                  active
                                    ? 'bg-red-600 text-white'
                                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                                }`}
                              >
                                {formatOrderStatusLabel(st)}
                              </button>
                            );
                          })}
                        </div>

                        {nextAction && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleStatusChange(order, nextAction.next)}
                            className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            {isBusy ? 'Updating...' : nextAction.label}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Secondary Summary Footer */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800/70 bg-[#0d0d11] px-4 py-3 text-xs text-zinc-400">
              <span>
                Paid orders today:{' '}
                <strong className="font-mono tabular-nums text-zinc-200">
                  {dashboard.summary.totalPaidOrders}
                </strong>
              </span>
              <span>
                Collected revenue:{' '}
                <strong className="font-mono tabular-nums text-zinc-200">
                  {formatRupees(dashboard.summary.totalRevenuePaise)}
                </strong>
              </span>
            </div>
          </div>

          {/* Right Column: Menu Availability Toggle Panel (4 cols) */}
          <aside className="space-y-4 lg:col-span-4">
            <div className="rounded-xl border border-zinc-800 bg-[#111116] p-4 space-y-4">
              <div className="space-y-1 border-b border-zinc-800 pb-3">
                <h2 className="text-base font-bold text-white">Menu Stock Availability</h2>
                <p className="text-xs text-zinc-400">
                  Changes immediately update what students can order.
                </p>
              </div>

              <div className="space-y-5">
                {dashboard.categories.map((cat) => {
                  const catItems = dashboard.menuItems.filter(
                    (m) => m.categoryId === cat.id
                  );
                  return (
                    <div key={cat.id} className="space-y-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                        {cat.name}
                      </h3>
                      <div className="space-y-2">
                        {catItems.map((item) => {
                          const busy = busyItemId === item.id;
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-[#09090c] px-3 py-2.5"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-white">
                                  {item.name}
                                </p>
                                <p className="text-[11px] font-mono tabular-nums text-zinc-500">
                                  {item.hasPortions
                                    ? `${formatRupees(item.halfPricePaise || 0)} / ${formatRupees(item.fullPricePaise || 0)}`
                                    : formatRupees(item.singlePricePaise || 0)}
                                </p>
                              </div>

                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  handleToggleItemAvailability(item.id, !item.isAvailable)
                                }
                                className={`shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                                  item.isAvailable
                                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-600/40 hover:bg-emerald-900/50'
                                    : 'bg-red-950/60 text-red-300 border border-red-600/40 hover:bg-red-900/50'
                                }`}
                              >
                                {busy
                                  ? '...'
                                  : item.isAvailable
                                    ? 'In stock'
                                    : 'Out of stock'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
