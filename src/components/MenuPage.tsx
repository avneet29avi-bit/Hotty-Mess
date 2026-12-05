import { useState } from 'react';
import { Clock, MapPin, PauseCircle, CheckCircle2 } from 'lucide-react';
import {
  CartItem,
  CategoryDTO,
  MenuItemDTO,
  PortionType,
  StoreSettingsDTO,
} from '../types';
import { FlameMark } from './FlameMark';
import { MenuCard } from './MenuCard';

interface MenuPageProps {
  categories: CategoryDTO[];
  items: MenuItemDTO[];
  settings: StoreSettingsDTO;
  cartItems: CartItem[];
  onAdd: (item: MenuItemDTO, portion: PortionType) => void;
  onUpdateQty: (item: MenuItemDTO, portion: PortionType, delta: number) => void;
}

export function MenuPage({
  categories,
  items,
  settings,
  cartItems,
  onAdd,
  onUpdateQty,
}: MenuPageProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const visibleCategories =
    selectedCategory === 'all'
      ? categories
      : categories.filter((c) => c.slug === selectedCategory);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 sm:pb-16 space-y-10">
      {/* Storefront Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-gradient-to-br from-[#14070a] via-[#0c0c10] to-[#070709] p-6 sm:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-red-600/15 blur-3xl"
        />

        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-red-400">
              <FlameMark className="h-4 w-4" />
              <span>Pickup Kitchen</span>
            </div>

            <h1
              className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white uppercase leading-[0.95]"
              style={{
                fontFamily: 'var(--font-display)',
                textWrap: 'balance',
              }}
            >
              Late Night Cravings, Sorted!
            </h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1 text-xs sm:text-sm text-zinc-300">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-red-400" />
                <span>{settings.hoursLabel}</span>
              </span>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-red-400" />
                <span>Counter pickup only</span>
              </span>
              <span aria-hidden="true" className="text-zinc-600">
                ·
              </span>
              {settings.acceptingOrders ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Accepting orders</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-400">
                  <PauseCircle className="h-4 w-4" />
                  <span>Orders currently paused</span>
                </span>
              )}
            </div>
          </div>

          <div className="shrink-0 rounded-xl border border-zinc-800/80 bg-[#09090c]/80 px-4 py-3 text-xs text-zinc-300 max-w-xs">
            <p className="font-semibold text-white">Fast Pickup Flow</p>
            <p className="mt-0.5 text-zinc-400 leading-relaxed">
              Order ahead, pay via Razorpay, and collect hot at the counter with your name & order
              number.
            </p>
          </div>
        </div>
      </section>

      {!settings.acceptingOrders && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-950/25 px-4 py-3.5 text-sm text-amber-200"
        >
          <PauseCircle className="h-5 w-5 text-amber-400 shrink-0" />
          <span>
            The kitchen has temporarily paused new orders. You can still browse the menu or track an
            existing order.
          </span>
        </div>
      )}

      {/* Category Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
            selectedCategory === 'all'
              ? 'bg-red-600 text-white'
              : 'border border-zinc-800 bg-[#111116] text-zinc-300 hover:border-zinc-700 hover:text-white'
          }`}
        >
          All Menu
        </button>
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.slug)}
            className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedCategory === cat.slug
                ? 'bg-red-600 text-white'
                : 'border border-zinc-800 bg-[#111116] text-zinc-300 hover:border-zinc-700 hover:text-white'
            }`}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Menu Category Sections: In-stock items always on top, out-of-stock items at the bottom */}
      <div className="space-y-12">
        {selectedCategory === 'all' ? (
          <>
            {visibleCategories.map((cat) => {
              const inStockItems = items.filter(
                (i) => i.categoryId === cat.id && i.isAvailable
              );
              if (inStockItems.length === 0) return null;

              return (
                <section key={cat.id} aria-labelledby={`cat-${cat.slug}`} className="space-y-5">
                  <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2.5">
                    <h2
                      id={`cat-${cat.slug}`}
                      className="text-2xl sm:text-3xl font-extrabold tracking-wide text-white uppercase"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {cat.name}
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                      {inStockItems.length} {inStockItems.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {inStockItems.map((item) => (
                      <MenuCard
                        key={item.id}
                        item={item}
                        acceptingOrders={settings.acceptingOrders}
                        cartItems={cartItems}
                        onAdd={onAdd}
                        onUpdateQty={onUpdateQty}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {(() => {
              const outOfStockItems = items.filter((i) => !i.isAvailable);
              if (outOfStockItems.length === 0) return null;

              return (
                <section aria-labelledby="cat-out-of-stock" className="space-y-5">
                  <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2.5">
                    <h2
                      id="cat-out-of-stock"
                      className="text-2xl sm:text-3xl font-extrabold tracking-wide text-zinc-400 uppercase"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      Out of Stock
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-zinc-500">
                      {outOfStockItems.length}{' '}
                      {outOfStockItems.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>

                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {outOfStockItems.map((item) => (
                      <MenuCard
                        key={item.id}
                        item={item}
                        acceptingOrders={settings.acceptingOrders}
                        cartItems={cartItems}
                        onAdd={onAdd}
                        onUpdateQty={onUpdateQty}
                      />
                    ))}
                  </div>
                </section>
              );
            })()}
          </>
        ) : (
          visibleCategories.map((cat) => {
            const catItems = items
              .filter((i) => i.categoryId === cat.id)
              .sort((a, b) => Number(b.isAvailable) - Number(a.isAvailable));
            if (catItems.length === 0) return null;

            return (
              <section key={cat.id} aria-labelledby={`cat-${cat.slug}`} className="space-y-5">
                <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2.5">
                  <h2
                    id={`cat-${cat.slug}`}
                    className="text-2xl sm:text-3xl font-extrabold tracking-wide text-white uppercase"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {cat.name}
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                    {catItems.length} {catItems.length === 1 ? 'item' : 'items'}
                  </span>
                </div>

                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {catItems.map((item) => (
                    <MenuCard
                      key={item.id}
                      item={item}
                      acceptingOrders={settings.acceptingOrders}
                      cartItems={cartItems}
                      onAdd={onAdd}
                      onUpdateQty={onUpdateQty}
                    />
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>
    </main>
  );
}
