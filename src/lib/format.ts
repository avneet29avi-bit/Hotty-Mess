import { OrderStatus, PortionType } from '../types';

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  if (Number.isInteger(rupees)) {
    return `₹${rupees.toLocaleString('en-IN')}`;
  }
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatPortionLabel(portion: PortionType): string | null {
  if (portion === 'half') return 'Half';
  if (portion === 'full') return 'Full';
  return null;
}

export function formatOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case 'placed':
      return 'Placed';
    case 'preparing':
      return 'Preparing';
    case 'ready_for_pickup':
      return 'Ready for pickup';
    case 'collected':
      return 'Collected';
  }
}

export function formatTimeShort(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}
