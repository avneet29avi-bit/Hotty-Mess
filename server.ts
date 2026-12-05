import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { getDb, isProduction } from './src/server/db';
import { initializeSchema } from './src/server/schema';
import { seedDatabase } from './src/server/seed';
import {
  createOperatorSession,
  getOperatorFromRequest,
  getOrCreateGuestSessionId,
  hashPassword,
  hasEnvOperatorConfig,
  revokeOperatorSession,
  verifyCsrfForMutation,
  verifyPassword,
} from './src/server/auth';
import {
  createGatewayOrder,
  createSandboxSignature,
  getRazorpayConfig,
  verifyCheckoutSignature,
  verifyGatewayPaymentDetails,
  verifyWebhookSignature,
} from './src/server/razorpay';
import {
  assignNextOrderNumber,
  adjustKitchenPrepItem,
  CheckoutValidationError,
  clearDummyPrepOrders,
  createDummyPrepOrders,
  createPendingOrder,
  getMenuData,
  getOperatorDashboard,
  getStoreSettings,
  hydrateOrdersBatched,
  RequestedCheckoutItem,
} from './src/server/repository';
import { OrderStatus, PortionType } from './src/types';

function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return digits;
  }
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) {
    return digits.slice(1);
  }
  return null;
}

const VALID_ORDER_STATUSES: OrderStatus[] = [
  'placed',
  'preparing',
  'ready_for_pickup',
  'collected',
];

async function startServer(): Promise<void> {
  const db = getDb();
  await initializeSchema(db);
  await seedDatabase(db);

  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with iframe preview and Render production
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Razorpay Webhook MUST receive raw body before express.json() parses it
  app.post(
    '/api/webhooks/razorpay',
    express.raw({ type: 'application/json', limit: '1mb' }),
    async (req: Request, res: Response) => {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body || ''));
        const signatureHeader =
          typeof req.headers['x-razorpay-signature'] === 'string'
            ? req.headers['x-razorpay-signature']
            : undefined;

        const webhookSecretConfigured = Boolean(process.env.RAZORPAY_WEBHOOK_SECRET?.trim());
        const signatureValid = webhookSecretConfigured
          ? verifyWebhookSignature(rawBody, signatureHeader)
          : false;

        if (!webhookSecretConfigured) {
          res.status(503).json({ error: 'Webhook secret not configured.' });
          return;
        }
        if (!signatureValid) {
          res.status(401).json({ error: 'Invalid webhook signature.' });
          return;
        }

        let payload: {
          event?: string;
          payload?: {
            payment?: {
              entity?: {
                id?: string;
                order_id?: string;
                amount?: number;
                currency?: string;
                status?: string;
                error_description?: string;
              };
            };
          };
        };
        try {
          payload = JSON.parse(rawBody.toString('utf8'));
        } catch {
          res.status(400).json({ error: 'Invalid JSON payload.' });
          return;
        }

        const eventType = payload.event || 'unknown';
        const paymentEntity = payload.payload?.payment?.entity;
        const gatewayOrderId = paymentEntity?.order_id || null;
        const gatewayPaymentId = paymentEntity?.id || null;
        const headerEventId =
          typeof req.headers['x-razorpay-event-id'] === 'string'
            ? req.headers['x-razorpay-event-id']
            : null;
        const eventId =
          headerEventId ||
          crypto
            .createHash('sha256')
            .update(`${eventType}:${gatewayOrderId || ''}:${gatewayPaymentId || ''}:${rawBody.toString('utf8')}`)
            .digest('hex');

        const result = await db.transaction(async (tx) => {
          const existingDelivery = await tx.queryOne<{ id: number }>(
            `SELECT id FROM gateway_webhook_deliveries WHERE event_id = $1`,
            [eventId]
          );
          if (existingDelivery) {
            return { duplicate: true };
          }

          await tx.execute(
            `INSERT INTO gateway_webhook_deliveries (
               event_id, event_type, gateway_order_id, gateway_payment_id, signature_valid, payload_json
             ) VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              eventId,
              eventType,
              gatewayOrderId,
              gatewayPaymentId,
              true,
              rawBody.toString('utf8'),
            ]
          );

          if (!gatewayOrderId) {
            return { duplicate: false, ignored: true };
          }

          const paymentRow = await tx.queryOne<{
            id: number;
            order_id: string;
            amount_paise: number;
          }>(
            `SELECT id, order_id, amount_paise FROM payments WHERE gateway_order_id = $1`,
            [gatewayOrderId]
          );
          if (!paymentRow) {
            return { duplicate: false, ignored: true };
          }

          const orderRow = await tx.queryOne<{
            id: string;
            order_number: number | null;
            total_paise: number;
            payment_status: string;
          }>(`SELECT id, order_number, total_paise, payment_status FROM orders WHERE id = $1`, [
            paymentRow.order_id,
          ]);
          if (!orderRow) {
            return { duplicate: false, ignored: true };
          }

          const nowIso = new Date().toISOString();

          if (eventType === 'payment.captured' || eventType === 'order.paid') {
            const paidAmount = Number(paymentEntity?.amount ?? 0);
            const currency = String(paymentEntity?.currency || '').toUpperCase();
            const status = paymentEntity?.status;

            if (
              currency !== 'INR' ||
              paidAmount !== Number(orderRow.total_paise) ||
              (eventType === 'payment.captured' && status !== 'captured')
            ) {
              await tx.execute(
                `UPDATE payments
                 SET gateway_payment_id = COALESCE($1, gateway_payment_id),
                     state = 'mismatch',
                     error_reason = $2,
                     updated_at = $3
                 WHERE id = $4`,
                [
                  gatewayPaymentId,
                  `Webhook verification mismatch (amount=${paidAmount}, currency=${currency}, status=${status})`,
                  nowIso,
                  paymentRow.id,
                ]
              );
              if (orderRow.payment_status !== 'paid') {
                await tx.execute(
                  `UPDATE orders SET payment_status = 'issue', updated_at = $1 WHERE id = $2`,
                  [nowIso, orderRow.id]
                );
              }
              await tx.execute(
                `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, note)
                 VALUES ($1, 'webhook_payment_mismatch', NULL, NULL, 'webhook', $2)`,
                [orderRow.id, `Webhook ${eventType} flagged amount/currency mismatch`]
              );
              return { duplicate: false, mismatch: true };
            }

            let orderNumber = orderRow.order_number;
            if (orderNumber == null) {
              orderNumber = await assignNextOrderNumber(tx);
            }

            await tx.execute(
              `UPDATE payments
               SET gateway_payment_id = COALESCE($1, gateway_payment_id),
                   state = 'captured',
                   error_reason = NULL,
                   updated_at = $2
               WHERE id = $3`,
              [gatewayPaymentId, nowIso, paymentRow.id]
            );
            await tx.execute(
              `UPDATE orders
               SET order_number = $1,
                   payment_status = 'paid',
                   updated_at = $2
               WHERE id = $3`,
              [orderNumber, nowIso, orderRow.id]
            );
            await tx.execute(
              `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, note)
               VALUES ($1, 'webhook_payment_captured', NULL, 'placed', 'webhook', $2)`,
              [orderRow.id, `Verified via webhook (${eventType})`]
            );
            return { duplicate: false, paid: true };
          }

          if (eventType === 'payment.failed' && orderRow.payment_status !== 'paid') {
            await tx.execute(
              `UPDATE payments
               SET gateway_payment_id = COALESCE($1, gateway_payment_id),
                   state = 'failed',
                   error_reason = $2,
                   updated_at = $3
               WHERE id = $4`,
              [
                gatewayPaymentId,
                paymentEntity?.error_description || 'Payment failed at gateway.',
                nowIso,
                paymentRow.id,
              ]
            );
            await tx.execute(
              `UPDATE orders SET payment_status = 'failed', updated_at = $1 WHERE id = $2`,
              [nowIso, orderRow.id]
            );
            await tx.execute(
              `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, note)
               VALUES ($1, 'webhook_payment_failed', NULL, NULL, 'webhook', $2)`,
              [orderRow.id, paymentEntity?.error_description || 'Payment failed']
            );
          }

          return { duplicate: false };
        });

        res.json({ ok: true, ...result });
      } catch (err) {
        console.error('Webhook processing error:', err);
        res.status(500).json({ error: 'Webhook processing failed.' });
      }
    }
  );

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  app.use('/api', verifyCsrfForMutation);

  // Healthcheck
  app.get('/api/health', async (_req, res) => {
    try {
      await db.queryOne('SELECT 1 AS ok');
      res.json({ ok: true, db: db.dialect, env: isProduction() ? 'production' : 'development' });
    } catch {
      res.status(503).json({ ok: false, error: 'Database unavailable' });
    }
  });

  // Public menu & store settings
  app.get('/api/menu', async (req, res) => {
    try {
      await getOrCreateGuestSessionId(db, req, res, true);
      const [settings, menu] = await Promise.all([getStoreSettings(db), getMenuData(db)]);
      res.json({ settings, categories: menu.categories, items: menu.items });
    } catch (err) {
      console.error('GET /api/menu error:', err);
      res.status(500).json({ error: 'Failed to load menu. Please try again.' });
    }
  });

  // Student checkout initialization (creates pending order + Razorpay gateway order)
  app.post('/api/orders/checkout', async (req, res) => {
    try {
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, true);
      if (!guestSessionId) {
        res.status(500).json({ error: 'Unable to initialize guest session.' });
        return;
      }

      const rawName = typeof req.body?.customerName === 'string' ? req.body.customerName.trim() : '';
      const rawPhone =
        typeof req.body?.customerPhone === 'string' ? req.body.customerPhone.trim() : '';
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

      if (rawName.length < 2 || rawName.length > 80) {
        res.status(400).json({ error: 'Please enter your name (2–80 characters).' });
        return;
      }

      const normalizedPhone = normalizePhone(rawPhone);
      if (!normalizedPhone) {
        res.status(400).json({
          error: 'Please enter a valid 10-digit Indian mobile number for pickup updates.',
        });
        return;
      }

      if (rawItems.length === 0 || rawItems.length > 30) {
        res.status(400).json({ error: 'Your order must contain at least one item.' });
        return;
      }

      const parsedItems: RequestedCheckoutItem[] = [];
      for (const item of rawItems) {
        const menuItemId = Number(item?.menuItemId);
        const portion = item?.portion as PortionType;
        const quantity = Number(item?.quantity);
        if (
          !Number.isInteger(menuItemId) ||
          !['single', 'half', 'full'].includes(portion) ||
          !Number.isInteger(quantity)
        ) {
          res.status(400).json({ error: 'Invalid item selection in cart.' });
          return;
        }
        parsedItems.push({ menuItemId, portion, quantity });
      }

      const order = await createPendingOrder(db, {
        guestSessionId,
        customerName: rawName,
        customerPhone: normalizedPhone,
        items: parsedItems,
      });

      const gateway = await createGatewayOrder(order.id, order.totalPaise);
      const nowIso = new Date().toISOString();

      await db.execute(
        `INSERT INTO payments (
           order_id, gateway, gateway_order_id, amount_paise, currency, state, refund_state, created_at, updated_at
         ) VALUES ($1, 'razorpay', $2, $3, 'INR', 'created', 'none', $4, $5)`,
        [order.id, gateway.gatewayOrderId, order.totalPaise, nowIso, nowIso]
      );

      res.status(201).json({
        order,
        checkout: {
          gatewayOrderId: gateway.gatewayOrderId,
          keyId: gateway.keyId,
          amountPaise: gateway.amountPaise,
          currency: gateway.currency,
          mode: gateway.mode,
        },
      });
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('POST /api/orders/checkout error:', err);
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to start Razorpay checkout. Please try again.',
      });
    }
  });

  // Retry payment for an unpaid / failed / issue order owned by guest session
  app.post('/api/orders/:id/retry-payment', async (req, res) => {
    try {
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, false);
      const orderId = req.params.id;
      if (!guestSessionId) {
        res.status(401).json({ error: 'Guest session expired. Please place a new order.' });
        return;
      }

      const existing = await db.queryOne<{
        id: string;
        guest_session_id: string | null;
        payment_status: string;
        total_paise: number;
      }>(`SELECT id, guest_session_id, payment_status, total_paise FROM orders WHERE id = $1`, [
        orderId,
      ]);

      if (!existing || existing.guest_session_id !== guestSessionId) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (existing.payment_status === 'paid') {
        res.status(409).json({ error: 'This order is already paid.' });
        return;
      }

      const settings = await getStoreSettings(db);
      if (!settings.acceptingOrders) {
        res.status(409).json({ error: 'Kitchen is currently paused and not accepting new orders.' });
        return;
      }

      // Check item availability again before allowing retry
      const unavailable = await db.query<{ item_name_snapshot: string }>(
        `SELECT oi.item_name_snapshot
         FROM order_items oi
         JOIN menu_items m ON m.id = oi.menu_item_id
         WHERE oi.order_id = $1 AND (m.is_available = $2 OR m.is_available IS NULL)`,
        [orderId, db.dialect === 'postgres' ? false : 0]
      );
      if (unavailable.length > 0) {
        res.status(409).json({
          error: `${unavailable[0].item_name_snapshot} just went out of stock. Please start a fresh order.`,
        });
        return;
      }

      const gateway = await createGatewayOrder(orderId, Number(existing.total_paise));
      const nowIso = new Date().toISOString();

      await db.transaction(async (tx) => {
        await tx.execute(`UPDATE orders SET payment_status = 'pending', updated_at = $1 WHERE id = $2`, [
          nowIso,
          orderId,
        ]);
        await tx.execute(
          `INSERT INTO payments (
             order_id, gateway, gateway_order_id, amount_paise, currency, state, refund_state, created_at, updated_at
           ) VALUES ($1, 'razorpay', $2, $3, 'INR', 'created', 'none', $4, $5)`,
          [orderId, gateway.gatewayOrderId, Number(existing.total_paise), nowIso, nowIso]
        );
        await tx.execute(
          `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1, 'payment_retry_started', NULL, NULL, 'student', $2, 'Student initiated payment retry')`,
          [orderId, guestSessionId]
        );
      });

      const orderRow = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
      const [order] = await hydrateOrdersBatched(db, orderRow ? [orderRow] : [], true);

      res.json({
        order,
        checkout: {
          gatewayOrderId: gateway.gatewayOrderId,
          keyId: gateway.keyId,
          amountPaise: gateway.amountPaise,
          currency: gateway.currency,
          mode: gateway.mode,
        },
      });
    } catch (err) {
      console.error('POST /api/orders/:id/retry-payment error:', err);
      res.status(500).json({ error: 'Unable to retry payment right now.' });
    }
  });

  // Mark payment cancelled when customer dismisses Razorpay modal
  app.post('/api/orders/:id/payment-cancelled', async (req, res) => {
    try {
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, false);
      const orderId = req.params.id;
      if (!guestSessionId) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
      }

      const reason =
        typeof req.body?.reason === 'string' && req.body.reason.trim()
          ? req.body.reason.trim().slice(0, 200)
          : 'Payment was cancelled before completion.';

      await db.transaction(async (tx) => {
        const orderRow = await tx.queryOne<{
          id: string;
          guest_session_id: string | null;
          payment_status: string;
        }>(`SELECT id, guest_session_id, payment_status FROM orders WHERE id = $1`, [orderId]);

        if (!orderRow || orderRow.guest_session_id !== guestSessionId) return;
        if (orderRow.payment_status === 'paid') return;

        const nowIso = new Date().toISOString();
        await tx.execute(
          `UPDATE orders SET payment_status = 'failed', updated_at = $1 WHERE id = $2`,
          [nowIso, orderId]
        );
        await tx.execute(
          `UPDATE payments
           SET state = 'failed', error_reason = $1, updated_at = $2
           WHERE order_id = $3 AND state = 'created'`,
          [reason, nowIso, orderId]
        );
        await tx.execute(
          `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1, 'payment_cancelled', NULL, NULL, 'student', $2, $3)`,
          [orderId, guestSessionId, reason]
        );
      });

      const orderRow = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
      if (!orderRow || orderRow.guest_session_id !== guestSessionId) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      const [order] = await hydrateOrdersBatched(db, [orderRow], true);
      res.json({ order });
    } catch (err) {
      console.error('POST /api/orders/:id/payment-cancelled error:', err);
      res.status(500).json({ error: 'Failed to update cancelled payment status.' });
    }
  });

  // Verify Razorpay payment signature & capture status server-side
  app.post('/api/payments/verify', async (req, res) => {
    try {
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, false);
      if (!guestSessionId) {
        res.status(401).json({ error: 'Session missing.' });
        return;
      }

      const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId : '';
      const gatewayOrderId =
        typeof req.body?.razorpayOrderId === 'string' ? req.body.razorpayOrderId : '';
      let gatewayPaymentId =
        typeof req.body?.razorpayPaymentId === 'string' ? req.body.razorpayPaymentId : '';
      let gatewaySignature =
        typeof req.body?.razorpaySignature === 'string' ? req.body.razorpaySignature : '';

      const cfg = getRazorpayConfig();
      const sandboxOutcome =
        cfg.mode === 'sandbox' && !isProduction()
          ? (req.body?.sandboxOutcome as 'captured' | 'failed' | 'mismatch' | undefined)
          : undefined;

      if (cfg.mode === 'sandbox' && !isProduction()) {
        if (!gatewayPaymentId) {
          gatewayPaymentId = `pay_sandbox_${crypto.randomBytes(6).toString('hex')}`;
        }
        if (!gatewaySignature && sandboxOutcome !== 'failed') {
          gatewaySignature = createSandboxSignature(gatewayOrderId, gatewayPaymentId);
        }
      }

      if (!orderId || !gatewayOrderId) {
        res.status(400).json({ error: 'Missing orderId or razorpayOrderId.' });
        return;
      }

      const orderRow = await db.queryOne<{
        id: string;
        guest_session_id: string | null;
        total_paise: number;
        payment_status: string;
        order_number: number | null;
      }>(
        `SELECT id, guest_session_id, total_paise, payment_status, order_number FROM orders WHERE id = $1`,
        [orderId]
      );

      if (!orderRow || orderRow.guest_session_id !== guestSessionId) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const paymentRow = await db.queryOne<{
        id: number;
        gateway_order_id: string | null;
        state: string;
      }>(
        `SELECT id, gateway_order_id, state FROM payments WHERE order_id = $1 AND gateway_order_id = $2`,
        [orderId, gatewayOrderId]
      );

      if (!paymentRow) {
        res.status(404).json({ error: 'Payment record not found for this order.' });
        return;
      }

      // Already paid idempotently
      if (orderRow.payment_status === 'paid' && orderRow.order_number != null) {
        const fullRow = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
        const [hydrated] = await hydrateOrdersBatched(db, fullRow ? [fullRow] : [], true);
        res.json({ ok: true, order: hydrated });
        return;
      }

      // 1. Verify HMAC signature (unless simulated failure in sandbox)
      const sigOk =
        sandboxOutcome === 'failed'
          ? false
          : verifyCheckoutSignature(gatewayOrderId, gatewayPaymentId, gatewaySignature, cfg.mode);

      if (!sigOk) {
        const reason =
          sandboxOutcome === 'failed'
            ? 'Payment failed in Razorpay Test Mode sandbox.'
            : 'Invalid Razorpay payment signature. Order was not marked paid.';

        await db.transaction(async (tx) => {
          const nowIso = new Date().toISOString();
          const newOrderPayStatus = sandboxOutcome === 'failed' ? 'failed' : 'issue';
          const newPayState = sandboxOutcome === 'failed' ? 'failed' : 'mismatch';
          await tx.execute(
            `UPDATE payments
             SET gateway_payment_id = COALESCE($1, gateway_payment_id),
                 state = $2,
                 error_reason = $3,
                 updated_at = $4
             WHERE id = $5`,
            [gatewayPaymentId || null, newPayState, reason, nowIso, paymentRow.id]
          );
          await tx.execute(
            `UPDATE orders SET payment_status = $1, updated_at = $2 WHERE id = $3`,
            [newOrderPayStatus, nowIso, orderId]
          );
          await tx.execute(
            `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
             VALUES ($1, 'payment_verification_failed', NULL, NULL, 'system', $2, $3)`,
            [orderId, guestSessionId, reason]
          );
        });

        const updatedRow = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
        const [hydrated] = await hydrateOrdersBatched(db, updatedRow ? [updatedRow] : [], true);
        res.status(422).json({ ok: false, error: reason, order: hydrated });
        return;
      }

      // 2. Confirm directly with Razorpay API that payment is captured, in INR, and matches exact order amount
      const verified = await verifyGatewayPaymentDetails({
        gatewayOrderId,
        gatewayPaymentId,
        expectedAmountPaise: Number(orderRow.total_paise),
        sandboxOutcome,
      });

      if (!verified.ok) {
        await db.transaction(async (tx) => {
          const nowIso = new Date().toISOString();
          const newOrderPayStatus = verified.state === 'mismatch' ? 'issue' : 'failed';
          await tx.execute(
            `UPDATE payments
             SET gateway_payment_id = $1,
                 gateway_signature = $2,
                 state = $3,
                 error_reason = $4,
                 raw_meta_json = $5,
                 updated_at = $6
             WHERE id = $7`,
            [
              gatewayPaymentId,
              gatewaySignature,
              verified.state,
              verified.reason || 'Payment verification failed.',
              verified.rawMeta ? JSON.stringify(verified.rawMeta) : null,
              nowIso,
              paymentRow.id,
            ]
          );
          await tx.execute(
            `UPDATE orders SET payment_status = $1, updated_at = $2 WHERE id = $3`,
            [newOrderPayStatus, nowIso, orderId]
          );
          await tx.execute(
            `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
             VALUES ($1, 'payment_issue', NULL, NULL, 'system', $2, $3)`,
            [orderId, guestSessionId, verified.reason || 'Verification mismatch']
          );
        });

        const updatedRow = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
        const [hydrated] = await hydrateOrdersBatched(db, updatedRow ? [updatedRow] : [], true);
        res.status(422).json({
          ok: false,
          error: verified.reason || 'Payment could not be verified.',
          order: hydrated,
        });
        return;
      }

      // 3. Payment verified & captured! Assign sequential order number and mark paid atomically.
      const finalOrder = await db.transaction(async (tx) => {
        const lockedOrder = await tx.queryOne<{
          id: string;
          order_number: number | null;
          payment_status: string;
        }>(`SELECT id, order_number, payment_status FROM orders WHERE id = $1`, [orderId]);

        let orderNumber = lockedOrder?.order_number ?? null;
        if (orderNumber == null) {
          orderNumber = await assignNextOrderNumber(tx);
        }

        const nowIso = new Date().toISOString();
        await tx.execute(
          `UPDATE payments
           SET gateway_payment_id = $1,
               gateway_signature = $2,
               state = 'captured',
               error_reason = NULL,
               raw_meta_json = $3,
               updated_at = $4
           WHERE id = $5`,
          [
            gatewayPaymentId,
            gatewaySignature,
            verified.rawMeta ? JSON.stringify(verified.rawMeta) : null,
            nowIso,
            paymentRow.id,
          ]
        );
        await tx.execute(
          `UPDATE orders
           SET order_number = $1,
               payment_status = 'paid',
               status = 'placed',
               updated_at = $2
           WHERE id = $3`,
          [orderNumber, nowIso, orderId]
        );
        await tx.execute(
          `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1, 'payment_captured', NULL, 'placed', 'system', $2, $3)`,
          [orderId, guestSessionId, `Order #${orderNumber} confirmed and sent to kitchen queue`]
        );

        const row = await tx.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
        const [hydrated] = await hydrateOrdersBatched(tx, row ? [row] : [], true);
        return hydrated;
      });

      res.json({ ok: true, order: finalOrder });
    } catch (err) {
      console.error('POST /api/payments/verify error:', err);
      res.status(500).json({ error: 'Unable to verify payment right now. Please try again.' });
    }
  });

  // Student guest-session orders list
  app.get('/api/orders/my', async (req, res) => {
    try {
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, false);
      if (!guestSessionId) {
        res.json({ orders: [] });
        return;
      }
      const rows = await db.query<any>(
        `SELECT * FROM orders WHERE guest_session_id = $1 ORDER BY placed_at DESC LIMIT 20`,
        [guestSessionId]
      );
      const orders = await hydrateOrdersBatched(db, rows, true);
      res.json({ orders });
    } catch (err) {
      console.error('GET /api/orders/my error:', err);
      res.status(500).json({ error: 'Failed to load your orders.' });
    }
  });

  // Student lookup by Order Number + Phone Number (works across refreshes/devices without student login)
  app.post('/api/orders/lookup', async (req, res) => {
    try {
      const orderNumber = Number(req.body?.orderNumber);
      const phone = normalizePhone(
        typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : ''
      );
      if (!Number.isInteger(orderNumber) || orderNumber <= 0 || !phone) {
        res.status(400).json({
          error: 'Enter both a valid order number and the 10-digit phone number used at checkout.',
        });
        return;
      }

      const row = await db.queryOne<any>(
        `SELECT * FROM orders WHERE order_number = $1 AND customer_phone = $2`,
        [orderNumber, phone]
      );
      if (!row) {
        res.status(404).json({ error: 'No matching order found for that order number and phone.' });
        return;
      }
      // Attach guest session so polling via GET /api/orders/:id also succeeds cleanly
      const guestSessionId = await getOrCreateGuestSessionId(db, req, res, true);
      if (guestSessionId && !row.guest_session_id) {
        await db.execute(`UPDATE orders SET guest_session_id = $1 WHERE id = $2`, [
          guestSessionId,
          row.id,
        ]);
      }

      const [order] = await hydrateOrdersBatched(db, [row], true);
      res.json({ order });
    } catch (err) {
      console.error('POST /api/orders/lookup error:', err);
      res.status(500).json({ error: 'Unable to look up order.' });
    }
  });

  // Fetch single order (authorized by owning guest session OR operator session)
  app.get('/api/orders/:id', async (req, res) => {
    try {
      const orderId = req.params.id;
      const [guestSessionId, operator] = await Promise.all([
        getOrCreateGuestSessionId(db, req, res, false),
        getOperatorFromRequest(db, req),
      ]);

      const row = await db.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
      if (!row) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      const isOwner = Boolean(guestSessionId && row.guest_session_id === guestSessionId);
      if (!isOwner && !operator) {
        res.status(403).json({ error: 'Access denied for this order.' });
        return;
      }

      const [order] = await hydrateOrdersBatched(db, [row], true);
      res.json({ order });
    } catch (err) {
      console.error('GET /api/orders/:id error:', err);
      res.status(500).json({ error: 'Failed to load order details.' });
    }
  });

  // ---------------- OPERATOR AUTH ----------------

  app.get('/api/operator/auth/status', async (req, res) => {
    try {
      const operator = await getOperatorFromRequest(db, req);
      const envConfigured = hasEnvOperatorConfig();
      let needsSetup = false;

      if (!envConfigured) {
        const countRow = await db.queryOne<{ cnt: number | string }>(
          `SELECT COUNT(*) AS cnt FROM users WHERE role = 'operator'`
        );
        needsSetup = Number(countRow?.cnt ?? 0) === 0;
      }

      res.json({
        authenticated: Boolean(operator),
        operator,
        needsSetup,
        envConfigured,
      });
    } catch (err) {
      console.error('GET /api/operator/auth/status error:', err);
      res.status(500).json({ error: 'Failed to check operator authentication.' });
    }
  });

  app.post('/api/operator/auth/setup', async (req, res) => {
    try {
      if (hasEnvOperatorConfig()) {
        res.status(403).json({ error: 'Operator credentials are managed by server environment.' });
        return;
      }

      const email =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !email.includes('@') || email.length > 120) {
        res.status(400).json({ error: 'Please enter a valid operator email address.' });
        return;
      }
      if (name.length < 2 || name.length > 60) {
        res.status(400).json({ error: 'Please enter an operator name.' });
        return;
      }
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Password must be at least 6 characters.' });
        return;
      }

      const userId = await db.transaction(async (tx) => {
        const countRow = await tx.queryOne<{ cnt: number | string }>(
          `SELECT COUNT(*) AS cnt FROM users WHERE role = 'operator'`
        );
        if (Number(countRow?.cnt ?? 0) > 0) {
          throw new CheckoutValidationError('Operator account has already been claimed.', 403);
        }

        const passwordHash = hashPassword(password);
        await tx.execute(
          `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, 'operator')`,
          [email, name, passwordHash]
        );
        const created = await tx.queryOne<{ id: number }>(
          `SELECT id FROM users WHERE email = $1`,
          [email]
        );
        if (!created) throw new Error('Failed to create operator user.');
        return Number(created.id);
      });

      const token = await createOperatorSession(db, req, res, userId);
      res.status(201).json({
        authenticated: true,
        operator: { id: userId, email, name, role: 'operator' },
        token,
      });
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('POST /api/operator/auth/setup error:', err);
      res.status(500).json({ error: 'Failed to initialize operator account.' });
    }
  });

  app.post('/api/operator/auth/login', async (req, res) => {
    try {
      const email =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      if (hasEnvOperatorConfig()) {
        const envEmail = process.env.OPERATOR_EMAIL!.trim().toLowerCase();
        const envPassword = process.env.OPERATOR_PASSWORD!;
        const emailMatch = email === envEmail;
        const passBufA = crypto.createHash('sha256').update(password).digest();
        const passBufB = crypto.createHash('sha256').update(envPassword).digest();
        const passMatch = crypto.timingSafeEqual(passBufA, passBufB);

        if (!emailMatch || !passMatch) {
          res.status(401).json({ error: 'Invalid operator email or password.' });
          return;
        }
      }

      const user = await db.queryOne<{
        id: number;
        email: string;
        name: string;
        password_hash: string;
        role: string;
      }>(`SELECT id, email, name, password_hash, role FROM users WHERE email = $1 AND role = 'operator'`, [
        email,
      ]);

      if (!user || !verifyPassword(password, user.password_hash)) {
        res.status(401).json({ error: 'Invalid operator email or password.' });
        return;
      }

      const token = await createOperatorSession(db, req, res, Number(user.id));
      res.json({
        authenticated: true,
        operator: {
          id: Number(user.id),
          email: user.email,
          name: user.name,
          role: 'operator',
        },
        token,
      });
    } catch (err) {
      console.error('POST /api/operator/auth/login error:', err);
      res.status(500).json({ error: 'Sign in failed. Please try again.' });
    }
  });

  app.post('/api/operator/auth/logout', async (req, res) => {
    try {
      await revokeOperatorSession(db, req, res);
      res.json({ ok: true });
    } catch (err) {
      console.error('POST /api/operator/auth/logout error:', err);
      res.status(500).json({ error: 'Failed to sign out.' });
    }
  });

  // Operator middleware
  const requireOperator = async (
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const operator = await getOperatorFromRequest(db, req);
      if (!operator) {
        res.status(401).json({ error: 'Operator authentication required.' });
        return;
      }
      (req as Request & { operatorUser?: typeof operator }).operatorUser = operator;
      next();
    } catch (err) {
      console.error('Operator auth check error:', err);
      res.status(500).json({ error: 'Authentication verification failed.' });
    }
  };

  // Batched operator dashboard
  app.get('/api/operator/dashboard', requireOperator, async (_req, res) => {
    try {
      const dashboard = await getOperatorDashboard(db);
      res.json(dashboard);
    } catch (err) {
      console.error('GET /api/operator/dashboard error:', err);
      res.status(500).json({ error: 'Failed to load operator dashboard.' });
    }
  });

  // Toggle accepting orders
  app.patch('/api/operator/settings', requireOperator, async (req, res) => {
    try {
      const acceptingOrders = req.body?.acceptingOrders;
      if (typeof acceptingOrders !== 'boolean') {
        res.status(400).json({ error: 'acceptingOrders boolean is required.' });
        return;
      }
      await db.execute(
        `UPDATE settings SET value = $1, updated_at = $2 WHERE key = 'accepting_orders'`,
        [acceptingOrders ? 'true' : 'false', new Date().toISOString()]
      );
      const settings = await getStoreSettings(db);
      res.json({ settings });
    } catch (err) {
      console.error('PATCH /api/operator/settings error:', err);
      res.status(500).json({ error: 'Failed to update store settings.' });
    }
  });

  // Update order status (Placed -> Preparing -> Ready for pickup -> Collected)
  app.patch('/api/operator/orders/:id/status', requireOperator, async (req, res) => {
    try {
      const operator = (req as Request & { operatorUser: { id: number } }).operatorUser;
      const orderId = req.params.id;
      const toStatus = req.body?.status as OrderStatus;

      if (!VALID_ORDER_STATUSES.includes(toStatus)) {
        res.status(400).json({ error: 'Invalid order status.' });
        return;
      }

      const updatedOrder = await db.transaction(async (tx) => {
        const row = await tx.queryOne<{
          id: string;
          status: string;
          payment_status: string;
        }>(`SELECT id, status, payment_status FROM orders WHERE id = $1`, [orderId]);

        if (!row) {
          throw new CheckoutValidationError('Order not found.', 404);
        }
        if (row.payment_status !== 'paid') {
          throw new CheckoutValidationError(
            'Cannot advance an order without verified captured payment.',
            409
          );
        }

        const nowIso = new Date().toISOString();
        await tx.execute(`UPDATE orders SET status = $1, updated_at = $2 WHERE id = $3`, [
          toStatus,
          nowIso,
          orderId,
        ]);
        if (toStatus === 'ready_for_pickup' || toStatus === 'collected') {
          await tx.execute(
            `UPDATE order_items SET made_quantity = quantity WHERE order_id = $1`,
            [orderId]
          );
        } else if (toStatus === 'placed') {
          await tx.execute(`UPDATE order_items SET made_quantity = 0 WHERE order_id = $1`, [
            orderId,
          ]);
        }
        await tx.execute(
          `INSERT INTO order_events (order_id, event_type, from_status, to_status, actor_type, actor_id, note)
           VALUES ($1, 'status_changed', $2, $3, 'operator', $4, $5)`,
          [
            orderId,
            row.status,
            toStatus,
            String(operator.id),
            `Status updated from ${row.status} to ${toStatus}`,
          ]
        );

        const refreshed = await tx.queryOne<any>(`SELECT * FROM orders WHERE id = $1`, [orderId]);
        const [hydrated] = await hydrateOrdersBatched(tx, refreshed ? [refreshed] : [], false);
        return hydrated;
      });

      res.json({ order: updatedOrder });
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('PATCH /api/operator/orders/:id/status error:', err);
      res.status(500).json({ error: 'Failed to update order status.' });
    }
  });

  // Batch kitchen prep progress (+1 Made / -1 Undo, FIFO across open paid orders)
  app.post('/api/operator/prep/adjust', requireOperator, async (req, res) => {
    try {
      const operator = (req as Request & { operatorUser: { id: number } }).operatorUser;
      const menuItemId = Number(req.body?.menuItemId);
      const portion = req.body?.portion as PortionType;
      const delta = Number(req.body?.delta);

      if (
        !Number.isInteger(menuItemId) ||
        menuItemId <= 0 ||
        !['single', 'half', 'full'].includes(portion) ||
        (delta !== 1 && delta !== -1)
      ) {
        res.status(400).json({
          error: 'Valid menuItemId, portion (single/half/full), and delta (1 or -1) are required.',
        });
        return;
      }

      const result = await adjustKitchenPrepItem(
        db,
        operator.id,
        menuItemId,
        portion,
        delta as 1 | -1
      );
      res.json(result);
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('POST /api/operator/prep/adjust error:', err);
      res.status(500).json({ error: 'Failed to update kitchen prep progress.' });
    }
  });

  // Create dummy test orders for prototyping/testing the Prep Board
  app.post('/api/operator/prep/dummy-orders', requireOperator, async (req, res) => {
    try {
      const operator = (req as Request & { operatorUser: { id: number } }).operatorUser;
      const rawCount = req.body?.count == null ? 1 : Number(req.body.count);
      if (!Number.isInteger(rawCount) || rawCount < 1 || rawCount > 5) {
        res.status(400).json({ error: 'Test order count must be an integer between 1 and 5.' });
        return;
      }
      const result = await createDummyPrepOrders(db, operator.id, rawCount);
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('POST /api/operator/prep/dummy-orders error:', err);
      res.status(500).json({ error: 'Failed to create test orders.' });
    }
  });

  // Clear only operator-created dummy test orders (never deletes real student orders)
  app.delete('/api/operator/prep/dummy-orders', requireOperator, async (_req, res) => {
    try {
      const result = await clearDummyPrepOrders(db);
      res.json(result);
    } catch (err) {
      console.error('DELETE /api/operator/prep/dummy-orders error:', err);
      res.status(500).json({ error: 'Failed to clear test orders.' });
    }
  });

  // Toggle menu item availability (In stock / Out of stock)
  app.patch('/api/operator/menu/:id/availability', requireOperator, async (req, res) => {
    try {
      const operator = (req as Request & { operatorUser: { id: number } }).operatorUser;
      const itemId = Number(req.params.id);
      const isAvailable = req.body?.isAvailable;

      if (!Number.isInteger(itemId) || typeof isAvailable !== 'boolean') {
        res.status(400).json({ error: 'Valid item ID and isAvailable boolean are required.' });
        return;
      }

      const updatedItem = await db.transaction(async (tx) => {
        const existing = await tx.queryOne<{ id: number; is_available: unknown; name: string }>(
          `SELECT id, is_available, name FROM menu_items WHERE id = $1`,
          [itemId]
        );
        if (!existing) {
          throw new CheckoutValidationError('Menu item not found.', 404);
        }

        const prevBool =
          existing.is_available === true ||
          existing.is_available === 1 ||
          existing.is_available === '1';

        await tx.execute(
          `UPDATE menu_items SET is_available = $1, updated_at = $2 WHERE id = $3`,
          [isAvailable, new Date().toISOString(), itemId]
        );
        await tx.execute(
          `INSERT INTO inventory_events (menu_item_id, previous_available, new_available, actor_user_id, note)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            itemId,
            prevBool,
            isAvailable,
            operator.id,
            `${existing.name} marked ${isAvailable ? 'In stock' : 'Out of stock'}`,
          ]
        );

        const menu = await getMenuData(tx);
        return menu.items.find((m) => m.id === itemId) || null;
      });

      res.json({ item: updatedItem });
    } catch (err) {
      if (err instanceof CheckoutValidationError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('PATCH /api/operator/menu/:id/availability error:', err);
      res.status(500).json({ error: 'Failed to update item availability.' });
    }
  });

  // Frontend serving: Vite middleware in dev, static dist in prod
  if (!isProduction()) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1h', index: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const host = process.env.HOST || '0.0.0.0';

  app.listen(port, host, () => {
    console.log(`HOT MESS server running on http://${host}:${port} (${db.dialect})`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
