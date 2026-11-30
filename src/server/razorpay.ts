import crypto from 'crypto';
import { isProduction } from './db';
import { RazorpayMode } from '../types';

// Ephemeral in-memory HMAC secret used ONLY for local dev sandbox simulation
// when RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not configured.
const LOCAL_SANDBOX_SECRET = crypto.randomBytes(32).toString('hex');

export function getRazorpayConfig(): {
  mode: RazorpayMode;
  keyId: string | null;
  keySecret: string | null;
  webhookSecret: string | null;
} {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;

  if (keyId && keySecret) {
    return { mode: 'live_test', keyId, keySecret, webhookSecret };
  }
  if (isProduction()) {
    return { mode: 'unconfigured', keyId: null, keySecret: null, webhookSecret };
  }
  return { mode: 'sandbox', keyId: 'rzp_test_sandbox', keySecret: null, webhookSecret };
}

export interface CreateGatewayOrderResult {
  gatewayOrderId: string;
  keyId: string;
  amountPaise: number;
  currency: string;
  mode: RazorpayMode;
}

export async function createGatewayOrder(
  internalOrderId: string,
  amountPaise: number
): Promise<CreateGatewayOrderResult> {
  const cfg = getRazorpayConfig();

  if (cfg.mode === 'unconfigured') {
    throw new Error('Razorpay payment credentials are not configured on the server.');
  }

  if (cfg.mode === 'sandbox') {
    const rand = crypto.randomBytes(6).toString('hex');
    return {
      gatewayOrderId: `order_sandbox_${rand}`,
      keyId: cfg.keyId!,
      amountPaise,
      currency: 'INR',
      mode: 'sandbox',
    };
  }

  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt: internalOrderId.slice(0, 40),
        payment_capture: 1,
        notes: {
          internal_order_id: internalOrderId,
          brand: 'HOT MESS',
        },
      }),
      signal: controller.signal,
    });

    const data = (await response.json()) as {
      id?: string;
      amount?: number;
      currency?: string;
      error?: { description?: string };
    };

    if (!response.ok || !data.id) {
      throw new Error(data.error?.description || 'Failed to create Razorpay order.');
    }

    return {
      gatewayOrderId: data.id,
      keyId: cfg.keyId!,
      amountPaise: Number(data.amount ?? amountPaise),
      currency: data.currency || 'INR',
      mode: 'live_test',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function createSandboxSignature(gatewayOrderId: string, gatewayPaymentId: string): string {
  return crypto
    .createHmac('sha256', LOCAL_SANDBOX_SECRET)
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');
}

export function verifyCheckoutSignature(
  gatewayOrderId: string,
  gatewayPaymentId: string,
  signature: string,
  mode: RazorpayMode
): boolean {
  const cfg = getRazorpayConfig();
  const secret = mode === 'sandbox' ? LOCAL_SANDBOX_SECRET : cfg.keySecret;
  if (!secret || !signature) return false;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export interface VerifiedPaymentInfo {
  ok: boolean;
  state: 'captured' | 'failed' | 'mismatch';
  amountPaise: number;
  currency: string;
  reason?: string;
  rawMeta?: unknown;
}

export async function verifyGatewayPaymentDetails(params: {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  expectedAmountPaise: number;
  sandboxSimulatedAmountPaise?: number;
  sandboxOutcome?: 'captured' | 'failed' | 'mismatch';
}): Promise<VerifiedPaymentInfo> {
  const cfg = getRazorpayConfig();

  if (cfg.mode === 'sandbox') {
    if (params.sandboxOutcome === 'failed') {
      return {
        ok: false,
        state: 'failed',
        amountPaise: params.expectedAmountPaise,
        currency: 'INR',
        reason: 'Payment failed or was cancelled by customer.',
      };
    }
    const simulatedAmount =
      params.sandboxOutcome === 'mismatch'
        ? params.expectedAmountPaise - 1000
        : (params.sandboxSimulatedAmountPaise ?? params.expectedAmountPaise);
    if (simulatedAmount !== params.expectedAmountPaise) {
      return {
        ok: false,
        state: 'mismatch',
        amountPaise: simulatedAmount,
        currency: 'INR',
        reason: `Paid amount (₹${(simulatedAmount / 100).toFixed(0)}) does not match order total (₹${(params.expectedAmountPaise / 100).toFixed(0)}).`,
      };
    }
    return {
      ok: true,
      state: 'captured',
      amountPaise: simulatedAmount,
      currency: 'INR',
      rawMeta: { sandbox: true, status: 'captured' },
    };
  }

  if (cfg.mode === 'unconfigured' || !cfg.keyId || !cfg.keySecret) {
    return {
      ok: false,
      state: 'failed',
      amountPaise: 0,
      currency: 'INR',
      reason: 'Razorpay credentials not configured.',
    };
  }

  const auth = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.gatewayPaymentId)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Basic ${auth}`,
        },
        signal: controller.signal,
      }
    );

    const payment = (await response.json()) as {
      id?: string;
      status?: string;
      amount?: number;
      currency?: string;
      order_id?: string;
      error?: { description?: string };
    };

    if (!response.ok || !payment.id) {
      return {
        ok: false,
        state: 'failed',
        amountPaise: 0,
        currency: 'INR',
        reason: payment.error?.description || 'Unable to verify payment with Razorpay.',
        rawMeta: payment,
      };
    }

    const paidAmount = Number(payment.amount ?? 0);
    const currency = String(payment.currency || '').toUpperCase();

    if (payment.order_id !== params.gatewayOrderId) {
      return {
        ok: false,
        state: 'mismatch',
        amountPaise: paidAmount,
        currency,
        reason: 'Payment order ID does not match checkout order.',
        rawMeta: payment,
      };
    }

    if (currency !== 'INR') {
      return {
        ok: false,
        state: 'mismatch',
        amountPaise: paidAmount,
        currency,
        reason: `Unsupported currency ${currency}; expected INR.`,
        rawMeta: payment,
      };
    }

    if (paidAmount !== params.expectedAmountPaise) {
      return {
        ok: false,
        state: 'mismatch',
        amountPaise: paidAmount,
        currency,
        reason: `Payment amount mismatch: received ₹${(paidAmount / 100).toFixed(2)}, expected ₹${(params.expectedAmountPaise / 100).toFixed(2)}.`,
        rawMeta: payment,
      };
    }

    if (payment.status !== 'captured') {
      return {
        ok: false,
        state: 'failed',
        amountPaise: paidAmount,
        currency,
        reason: `Payment is not captured (current status: ${payment.status || 'unknown'}).`,
        rawMeta: payment,
      };
    }

    return {
      ok: true,
      state: 'captured',
      amountPaise: paidAmount,
      currency,
      rawMeta: {
        id: payment.id,
        status: payment.status,
        amount: payment.amount,
        currency: payment.currency,
        order_id: payment.order_id,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}
