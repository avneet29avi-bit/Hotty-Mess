import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Flame,
  FlaskConical,
  LogOut,
  Minus,
  PackageCheck,
  Plus,
  RefreshCw,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  OperatorDashboardDTO,
  OperatorUserDTO,
  OrderDTO,
  PortionType,
} from '../types';
import { api, ApiError } from '../lib/api';
import { formatPortionLabel, formatTimeShort } from '../lib/format';
import { OperatorAuthCard } from './OperatorAuthCard';
import { DishPrepIcon } from './DishPrepIcon';

interface PrepBatchGroup {
  key: string;
  menuItemId: number;
  itemName: string;
  categoryName: string;
  portion: PortionType;
  imageUrl: string | null;
  sortRank: number;
  neededTotal: number;
  madeTotal: number;
  remainingTotal: number;
  undoableReadyCount: number;
  ticketAllocations: Array<{
    orderId: string;
    orderNumber: number | null;
    customerName: string;
    remaining: number;
    made: number;
    total: number;
  }>;
}

interface PrepBoardProps {
  onOpenOrderQueue: () => void;
}

export function PrepBoard({ onOpenOrderQueue }: PrepBoardProps) {
  const [authLoading, setAuthLoading] = useState(true);
  const [operator, setOperator] = useState<OperatorUserDTO | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<OperatorDashboardDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyBatchKey, setBusyBatchKey] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [dummyBusy, setDummyBusy] = useState(false);
  const [recentCompletedAlerts, setRecentCompletedAlerts] = useState<OrderDTO[]>([]);
  const [lastActionNotice, setLastActionNotice] = useState<string | null>(null);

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
    setLoading(true);
    setError(null);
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
      setError(err instanceof Error ? err.message : 'Unable to load kitchen prep board.');
    } finally {
      setLoading(false);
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
      setRecentCompletedAlerts([]);
      setLastActionNotice(null);
    }
  };

  // Build batch prep cards grouped strictly by (menuItemId, portion) across open paid orders
  const { openOrders, readyOrders, prepGroups, totalRemainingUnits } = useMemo(() => {
    if (!dashboard) {
      return {
        openOrders: [] as OrderDTO[],
        readyOrders: [] as OrderDTO[],
        prepGroups: [] as PrepBatchGroup[],
        totalRemainingUnits: 0,
      };
    }

    const open = dashboard.orders
      .filter((o) => o.status === 'placed' || o.status === 'preparing')
      .sort((a, b) => a.placedAt.localeCompare(b.placedAt));

    const ready = dashboard.orders
      .filter((o) => o.status === 'ready_for_pickup')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const itemMetaById = new Map(
      dashboard.menuItems.map((m, idx) => [m.id, { imageUrl: m.imageUrl, rank: idx }])
    );

    const groupMap = new Map<string, PrepBatchGroup>();
    const portionRank = (p: PortionType) => (p === 'half' ? 0 : p === 'full' ? 1 : 2);

    for (const order of open) {
      for (const line of order.items) {
        const key = `${line.menuItemId}:${line.portion}`;
        const meta = itemMetaById.get(line.menuItemId);
        const existing = groupMap.get(key) || {
          key,
          menuItemId: line.menuItemId,
          itemName: line.itemName,
          categoryName: line.categoryName,
          portion: line.portion,
          imageUrl: meta?.imageUrl ?? null,
          sortRank: (meta?.rank ?? 999) * 10 + portionRank(line.portion),
          neededTotal: 0,
          madeTotal: 0,
          remainingTotal: 0,
          undoableReadyCount: 0,
          ticketAllocations: [],
        };

        const made = Math.min(line.quantity, Math.max(0, line.madeQuantity || 0));
        const rem = Math.max(0, line.quantity - made);

        existing.neededTotal += line.quantity;
        existing.madeTotal += made;
        existing.remainingTotal += rem;
        existing.ticketAllocations.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerName: order.customerName,
          remaining: rem,
          made,
          total: line.quantity,
        });

        groupMap.set(key, existing);
      }
    }

    // Track undoable counts for any item+portion in ready_for_pickup orders
    for (const order of ready) {
      for (const line of order.items) {
        const key = `${line.menuItemId}:${line.portion}`;
        const group = groupMap.get(key);
        if (group && line.madeQuantity > 0) {
          group.undoableReadyCount += line.madeQuantity;
        }
      }
    }

    const groups = Array.from(groupMap.values()).sort((a, b) => {
      // Active remaining items first, then menu order (Half before Full)
      if ((a.remainingTotal > 0) !== (b.remainingTotal > 0)) {
        return a.remainingTotal > 0 ? -1 : 1;
      }
      return a.sortRank - b.sortRank;
    });

    const totalRem = groups.reduce((acc, g) => acc + g.remainingTotal, 0);

    return {
      openOrders: open,
      readyOrders: ready,
      prepGroups: groups,
      totalRemainingUnits: totalRem,
    };
  }, [dashboard]);

  // Keep alert banner synchronized if an alerted order is collected or reopened
  const visibleCompletedAlerts = useMemo(() => {
    if (!dashboard) return [];
    const readyIds = new Set(readyOrders.map((o) => o.id));
    return recentCompletedAlerts
      .map((alerted) => readyOrders.find((o) => o.id === alerted.id) || alerted)
      .filter((o) => readyIds.has(o.id));
  }, [dashboard, readyOrders, recentCompletedAlerts]);

  const handleAdjustPrep = async (group: PrepBatchGroup, delta: 1 | -1) => {
    setBusyBatchKey(group.key);
    setError(null);
    try {
      const res = await api.adjustKitchenPrep({
        menuItemId: group.menuItemId,
        portion: group.portion,
        delta,
      });
      setDashboard(res.dashboard);

      const portionLabel = formatPortionLabel(group.portion);
      const itemLabel = portionLabel ? `${group.itemName} (${portionLabel})` : group.itemName;
      const ticketLabel = res.affectedOrderNumber ? `#${res.affectedOrderNumber}` : 'order';

      if (delta === 1) {
        setLastActionNotice(`Marked +1 ${itemLabel} made for ${ticketLabel}.`);
      } else {
        setLastActionNotice(`Undid 1 ${itemLabel} on ${ticketLabel}.`);
      }

      if (res.completedOrders.length > 0) {
        setRecentCompletedAlerts((prev) => {
          const existingIds = new Set(prev.map((o) => o.id));
          const merged = [...res.completedOrders.filter((o) => !existingIds.has(o.id)), ...prev];
          return merged.slice(0, 6);
        });
      }

      if (res.reopenedOrders.length > 0) {
        const reopenedIds = new Set(res.reopenedOrders.map((o) => o.id));
        setRecentCompletedAlerts((prev) => prev.filter((o) => !reopenedIds.has(o.id)));
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setOperator(null);
        setDashboard(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to update prep counter.');
    } finally {
      setBusyBatchKey(null);
    }
  };

  const handleMarkCollected = async (order: OrderDTO) => {
    setBusyOrderId(order.id);
    setError(null);
    try {
      await api.updateOrderStatus(order.id, 'collected');
      setRecentCompletedAlerts((prev) => prev.filter((o) => o.id !== order.id));
      setLastActionNotice(`Order #${order.orderNumber} marked as collected.`);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark order collected.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCreateDummyOrders = async (count: number) => {
    setDummyBusy(true);
    setError(null);
    try {
      const res = await api.createDummyPrepOrders(count);
      setDashboard(res.dashboard);
      const list = res.createdOrderNumbers.map((n) => `#${n}`).join(', ');
      setLastActionNotice(
        `Added ${res.createdOrderNumbers.length} test ${res.createdOrderNumbers.length === 1 ? 'order' : 'orders'} (${list}) to the Prep Board.`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setOperator(null);
        setDashboard(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to create test orders.');
    } finally {
      setDummyBusy(false);
    }
  };

  const handleClearDummyOrders = async () => {
    setDummyBusy(true);
    setError(null);
    try {
      const res = await api.clearDummyPrepOrders();
      setDashboard(res.dashboard);
      setRecentCompletedAlerts((prev) => prev.filter((o) => !o.isTestOrder));
      setLastActionNotice(
        res.deletedCount > 0
          ? `Cleared ${res.deletedCount} test ${res.deletedCount === 1 ? 'order' : 'orders'}.`
          : 'No test orders to clear.'
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setOperator(null);
        setDashboard(null);
        setAuthError('Session expired. Please sign in again.');
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to clear test orders.');
    } finally {
      setDummyBusy(false);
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
        subtitle="Sign in to open the Kitchen Prep Board, track cooked dishes, and trigger order pickup alerts."
        onAuthenticated={(op) => {
          setOperator(op);
          setNeedsSetup(false);
          setAuthError(null);
        }}
      />
    );
  }

  return (
    <section className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6">
      {/* Top Workspace Control Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#111116] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Operator: {operator.name}</span>
            <span aria-hidden="true">·</span>
            <span>{dashboard?.settings.hoursLabel || '10:30 PM–2:00 AM'}</span>
            {dashboard && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-zinc-200">
                  {totalRemainingUnits} to cook · {openOrders.length} open · {readyOrders.length} ready
                </span>
              </>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <ChefHat className="h-7 w-7 text-red-500 shrink-0" />
            <h1
              className="text-3xl font-extrabold tracking-wide text-white uppercase"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Kitchen Prep Board
            </h1>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={dummyBusy}
            onClick={() => handleCreateDummyOrders(1)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            <span>{dummyBusy ? 'Adding...' : '+1 Test Order'}</span>
          </button>

          <button
            type="button"
            disabled={dummyBusy}
            onClick={() => handleCreateDummyOrders(3)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 text-red-400" />
            <span>+3 Sample Orders</span>
          </button>

          {(dashboard?.summary.testOrderCount ?? 0) > 0 && (
            <button
              type="button"
              disabled={dummyBusy}
              onClick={handleClearDummyOrders}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-300 hover:border-red-500/60 hover:text-red-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear Test ({dashboard?.summary.testOrderCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenOrderQueue}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <ClipboardList className="h-4 w-4" />
            <span>Order Queue & Stock</span>
          </button>

          <button
            type="button"
            onClick={loadDashboard}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-300 hover:border-zinc-500 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* Auto-Completed Order Pickup Alert Banner */}
      {visibleCompletedAlerts.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-500/50 bg-emerald-950/35 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300">
                <BellRing className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base sm:text-lg font-bold text-white">
                  {visibleCompletedAlerts.length === 1
                    ? `Order #${visibleCompletedAlerts[0].orderNumber} is Ready for Pickup`
                    : `${visibleCompletedAlerts.length} Orders Ready for Pickup`}
                </h2>
                <p className="text-xs text-emerald-200/90">
                  All items for {visibleCompletedAlerts.length === 1 ? 'this ticket' : 'these tickets'} are made. Call the student to the counter.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setRecentCompletedAlerts([])}
              aria-label="Dismiss pickup alert"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-emerald-200/70 hover:bg-emerald-900/40 hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="divide-y divide-emerald-500/20 border-t border-emerald-500/25 pt-2">
            {visibleCompletedAlerts.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono tabular-nums text-xl font-extrabold text-white">
                      #{order.orderNumber}
                    </span>
                    <span className="text-sm font-semibold text-white">
                      {order.customerName}
                    </span>
                    <span className="font-mono tabular-nums text-xs text-emerald-200/80">
                      {order.customerPhone}
                    </span>
                  </div>
                  <p className="text-xs text-emerald-100/80 truncate">
                    {order.items
                      .map((it) => {
                        const p = formatPortionLabel(it.portion);
                        return `${it.quantity}× ${it.itemName}${p ? ` (${p})` : ''}`;
                      })
                      .join(' · ')}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busyOrderId === order.id}
                  onClick={() => handleMarkCollected(order)}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>{busyOrderId === order.id ? 'Updating...' : 'Mark Collected'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-950/30 p-4 text-sm text-red-200">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-900/40 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {lastActionNotice && !error && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#111116] px-4 py-2.5 text-xs text-zinc-300">
          <span className="inline-flex items-center gap-2">
            <Flame className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>{lastActionNotice}</span>
          </span>
          <button
            type="button"
            onClick={() => setLastActionNotice(null)}
            className="text-zinc-500 hover:text-zinc-200 cursor-pointer"
          >
            Clear
          </button>
        </div>
      )}

      {!dashboard ? (
        loading ? (
          <div className="rounded-xl border border-zinc-800 bg-[#111116] p-12 text-center text-sm text-zinc-400">
            Loading kitchen prep queue...
          </div>
        ) : null
      ) : (
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Primary Left Column: Big-Icon Dish & Portion Batch Grid */}
          <div className="space-y-4 lg:col-span-8">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Items to Make</h2>
              <span className="text-xs text-zinc-400 font-mono tabular-nums">
                {totalRemainingUnits === 0
                  ? 'All open items finished'
                  : `${totalRemainingUnits} ${totalRemainingUnits === 1 ? 'unit' : 'units'} remaining across ${openOrders.length} ${openOrders.length === 1 ? 'order' : 'orders'}`}
              </span>
            </div>

            {prepGroups.length === 0 ? (
              <div className="rounded-xl border border-zinc-800 bg-[#111116] p-12 text-center space-y-4">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-800 bg-[#09090c] text-emerald-400">
                  <UtensilsCrossed className="h-8 w-8" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h3 className="text-base font-bold text-white">
                    Kitchen queue is clear
                  </h3>
                  <p className="text-xs text-zinc-400 leading-relaxed">
                    When students place paid orders, every dish and Half/Full portion groups here automatically with big +1 Made buttons. Add sample orders below to test the workflow right away.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={dummyBusy}
                    onClick={() => handleCreateDummyOrders(3)}
                    className="inline-flex h-11 items-center gap-2 rounded-lg bg-red-600 px-4 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer disabled:opacity-50"
                  >
                    <FlaskConical className="h-4 w-4" />
                    <span>{dummyBusy ? 'Creating...' : 'Add 3 Sample Orders'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={dummyBusy}
                    onClick={() => handleCreateDummyOrders(1)}
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add 1 Test Order</span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenOrderQueue}
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 hover:border-zinc-500 hover:text-white cursor-pointer"
                  >
                    <ClipboardList className="h-4 w-4" />
                    <span>View Order Queue & Stock</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {prepGroups.map((group) => {
                  const portionLabel = formatPortionLabel(group.portion);
                  const isBusy = busyBatchKey === group.key;
                  const allMade = group.remainingTotal === 0;
                  const pct =
                    group.neededTotal > 0
                      ? Math.min(100, Math.round((group.madeTotal / group.neededTotal) * 100))
                      : 100;
                  const canUndo = group.madeTotal > 0 || group.undoableReadyCount > 0;

                  return (
                    <article
                      key={group.key}
                      className={`rounded-xl border p-5 space-y-4 transition-colors ${
                        allMade
                          ? 'border-emerald-500/40 bg-[#101613]'
                          : 'border-zinc-800 bg-[#111116]'
                      }`}
                    >
                      {/* Top Row: Big Icon + Dish Title + Explicit Half/Full Portion */}
                      <div className="flex items-start gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-[#09090c]">
                          <DishPrepIcon
                            categoryName={group.categoryName}
                            itemName={group.itemName}
                            className="h-12 w-12"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 text-xs text-zinc-400">
                            <span>{group.categoryName}</span>
                            {portionLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-bold uppercase tracking-wide ${
                                    group.portion === 'full'
                                      ? 'text-red-400'
                                      : 'text-amber-400'
                                  }`}
                                >
                                  {portionLabel} Portion
                                </span>
                              </>
                            )}
                          </div>

                          <h3 className="text-xl font-bold leading-tight text-white">
                            {group.itemName}
                          </h3>
                        </div>
                      </div>

                      {/* Middle Row: Big Tabular Remaining Count + Made/Total Progress */}
                      <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <div className="flex items-baseline gap-2">
                            <span
                              className={`font-mono tabular-nums text-4xl font-extrabold leading-none ${
                                allMade ? 'text-emerald-400' : 'text-white'
                              }`}
                            >
                              {group.remainingTotal}
                            </span>
                            <span className="text-xs font-medium text-zinc-400">
                              {allMade ? 'all made' : 'left to make'}
                            </span>
                          </div>

                          <span className="font-mono tabular-nums text-xs font-semibold text-zinc-300">
                            {group.madeTotal} / {group.neededTotal} made
                          </span>
                        </div>

                        <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                          <div
                            className={`h-full transition-all duration-200 ${
                              allMade ? 'bg-emerald-500' : 'bg-red-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        <p className="text-xs text-zinc-400 truncate">
                          Tickets:{' '}
                          {group.ticketAllocations
                            .map((t) => `#${t.orderNumber ?? '?'} (${t.made}/${t.total})`)
                            .join(' · ')}
                        </p>
                      </div>

                      {/* Bottom Row: Big +1 Made Button & -1 Undo */}
                      <div className="flex items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={isBusy || allMade}
                          onClick={() => handleAdjustPrep(group, 1)}
                          aria-label={`Mark one ${group.itemName}${portionLabel ? ` ${portionLabel}` : ''} made`}
                          className={`flex-1 inline-flex h-12 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${
                            allMade
                              ? 'border border-emerald-500/40 bg-emerald-950/40 text-emerald-300 opacity-85'
                              : 'bg-red-600 text-white hover:bg-red-500 disabled:opacity-50'
                          }`}
                        >
                          {allMade ? (
                            <>
                              <CheckCircle2 className="h-5 w-5" />
                              <span>Done for Open Orders</span>
                            </>
                          ) : (
                            <>
                              <Plus className="h-5 w-5" />
                              <span>
                                {isBusy
                                  ? 'Saving...'
                                  : `+1 Made${portionLabel ? ` (${portionLabel})` : ''}`}
                              </span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy || !canUndo}
                          onClick={() => handleAdjustPrep(group, -1)}
                          aria-label={`Undo one ${group.itemName}${portionLabel ? ` ${portionLabel}` : ''}`}
                          title="Undo 1 made"
                          className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-700 bg-[#09090c] text-zinc-300 hover:border-zinc-500 hover:text-white cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        >
                          <Minus className="h-4 w-4" />
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Ready for Pickup + Open Ticket Checklist */}
          <aside className="space-y-5 lg:col-span-4">
            {/* Ready for Pickup Panel */}
            <div className="rounded-xl border border-zinc-800 bg-[#111116] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <PackageCheck className="h-5 w-5 text-emerald-400 shrink-0" />
                  <h2 className="text-base font-bold text-white">Ready for Pickup</h2>
                </div>
                <span className="font-mono tabular-nums text-xs font-semibold text-emerald-400">
                  {readyOrders.length} waiting
                </span>
              </div>

              {readyOrders.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-400">
                  Completed orders appear here automatically as soon as their last item is marked made.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80">
                  {readyOrders.map((order) => {
                    const busy = busyOrderId === order.id;
                    return (
                      <div key={order.id} className="py-3 first:pt-1 last:pb-1 space-y-2.5">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span className="font-mono tabular-nums text-xl font-extrabold text-white">
                              #{order.orderNumber}
                            </span>
                            <span className="truncate text-sm font-semibold text-white">
                              {order.customerName}
                            </span>
                          </div>
                          <span className="font-mono tabular-nums text-xs text-zinc-400 shrink-0">
                            {formatTimeShort(order.placedAt)}
                          </span>
                        </div>

                        <p className="text-xs text-zinc-400 leading-relaxed">
                          {order.items
                            .map((it) => {
                              const p = formatPortionLabel(it.portion);
                              return `${it.quantity}× ${it.itemName}${p ? ` (${p})` : ''}`;
                            })
                            .join(' · ')}
                        </p>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleMarkCollected(order)}
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>{busy ? 'Updating...' : 'Mark Collected'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Open Ticket Item Progress Breakdown */}
            <div className="rounded-xl border border-zinc-800 bg-[#111116] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                <h2 className="text-base font-bold text-white">Open Tickets (Oldest First)</h2>
                <span className="font-mono tabular-nums text-xs text-zinc-400">
                  {openOrders.length}
                </span>
              </div>

              {openOrders.length === 0 ? (
                <p className="py-4 text-center text-xs text-zinc-400">
                  No open customer tickets right now.
                </p>
              ) : (
                <div className="divide-y divide-zinc-800/80">
                  {openOrders.map((order) => (
                    <div key={order.id} className="py-3 first:pt-1 last:pb-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="font-mono tabular-nums text-base font-bold text-white">
                            #{order.orderNumber}
                          </span>
                          <span className="truncate text-xs font-medium text-zinc-200">
                            {order.customerName}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            order.status === 'preparing' ? 'text-amber-400' : 'text-zinc-400'
                          }`}
                        >
                          {order.status === 'preparing' ? 'Preparing' : 'Placed'}
                        </span>
                      </div>

                      <ul className="space-y-1 text-xs">
                        {order.items.map((line) => {
                          const p = formatPortionLabel(line.portion);
                          const done = line.madeQuantity >= line.quantity;
                          return (
                            <li
                              key={line.id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span
                                className={`truncate ${
                                  done ? 'text-emerald-300 line-through' : 'text-zinc-300'
                                }`}
                              >
                                {line.itemName}
                                {p ? ` (${p})` : ''}
                              </span>
                              <span
                                className={`font-mono tabular-nums shrink-0 font-semibold ${
                                  done ? 'text-emerald-400' : 'text-zinc-200'
                                }`}
                              >
                                {line.madeQuantity}/{line.quantity}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
