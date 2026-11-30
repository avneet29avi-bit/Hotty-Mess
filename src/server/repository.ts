import crypto from 'crypto';
import { DbManager, QueryExecutor } from './db';
import { AUTHORITATIVE_ITEM_SLUGS } from './seed';
import { getRazorpayConfig } from './razorpay';
import {
  CategoryDTO,
  MenuItemDTO,
  OperatorDashboardDTO,
  OrderDTO,
  OrderEventDTO,
  OrderItemDTO,
  OrderStatus,
  PaymentDTO,
  PaymentStatus,
  PortionType,
  StoreSettingsDTO,
} from '../types';

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 'true';
}

function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'string') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? v : d.toISOString();
  }
  return new Date().toISOString();
}

export async function getStoreSettings(exec: QueryExecutor): Promise<StoreSettingsDTO> {
  const rows = await exec.query<{ key: string; value: string }>(
    `SELECT key, value FROM settings WHERE key IN ('accepting_orders', 'hours_label')`
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rz = getRazorpayConfig();

  return {
    acceptingOrders: map.get('accepting_orders') !== 'false',
    hoursLabel: map.get('hours_label') || '10:30 PM–2:00 AM',
    pickupOnly: true,
    razorpayMode: rz.mode,
  };
}

export async function getMenuData(exec: QueryExecutor): Promise<{
  categories: CategoryDTO[];
  items: MenuItemDTO[];
}> {
  const catRows = await exec.query<{
    id: number;
    slug: string;
    name: string;
    sort_order: number;
  }>(`SELECT id, slug, name, sort_order FROM categories ORDER BY sort_order ASC, id ASC`);

  const placeholders = AUTHORITATIVE_ITEM_SLUGS.map((_, i) => `$${i + 1}`).join(', ');
  const itemRows = await exec.query<{
    id: number;
    category_id: number;
    category_slug: string;
    category_name: string;
    slug: string;
    name: string;
    description: string;
    image_url: string;
    has_portions: unknown;
    single_price_paise: number | null;
    half_price_paise: number | null;
    full_price_paise: number | null;
    is_available: unknown;
    sort_order: number;
  }>(
    `SELECT m.id, m.category_id, c.slug AS category_slug, c.name AS category_name,
            m.slug, m.name, m.description, m.image_url, m.has_portions,
            m.single_price_paise, m.half_price_paise, m.full_price_paise,
            m.is_available, m.sort_order
     FROM menu_items m
     JOIN categories c ON c.id = m.category_id
     WHERE m.slug IN (${placeholders})
     ORDER BY c.sort_order ASC, m.sort_order ASC, m.id ASC`,
    AUTHORITATIVE_ITEM_SLUGS
  );

  return {
    categories: catRows.map((c) => ({
      id: Number(c.id),
      slug: c.slug,
      name: c.name,
      sortOrder: Number(c.sort_order),
    })),
    items: itemRows.map((m) => ({
      id: Number(m.id),
      categoryId: Number(m.category_id),
      categorySlug: m.category_slug,
      categoryName: m.category_name,
      slug: m.slug,
      name: m.name,
      description: m.description,
      imageUrl: m.image_url,
      hasPortions: toBool(m.has_portions),
      singlePricePaise: m.single_price_paise != null ? Number(m.single_price_paise) : null,
      halfPricePaise: m.half_price_paise != null ? Number(m.half_price_paise) : null,
      fullPricePaise: m.full_price_paise != null ? Number(m.full_price_paise) : null,
      isAvailable: toBool(m.is_available),
      sortOrder: Number(m.sort_order),
    })),
  };
}

interface RawOrderRow {
  id: string;
  order_number: number | null;
  customer_name: string;
  customer_phone: string;
  status: string;
  payment_status: string;
  subtotal_paise: number;
  total_paise: number;
  currency: string;
  placed_at: unknown;
  updated_at: unknown;
}

export async function hydrateOrdersBatched(
  exec: QueryExecutor,
  orderRows: RawOrderRow[],
  includeEvents = false
): Promise<OrderDTO[]> {
  if (orderRows.length === 0) return [];

  const orderIds = orderRows.map((o) => o.id);
  const placeholders = orderIds.map((_, i) => `$${i + 1}`).join(', ');

  const [itemRows, paymentRows, eventRows] = await Promise.all([
    exec.query<{
      id: number;
      order_id: string;
      menu_item_id: number;
      item_name_snapshot: string;
      category_name_snapshot: string;
      portion: string;
      unit_price_paise: number;
      quantity: number;
      line_total_paise: number;
    }>(
      `SELECT id, order_id, menu_item_id, item_name_snapshot, category_name_snapshot,
              portion, unit_price_paise, quantity, line_total_paise
       FROM order_items
       WHERE order_id IN (${placeholders})
       ORDER BY id ASC`,
      orderIds
    ),
    exec.query<{
      id: number;
      order_id: string;
      gateway: string;
      gateway_order_id: string | null;
      gateway_payment_id: string | null;
      amount_paise: number;
      currency: string;
      state: string;
      refund_state: string;
      error_reason: string | null;
      updated_at: unknown;
    }>(
      `SELECT id, order_id, gateway, gateway_order_id, gateway_payment_id,
              amount_paise, currency, state, refund_state, error_reason, updated_at
       FROM payments
       WHERE order_id IN (${placeholders})
       ORDER BY id DESC`,
      orderIds
    ),
    includeEvents
      ? exec.query<{
          id: number;
          order_id: string;
          event_type: string;
          from_status: string | null;
          to_status: string | null;
          actor_type: string;
          note: string | null;
          created_at: unknown;
        }>(
          `SELECT id, order_id, event_type, from_status, to_status, actor_type, note, created_at
           FROM order_events
           WHERE order_id IN (${placeholders})
           ORDER BY id ASC`,
          orderIds
        )
      : Promise.resolve([]),
  ]);

  const itemsByOrder = new Map<string, OrderItemDTO[]>();
  for (const r of itemRows) {
    const list = itemsByOrder.get(r.order_id) || [];
    list.push({
      id: Number(r.id),
      menuItemId: Number(r.menu_item_id),
      itemName: r.item_name_snapshot,
      categoryName: r.category_name_snapshot,
      portion: r.portion as PortionType,
      unitPricePaise: Number(r.unit_price_paise),
      quantity: Number(r.quantity),
      lineTotalPaise: Number(r.line_total_paise),
    });
    itemsByOrder.set(r.order_id, list);
  }

  const latestPaymentByOrder = new Map<string, PaymentDTO>();
  for (const p of paymentRows) {
    if (!latestPaymentByOrder.has(p.order_id)) {
      latestPaymentByOrder.set(p.order_id, {
        id: Number(p.id),
        gateway: p.gateway,
        gatewayOrderId: p.gateway_order_id,
        gatewayPaymentId: p.gateway_payment_id,
        amountPaise: Number(p.amount_paise),
        currency: p.currency,
        state: p.state,
        refundState: p.refund_state,
        errorReason: p.error_reason,
        updatedAt: toIso(p.updated_at),
      });
    }
  }

  const eventsByOrder = new Map<string, OrderEventDTO[]>();
  for (const ev of eventRows) {
    const list = eventsByOrder.get(ev.order_id) || [];
    list.push({
      id: Number(ev.id),
      eventType: ev.event_type,
      fromStatus: ev.from_status,
      toStatus: ev.to_status,
      actorType: ev.actor_type,
      note: ev.note,
      createdAt: toIso(ev.created_at),
    });
    eventsByOrder.set(ev.order_id, list);
  }

  return orderRows.map((o) => ({
    id: o.id,
    orderNumber: o.order_number != null ? Number(o.order_number) : null,
    customerName: o.customer_name,
    customerPhone: o.customer_phone,
    status: o.status as OrderStatus,
    paymentStatus: o.payment_status as PaymentStatus,
    subtotalPaise: Number(o.subtotal_paise),
    totalPaise: Number(o.total_paise),
    currency: o.currency,
    placedAt: toIso(o.placed_at),
    updatedAt: toIso(o.updated_at),
    items: itemsByOrder.get(o.id) || [],
    payment: latestPaymentByOrder.get(o.id) || null,
    events: includeEvents ? eventsByOrder.get(o.id) || [] : undefined,
  }));
}

export async function assignNextOrderNumber(tx: QueryExecutor): Promise<number> {
  if (tx.dialect === 'postgres') {
    const row = await tx.queryOne<{ assigned_number: number }>(
      `UPDATE settings
       SET value = ((value::int) + 1)::text,
           updated_at = NOW()
       WHERE key = 'next_order_number'
       RETURNING ((value::int) - 1) AS assigned_number`
    );
    if (row && Number.isFinite(Number(row.assigned_number))) {
      return Number(row.assigned_number);
    }
  }

  const current = await tx.queryOne<{ value: string }>(
    `SELECT value FROM settings WHERE key = 'next_order_number'`
  );
  const nextNum = current ? Math.max(101, Number.parseInt(current.value, 10) || 101) : 101;
  await tx.execute(
    `UPDATE settings SET value = $1, updated_at = $2 WHERE key = 'next_order_number'`,
    [String(nextNum + 1), new Date().toISOString()]
  );
  return nextNum;
}

export interface RequestedCheckoutItem {
  menuItemId: number;
  portion: PortionType;
  quantity: number;
}

export async function createPendingOrder(
  db: DbManager,
  input: {
    guestSessionId: string;
    customerName: string;
    customerPhone: string;
    items: RequestedCheckoutItem[];
  }
): Promise<OrderDTO> {
  return db.transaction(async (tx) => {
    const settings = await getStoreSettings(tx);
    if (!settings.acceptingOrders) {
      throw new CheckoutValidationError(
        'Kitchen is currently paused and not accepting new orders.',
        409
      );
    }

    const uniqueIds = Array.from(new Set(input.items.map((i) => i.menuItemId)));
    const placeholders = uniqueIds.map((_, idx) => `$${idx + 1}`).join(', ');
    const menuRows = await tx.query<{
      id: number;
      slug: string;
      name: string;
      category_name: string;
      has_portions: unknown;
      single_price_paise: number | null;
      half_price_paise: number | null;
      full_price_paise: number | null;
      is_available: unknown;
    }>(
      `SELECT m.id, m.slug, m.name, c.name AS category_name, m.has_portions,
              m.single_price_paise, m.half_price_paise, m.full_price_paise, m.is_available
       FROM menu_items m
       JOIN categories c ON c.id = m.category_id
       WHERE m.id IN (${placeholders})`,
      uniqueIds
    );

    const byId = new Map(menuRows.map((m) => [Number(m.id), m]));
    let totalPaise = 0;

    const preparedLines: Array<{
      menuItemId: number;
      itemName: string;
      categoryName: string;
      portion: PortionType;
      unitPricePaise: number;
      quantity: number;
      lineTotalPaise: number;
    }> = [];

    for (const reqItem of input.items) {
      const dbItem = byId.get(reqItem.menuItemId);
      if (!dbItem || !AUTHORITATIVE_ITEM_SLUGS.includes(dbItem.slug)) {
        throw new CheckoutValidationError('One or more selected menu items are invalid.', 400);
      }
      if (!toBool(dbItem.is_available)) {
        throw new CheckoutValidationError(
          `${dbItem.name} is currently out of stock. Please remove it from your order.`,
          409
        );
      }

      const hasPortions = toBool(dbItem.has_portions);
      let unitPricePaise: number | null = null;

      if (hasPortions) {
        if (reqItem.portion === 'half') {
          unitPricePaise = dbItem.half_price_paise != null ? Number(dbItem.half_price_paise) : null;
        } else if (reqItem.portion === 'full') {
          unitPricePaise = dbItem.full_price_paise != null ? Number(dbItem.full_price_paise) : null;
        } else {
          throw new CheckoutValidationError(
            `Please choose Half or Full portion for ${dbItem.name}.`,
            400
          );
        }
      } else {
        if (reqItem.portion !== 'single') {
          throw new CheckoutValidationError(
            `${dbItem.name} has only a single regular size.`,
            400
          );
        }
        unitPricePaise =
          dbItem.single_price_paise != null ? Number(dbItem.single_price_paise) : null;
      }

      if (unitPricePaise == null || unitPricePaise <= 0) {
        throw new CheckoutValidationError(`Invalid price configuration for ${dbItem.name}.`, 400);
      }

      const qty = reqItem.quantity;
      if (!Number.isInteger(qty) || qty < 1 || qty > 25) {
        throw new CheckoutValidationError('Item quantity must be between 1 and 25.', 400);
      }

      const lineTotal = unitPricePaise * qty;
      totalPaise += lineTotal;

      preparedLines.push({
        menuItemId: Number(dbItem.id),
        itemName: dbItem.name,
        categoryName: dbItem.category_name,
        portion: reqItem.portion,
        unitPricePaise,
        quantity: qty,
        lineTotalPaise: lineTotal,
      });
    }

    const orderId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    await tx.execute(
      `INSERT INTO orders (
         id, order_number, guest_session_id, customer_name, customer_phone,
         status, payment_status, subtotal_paise, total_paise, currency, placed_at, updated_at
       ) VALUES ($1, NULL, $2, $3, $4, 'placed', 'pending', $5, $6, 'INR', $7, $8)`,
      [
        orderId,
        input.guestSessionId,
        input.customerName,
        input.customerPhone,
        totalPaise,
        totalPaise,
        nowIso,
        nowIso,
      ]
    );

    for (const line of preparedLines) {
      await tx.execute(
        `INSERT INTO order_items (
           order_id, menu_item_id, item_name_snapshot, category_name_snapshot,
           portion, unit_price_paise, quantity, line_total_paise
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          orderId,
          line.menuItemId,
          line.itemName,
          line.categoryName,
          line.portion,
          line.unitPricePaise,
          line.quantity,
          line.lineTotalPaise,
        ]
      );
    }

    await tx.execute(
      `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
       VALUES ($1, 'checkout_created', NULL, 'placed', 'student', $2, 'Checkout initialized awaiting Razorpay payment')`,
      [orderId, input.guestSessionId]
    );

    const row = await tx.queryOne<RawOrderRow>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
    const hydrated = await hydrateOrdersBatched(tx, row ? [row] : [], true);
    return hydrated[0];
  });
}

export async function getOperatorDashboard(db: DbManager): Promise<OperatorDashboardDTO> {
  const [settings, menu, orderRows] = await Promise.all([
    getStoreSettings(db),
    getMenuData(db),
    db.query<RawOrderRow>(
      `SELECT * FROM orders
       WHERE payment_status = 'paid'
       ORDER BY placed_at DESC`
    ),
  ]);

  const orders = await hydrateOrdersBatched(db, orderRows, false);

  let openCount = 0;
  let readyCount = 0;
  let collectedCount = 0;
  let totalRevenuePaise = 0;

  for (const o of orders) {
    totalRevenuePaise += o.totalPaise;
    if (o.status === 'placed' || o.status === 'preparing') openCount += 1;
    else if (o.status === 'ready_for_pickup') readyCount += 1;
    else if (o.status === 'collected') collectedCount += 1;
  }

  return {
    settings,
    orders,
    categories: menu.categories,
    menuItems: menu.items,
    summary: {
      openCount,
      readyCount,
      collectedCount,
      totalPaidOrders: orders.length,
      totalRevenuePaise,
    },
  };
}

export class CheckoutValidationError extends Error {
  constructor(
    message: string,
    public statusCode: number = 400
  ) {
    super(message);
  }
}
