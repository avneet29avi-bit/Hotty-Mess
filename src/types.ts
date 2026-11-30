export type PortionType = 'single' | 'half' | 'full';

export type OrderStatus =
  | 'placed'
  | 'preparing'
  | 'ready_for_pickup'
  | 'collected';

export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'issue';

export type RazorpayMode = 'live_test' | 'sandbox' | 'unconfigured';

export interface CategoryDTO {
  id: number;
  slug: string;
  name: string;
  sortOrder: number;
}

export interface MenuItemDTO {
  id: number;
  categoryId: number;
  categorySlug: string;
  categoryName: string;
  slug: string;
  name: string;
  description: string;
  imageUrl: string;
  hasPortions: boolean;
  singlePricePaise: number | null;
  halfPricePaise: number | null;
  fullPricePaise: number | null;
  isAvailable: boolean;
  sortOrder: number;
}

export interface StoreSettingsDTO {
  acceptingOrders: boolean;
  hoursLabel: string;
  pickupOnly: boolean;
  razorpayMode: RazorpayMode;
}

export interface OrderItemDTO {
  id: number;
  menuItemId: number;
  itemName: string;
  categoryName: string;
  portion: PortionType;
  unitPricePaise: number;
  quantity: number;
  lineTotalPaise: number;
}

export interface PaymentDTO {
  id: number;
  gateway: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  state: string;
  refundState: string;
  errorReason: string | null;
  updatedAt: string;
}

export interface OrderEventDTO {
  id: number;
  eventType: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorType: string;
  note: string | null;
  createdAt: string;
}

export interface OrderDTO {
  id: string;
  orderNumber: number | null;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  subtotalPaise: number;
  totalPaise: number;
  currency: string;
  placedAt: string;
  updatedAt: string;
  items: OrderItemDTO[];
  payment: PaymentDTO | null;
  events?: OrderEventDTO[];
}

export interface CartItem {
  key: string;
  menuItemId: number;
  portion: PortionType;
  quantity: number;
}

export interface OperatorUserDTO {
  id: number;
  email: string;
  name: string;
  role: 'operator';
}

export interface OperatorDashboardDTO {
  settings: StoreSettingsDTO;
  orders: OrderDTO[];
  categories: CategoryDTO[];
  menuItems: MenuItemDTO[];
  summary: {
    openCount: number;
    readyCount: number;
    collectedCount: number;
    totalPaidOrders: number;
    totalRevenuePaise: number;
  };
}
