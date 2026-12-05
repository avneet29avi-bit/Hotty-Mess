import { useState } from 'react';
import { Minus, Plus, Ban } from 'lucide-react';
import { CartItem, MenuItemDTO, PortionType } from '../types';
import { formatRupees } from '../lib/format';
import { FlameMark } from './FlameMark';

interface MenuCardProps {
  item: MenuItemDTO;
  acceptingOrders: boolean;
  cartItems: CartItem[];
  onAdd: (item: MenuItemDTO, portion: PortionType) => void;
  onUpdateQty: (item: MenuItemDTO, portion: PortionType, delta: number) => void;
}

export function MenuCard({
  item,
  acceptingOrders,
  cartItems,
  onAdd,
  onUpdateQty,
}: MenuCardProps) {
  const [selectedPortion, setSelectedPortion] = useState<PortionType>(
    item.hasPortions ? 'half' : 'single'
  );
  const [imgError, setImgError] = useState(false);

  const activePortion: PortionType = item.hasPortions ? selectedPortion : 'single';
  const activePricePaise =
    activePortion === 'half'
      ? item.halfPricePaise
      : activePortion === 'full'
        ? item.fullPricePaise
        : item.singlePricePaise;

  const cartEntry = cartItems.find(
    (c) => c.menuItemId === item.id && c.portion === activePortion
  );
  const qty = cartEntry?.quantity ?? 0;

  const canOrder = item.isAvailable && acceptingOrders && activePricePaise != null;

  return (
    <article
      className={`group flex flex-col overflow-hidden rounded-xl border transition-colors ${
        item.isAvailable
          ? 'border-zinc-800/90 bg-[#111116] hover:border-zinc-700'
          : 'border-zinc-900 bg-[#0c0c10] opacity-75'
      }`}
    >
      {/* 4:3 Media Area */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#18181f]">
        {!imgError ? (
          <img
            src={item.imageUrl}
            alt={item.name}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className={`h-full w-full object-cover transition-transform duration-200 ${
              item.isAvailable ? 'group-hover:scale-[1.03]' : 'grayscale opacity-50'
            }`}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#19090c] via-[#111116] to-[#0a0a0d] p-4 text-center">
            <FlameMark className="h-8 w-8 opacity-80" />
            <span className="text-sm font-semibold text-zinc-300">{item.name}</span>
          </div>
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#111116] via-[#111116]/20 to-transparent"
        />
        {!item.isAvailable && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-[1px]">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950/90 px-3 py-1.5 text-xs font-semibold text-zinc-200">
              <Ban className="h-3.5 w-3.5 text-red-400" />
              Out of stock
            </span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col justify-between gap-4 p-4">
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-base font-semibold leading-snug text-white">{item.name}</h3>
            {!item.hasPortions && activePricePaise != null && (
              <span className="font-mono tabular-nums text-base font-semibold text-red-400 shrink-0">
                {formatRupees(activePricePaise)}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-zinc-400 line-clamp-2">{item.description}</p>
        </div>

        <div className="space-y-3">
          {/* Portion selector ONLY when item has Half / Full */}
          {item.hasPortions && (
            <div
              role="group"
              aria-label={`Select portion for ${item.name}`}
              className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#09090c] p-1 border border-zinc-800/80"
            >
              <button
                type="button"
                disabled={!item.isAvailable}
                onClick={() => setSelectedPortion('half')}
                className={`flex items-center justify-between rounded-md px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  activePortion === 'half'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-white'
                }`}
              >
                <span>Half</span>
                <span className="font-mono tabular-nums">
                  {item.halfPricePaise != null ? formatRupees(item.halfPricePaise) : ''}
                </span>
              </button>
              <button
                type="button"
                disabled={!item.isAvailable}
                onClick={() => setSelectedPortion('full')}
                className={`flex items-center justify-between rounded-md px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                  activePortion === 'full'
                    ? 'bg-red-600 text-white'
                    : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-white'
                }`}
              >
                <span>Full</span>
                <span className="font-mono tabular-nums">
                  {item.fullPricePaise != null ? formatRupees(item.fullPricePaise) : ''}
                </span>
              </button>
            </div>
          )}

          {/* Add / Quantity Stepper */}
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs text-zinc-400">
              {item.hasPortions ? (
                <span>
                  Selected:{' '}
                  <span className="font-medium text-zinc-200 capitalize">{activePortion}</span>{' '}
                  <span className="font-mono tabular-nums text-red-400 font-semibold">
                    {activePricePaise != null ? formatRupees(activePricePaise) : ''}
                  </span>
                </span>
              ) : item.slug.startsWith('paneer-') ||
                item.slug.startsWith('veg-') ||
                item.categorySlug === 'fries' ? (
                <span className="inline-flex items-center gap-1.5 text-zinc-300">
                  <span
                    aria-hidden="true"
                    className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-[2px] border border-emerald-500"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                  <span>Veg</span>
                  <span aria-hidden="true" className="text-zinc-600">
                    ·
                  </span>
                  <span className="text-zinc-400">
                    {item.slug === 'paneer-malai-tikka-half' ? 'Half portion' : 'Single portion'}
                  </span>
                </span>
              ) : (
                <span>Single portion</span>
              )}
            </div>

            {qty > 0 ? (
              <div className="inline-flex items-center rounded-lg border border-red-600/60 bg-red-950/40">
                <button
                  type="button"
                  aria-label={`Decrease quantity of ${item.name}`}
                  onClick={() => onUpdateQty(item, activePortion, -1)}
                  className="flex h-10 w-10 items-center justify-center text-zinc-200 hover:text-white cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="w-7 text-center font-mono tabular-nums text-sm font-bold text-white">
                  {qty}
                </span>
                <button
                  type="button"
                  disabled={!canOrder}
                  aria-label={`Increase quantity of ${item.name}`}
                  onClick={() => onUpdateQty(item, activePortion, 1)}
                  className="flex h-10 w-10 items-center justify-center text-zinc-200 hover:text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canOrder}
                onClick={() => onAdd(item, activePortion)}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-red-500 cursor-pointer disabled:bg-zinc-800 disabled:text-zinc-500 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>
                  {!item.isAvailable
                    ? 'Out of stock'
                    : !acceptingOrders
                      ? 'Paused'
                      : 'Add'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
