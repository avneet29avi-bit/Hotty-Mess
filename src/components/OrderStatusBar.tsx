import { Check, ChefHat, PackageCheck, Receipt } from 'lucide-react';
import { OrderStatus } from '../types';

const STEPS: Array<{
  key: OrderStatus;
  label: string;
  Icon: typeof Receipt;
}> = [
  { key: 'placed', label: 'Placed', Icon: Receipt },
  { key: 'preparing', label: 'Preparing', Icon: ChefHat },
  { key: 'ready_for_pickup', label: 'Ready for pickup', Icon: PackageCheck },
  { key: 'collected', label: 'Collected', Icon: Check },
];

export function OrderStatusBar({ status }: { status: OrderStatus }) {
  const currentIndex = Math.max(
    0,
    STEPS.findIndex((s) => s.key === status)
  );

  return (
    <div aria-label="Order pickup progress" className="w-full py-2">
      <div className="relative grid grid-cols-4 gap-2">
        {/* Progress rail */}
        <div
          aria-hidden="true"
          className="absolute top-4 left-[12.5%] right-[12.5%] h-0.5 bg-zinc-800"
        />
        <div
          aria-hidden="true"
          className="absolute top-4 left-[12.5%] h-0.5 bg-red-600 transition-all duration-300"
          style={{
            width: `${(currentIndex / (STEPS.length - 1)) * 75}%`,
          }}
        />

        {STEPS.map((step, idx) => {
          const isCompleted = idx < currentIndex;
          const isCurrent = idx === currentIndex;
          const isActive = idx <= currentIndex;
          const StepIcon = step.Icon;

          return (
            <div key={step.key} className="relative flex flex-col items-center text-center">
              <div
                className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold transition-colors ${
                  isCurrent
                    ? 'border-red-500 bg-red-600 text-white shadow-[0_0_0_4px_rgba(220,38,38,0.2)]'
                    : isCompleted
                      ? 'border-red-600 bg-red-950 text-red-400'
                      : 'border-zinc-700 bg-[#111116] text-zinc-500'
                }`}
              >
                <StepIcon className="h-4 w-4" />
              </div>
              <span
                className={`mt-2 text-[11px] sm:text-xs font-medium leading-tight ${
                  isActive ? 'text-white' : 'text-zinc-500'
                }`}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
