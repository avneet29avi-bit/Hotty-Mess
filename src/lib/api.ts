import {
  MenuItemDTO,
  OperatorDashboardDTO,
  OperatorUserDTO,
  OrderDTO,
  OrderStatus,
  PortionType,
  PrepAdjustResultDTO,
  RazorpayMode,
  StoreSettingsDTO,
  CategoryDTO,
} from '../types';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data?: unknown
  ) {
    super(message);
  }
}

let operatorTokenInMemory: string | null = null;
let guestTokenInMemory: string | null = null;

async function apiFetch<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number } = {}
): Promise<T> {
  const { timeoutMs = 10000, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const authHeaders: Record<string, string> = {};
  if (url.startsWith('/api/operator') && operatorTokenInMemory) {
    authHeaders.Authorization = `Bearer ${operatorTokenInMemory}`;
  }
  if (guestTokenInMemory) {
    authHeaders['X-Guest-Session'] = guestTokenInMemory;
  }

  try {
    const res = await fetch(url, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...authHeaders,
        ...headers,
      },
      signal: controller.signal,
    });

    const returnedGuestToken = res.headers.get('X-Guest-Session');
    if (returnedGuestToken && returnedGuestToken.length >= 32) {
      guestTokenInMemory = returnedGuestToken;
    }

    const text = await res.text();
    let json: any = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }

    if (!res.ok) {
      throw new ApiError(
        json?.error || `Request failed (${res.status})`,
        res.status,
        json
      );
    }

    return json as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Request timed out. Please check your connection and retry.', 408);
    }
    throw new ApiError('Network error. Please retry.', 0);
  } finally {
    clearTimeout(timer);
  }
}

export interface MenuResponse {
  settings: StoreSettingsDTO;
  categories: CategoryDTO[];
  items: MenuItemDTO[];
}

export interface CheckoutResponse {
  order: OrderDTO;
  checkout: {
    gatewayOrderId: string;
    keyId: string;
    amountPaise: number;
    currency: string;
    mode: RazorpayMode;
  };
}

export const api = {
  getMenu: () => apiFetch<MenuResponse>('/api/menu', { timeoutMs: 10000 }),

  startCheckout: (payload: {
    customerName: string;
    customerPhone: string;
    items: Array<{ menuItemId: number; portion: PortionType; quantity: number }>;
  }) =>
    apiFetch<CheckoutResponse>('/api/orders/checkout', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 15000,
    }),

  retryPayment: (orderId: string) =>
    apiFetch<CheckoutResponse>(`/api/orders/${encodeURIComponent(orderId)}/retry-payment`, {
      method: 'POST',
      body: JSON.stringify({}),
      timeoutMs: 15000,
    }),

  markPaymentCancelled: (orderId: string, reason?: string) =>
    apiFetch<{ order: OrderDTO }>(
      `/api/orders/${encodeURIComponent(orderId)}/payment-cancelled`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  verifyPayment: (payload: {
    orderId: string;
    razorpayOrderId: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
    sandboxOutcome?: 'captured' | 'failed' | 'mismatch';
  }) =>
    apiFetch<{ ok: boolean; order: OrderDTO; error?: string }>('/api/payments/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 15000,
    }),

  getMyOrders: () => apiFetch<{ orders: OrderDTO[] }>('/api/orders/my'),

  lookupOrder: (orderNumber: number, customerPhone: string) =>
    apiFetch<{ order: OrderDTO }>('/api/orders/lookup', {
      method: 'POST',
      body: JSON.stringify({ orderNumber, customerPhone }),
    }),

  getOrder: (orderId: string) =>
    apiFetch<{ order: OrderDTO }>(`/api/orders/${encodeURIComponent(orderId)}`),

  // Operator APIs
  getOperatorAuthStatus: () =>
    apiFetch<{
      authenticated: boolean;
      operator: OperatorUserDTO | null;
      needsSetup: boolean;
      envConfigured: boolean;
    }>('/api/operator/auth/status'),

  setupOperator: async (payload: { name: string; email: string; password: string }) => {
    const res = await apiFetch<{
      authenticated: boolean;
      operator: OperatorUserDTO;
      token?: string;
    }>('/api/operator/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) operatorTokenInMemory = res.token;
    return res;
  },

  loginOperator: async (payload: { email: string; password: string }) => {
    const res = await apiFetch<{
      authenticated: boolean;
      operator: OperatorUserDTO;
      token?: string;
    }>('/api/operator/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) operatorTokenInMemory = res.token;
    return res;
  },

  logoutOperator: async () => {
    try {
      return await apiFetch<{ ok: boolean }>('/api/operator/auth/logout', {
        method: 'POST',
        body: JSON.stringify({}),
      });
    } finally {
      operatorTokenInMemory = null;
    }
  },

  getOperatorDashboard: () =>
    apiFetch<OperatorDashboardDTO>('/api/operator/dashboard'),

  updateAcceptingOrders: (acceptingOrders: boolean) =>
    apiFetch<{ settings: StoreSettingsDTO }>('/api/operator/settings', {
      method: 'PATCH',
      body: JSON.stringify({ acceptingOrders }),
    }),

  updateOrderStatus: (orderId: string, status: OrderStatus) =>
    apiFetch<{ order: OrderDTO }>(
      `/api/operator/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    ),

  updateItemAvailability: (itemId: number, isAvailable: boolean) =>
    apiFetch<{ item: MenuItemDTO }>(
      `/api/operator/menu/${encodeURIComponent(String(itemId))}/availability`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      }
    ),

  adjustKitchenPrep: (payload: {
    menuItemId: number;
    portion: PortionType;
    delta: 1 | -1;
  }) =>
    apiFetch<PrepAdjustResultDTO>('/api/operator/prep/adjust', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  createDummyPrepOrders: (count = 1) =>
    apiFetch<{ dashboard: OperatorDashboardDTO; createdOrderNumbers: number[] }>(
      '/api/operator/prep/dummy-orders',
      {
        method: 'POST',
        body: JSON.stringify({ count }),
      }
    ),

  clearDummyPrepOrders: () =>
    apiFetch<{ dashboard: OperatorDashboardDTO; deletedCount: number }>(
      '/api/operator/prep/dummy-orders',
      {
        method: 'DELETE',
      }
    ),
};
