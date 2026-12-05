import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, ShoppingBag } from 'lucide-react';
import {
  CartItem,
  CategoryDTO,
  MenuItemDTO,
  OrderDTO,
  PortionType,
  StoreSettingsDTO,
} from './types';
import { api } from './lib/api';
import { formatRupees } from './lib/format';
import { AppView, Header } from './components/Header';
import { MenuPage } from './components/MenuPage';
import { OrderDrawer } from './components/OrderDrawer';
import { OrderTracker } from './components/OrderTracker';
import { OperatorDashboard } from './components/OperatorDashboard';
import { PrepBoard } from './components/PrepBoard';
import { FlameMark } from './components/FlameMark';

export default function App() {
  const [view, setView] = useState<AppView>('menu');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [categories, setCategories] = useState<CategoryDTO[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [settings, setSettings] = useState<StoreSettingsDTO>({
    acceptingOrders: true,
    hoursLabel: '10:30 PM–2:00 AM',
    pickupOnly: true,
    razorpayMode: 'sandbox',
  });

  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<OrderDTO | null>(null);

  const fetchMenu = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getMenu();
      setCategories(data.categories);
      setMenuItems(data.items);
      setSettings(data.settings);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Could not reach HOT MESS kitchen server. Please retry.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMenu(true);
    const interval = setInterval(() => {
      api
        .getMenu()
        .then((data) => {
          setCategories(data.categories);
          setMenuItems(data.items);
          setSettings(data.settings);
        })
        .catch(() => undefined);
    }, 15000);
    return () => clearInterval(interval);
  }, [fetchMenu]);

  const handleAddToCart = (item: MenuItemDTO, portion: PortionType) => {
    const key = `${item.id}:${portion}`;
    setCartItems((prev) => {
      const existing = prev.find((c) => c.key === key);
      if (existing) {
        return prev.map((c) =>
          c.key === key ? { ...c, quantity: Math.min(25, c.quantity + 1) } : c
        );
      }
      return [...prev, { key, menuItemId: item.id, portion, quantity: 1 }];
    });
  };

  const handleUpdateQtyByIds = (
    menuItemId: number,
    portion: PortionType,
    delta: number
  ) => {
    const key = `${menuItemId}:${portion}`;
    setCartItems((prev) =>
      prev
        .map((c) =>
          c.key === key
            ? { ...c, quantity: Math.min(25, c.quantity + delta) }
            : c
        )
        .filter((c) => c.quantity > 0)
    );
  };

  const handleUpdateMenuQty = (
    item: MenuItemDTO,
    portion: PortionType,
    delta: number
  ) => {
    handleUpdateQtyByIds(item.id, portion, delta);
  };

  const { cartCount, cartTotalPaise } = useMemo(() => {
    const byId = new Map(menuItems.map((m) => [m.id, m]));
    let count = 0;
    let total = 0;
    for (const c of cartItems) {
      const item = byId.get(c.menuItemId);
      if (!item) continue;
      const price =
        c.portion === 'half'
          ? item.halfPricePaise
          : c.portion === 'full'
            ? item.fullPricePaise
            : item.singlePricePaise;
      if (price == null) continue;
      count += c.quantity;
      total += price * c.quantity;
    }
    return { cartCount: count, cartTotalPaise: total };
  }, [cartItems, menuItems]);

  const handleOrderPaid = (order: OrderDTO) => {
    setCartOpen(false);
    setActiveOrder(order);
    setView('track');
  };

  return (
    <div className="min-h-screen bg-[#070709] text-zinc-100 flex flex-col">
      <Header
        activeView={view}
        onNavigate={(next) => {
          setView(next);
          if (next === 'menu') {
            fetchMenu(false);
          }
        }}
        cartCount={cartCount}
        cartTotalPaise={cartTotalPaise}
        onOpenCart={() => setCartOpen(true)}
      />

      <div className="flex-1">
        {view === 'prep' ? (
          <PrepBoard onOpenOrderQueue={() => setView('operator')} />
        ) : view === 'operator' ? (
          <OperatorDashboard
            onSettingsOrMenuChanged={() => fetchMenu(false)}
            onOpenPrepBoard={() => setView('prep')}
          />
        ) : view === 'track' ? (
          <OrderTracker
            initialOrder={activeOrder}
            onBackToMenu={() => setView('menu')}
            onOrderUpdated={(updated) => setActiveOrder(updated)}
          />
        ) : loading ? (
          <div className="mx-auto flex max-w-md flex-col items-center justify-center px-4 py-24 text-center space-y-4">
            <FlameMark className="h-8 w-8 animate-pulse" />
            <p className="text-sm font-medium text-zinc-300">Loading HOT MESS menu...</p>
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-md px-4 py-20">
            <div className="rounded-xl border border-red-500/40 bg-[#111116] p-6 text-center space-y-4">
              <AlertTriangle className="mx-auto h-7 w-7 text-red-400" />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-white">Couldn&apos;t load menu</h2>
                <p className="text-xs text-zinc-400">{loadError}</p>
              </div>
              <button
                type="button"
                onClick={() => fetchMenu(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-red-500 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        ) : (
          <MenuPage
            categories={categories}
            items={menuItems}
            settings={settings}
            cartItems={cartItems}
            onAdd={handleAddToCart}
            onUpdateQty={handleUpdateMenuQty}
          />
        )}
      </div>

      {/* Compact mobile View Order bar (only shown when cart has items on menu view, <= 52px height) */}
      {view === 'menu' && cartCount > 0 && !cartOpen && (
        <div className="fixed bottom-3 left-4 right-4 z-30 md:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex h-12 w-full items-center justify-between rounded-xl bg-red-600 px-4 text-sm font-semibold text-white shadow-xl hover:bg-red-500 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              <span>
                {cartCount} {cartCount === 1 ? 'item' : 'items'}
              </span>
            </span>
            <span className="font-mono tabular-nums">
              View order · {formatRupees(cartTotalPaise)}
            </span>
          </button>
        </div>
      )}

      <footer className="border-t border-zinc-900 bg-[#070709] py-6 text-center text-xs text-zinc-500">
        <div className="mx-auto max-w-6xl px-4 flex flex-wrap items-center justify-between gap-2">
          <span>HOT MESS · Late Night Cravings, Sorted!</span>
          <span>Pickup only · {settings.hoursLabel}</span>
        </div>
      </footer>

      <OrderDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cartItems={cartItems}
        menuItems={menuItems}
        settings={settings}
        onUpdateQty={handleUpdateQtyByIds}
        onClearCart={() => setCartItems([])}
        onOrderPaid={handleOrderPaid}
      />
    </div>
  );
}
