import { ShoppingBag } from 'lucide-react';
import { FlameMark } from './FlameMark';
import { formatRupees } from '../lib/format';

export type AppView = 'menu' | 'track' | 'prep' | 'operator';

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  cartCount: number;
  cartTotalPaise: number;
  onOpenCart: () => void;
}

export function Header({
  activeView,
  onNavigate,
  cartCount,
  cartTotalPaise,
  onOpenCart,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 h-14 border-b border-zinc-800/80 bg-[#070709]/95 backdrop-blur-md">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate('menu')}
          className="flex items-center gap-2 whitespace-nowrap shrink-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded-md px-1 py-0.5 cursor-pointer"
        >
          <FlameMark className="h-5 w-5 shrink-0" />
          <span
            className="text-2xl font-extrabold tracking-wider text-white uppercase"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            HOT MESS
          </span>
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-4 sm:gap-6 text-sm font-medium"
        >
          <button
            type="button"
            onClick={() => onNavigate('menu')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
              activeView === 'menu'
                ? 'border-red-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Menu
          </button>
          <button
            type="button"
            onClick={() => onNavigate('track')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
              activeView === 'track'
                ? 'border-red-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Track Order
          </button>
          <button
            type="button"
            onClick={() => onNavigate('prep')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
              activeView === 'prep'
                ? 'border-red-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Prep Board
          </button>
          <button
            type="button"
            onClick={() => onNavigate('operator')}
            className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
              activeView === 'operator'
                ? 'border-red-500 text-white'
                : 'border-transparent text-zinc-400 hover:text-white'
            }`}
          >
            Operator
          </button>
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
              cartCount > 0
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'border border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-zinc-500 hover:text-white'
            }`}
          >
            <ShoppingBag className="h-4 w-4 shrink-0" />
            <span>View order</span>
            {cartCount > 0 && (
              <span className="font-mono tabular-nums text-xs text-red-100">
                ({cartCount} · {formatRupees(cartTotalPaise)})
              </span>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
