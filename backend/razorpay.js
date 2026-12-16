const crypto = require("crypto");
const Razorpay = require("razorpay");
const db = require("./database");
const { PLAN_CONFIG } = require("./auth");

let razorpayInstance = null;

function getRazorpayClient() {
  if (razorpayInstance) return razorpayInstance;
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return null;
  }
  razorpayInstance = new Razorpay({
    key_id: keyId,
    key_secret: keySecret,
  });
  return razorpayInstance;
}

function getPlanDetails(planCode) {
  const normalized = String(planCode || "").trim().toLowerCase();
  if (normalized === "monthly" || normalized === "two_months") {
    return { code: normalized, ...PLAN_CONFIG[normalized] };
  }
  return null;
}

async function createPlanOrder(userId, planCode) {
  const plan = getPlanDetails(planCode);
  if (!plan) {
    return { status: 400, error: "Invalid plan selected. Choose 'monthly' or 'two_months'." };
  }

  const rzp = getRazorpayClient();
  if (!rzp) {
    return {
      status: 503,
      error: "Razorpay keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on the server.",
    };
  }

  const shortUserId = String(userId).replace(/-/g, "").slice(0, 8);
  const receipt = `sv_${shortUserId}_${Date.now()}`.slice(0, 40);

  const order = await rzp.orders.create({
    amount: plan.amountPaise,
    currency: "INR",
    receipt,
    notes: {
      userId: String(userId),
      planCode: plan.code,
    },
  });

  await db.query(
    `INSERT INTO payment_orders (
      user_id,
      plan_code,
      amount_paise,
      currency,
      razorpay_order_id,
      status
    )
    VALUES ($1, $2, $3, 'INR', $4, 'created')`,
    [userId, plan.code, plan.amountPaise, order.id]
  );

  return {
    status: 201,
    data: {
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      planCode: plan.code,
      planLabel: plan.label,
      keyId: process.env.RAZORPAY_KEY_ID,
    },
  };
}

function verifyPaymentSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return false;
  }
  const payload = `${razorpay_order_id}|${razorpay_payment_id}`;
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  const actualBuf = Buffer.from(String(razorpay_signature), "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

async function activatePaidPlanForOrder(orderRow, paymentId, signature) {
  const plan = getPlanDetails(orderRow.plan_code);
  if (!plan) {
    throw new Error(`Unsupported plan_code in order: ${orderRow.plan_code}`);
  }

  const client = await db.getClient();
  try {
    await client.query("BEGIN");

    await client.query(
      `UPDATE payment_orders
       SET status = 'paid',
           razorpay_payment_id = COALESCE($1, razorpay_payment_id),
           razorpay_signature = COALESCE($2, razorpay_signature),
           paid_at = COALESCE(paid_at, NOW())
       WHERE id = $3`,
      [paymentId || null, signature || null, orderRow.id]
    );

    const userRes = await client.query(
      `UPDATE users
       SET plan_code = $2,
           daily_limit_seconds = $3,
           plan_started_at = NOW(),
           plan_expires_at = NOW() + ($4 || ' days')::INTERVAL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, plan_code, daily_limit_seconds, plan_expires_at`,
      [orderRow.user_id, plan.code, plan.dailyLimitSeconds, plan.validityDays]
    );

    await client.query("COMMIT");
    return {
      planCode: plan.code,
      planLabel: plan.label,
      user: userRes.rows[0],
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function verifyAndFulfillPayment(userId, body) {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = body || {};

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return { status: 400, error: "Missing Razorpay payment verification fields." };
  }

  const isValid = verifyPaymentSignature({
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature,
  });

  if (!isValid) {
    await db.query(
      `UPDATE payment_orders
       SET status = 'failed'
       WHERE razorpay_order_id = $1 AND user_id = $2`,
      [razorpay_order_id, userId]
    );
    return { status: 400, error: "Invalid Razorpay payment signature." };
  }

  const orderRes = await db.query(
    `SELECT id, user_id, plan_code, amount_paise, status
     FROM payment_orders
     WHERE razorpay_order_id = $1 AND user_id = $2`,
    [razorpay_order_id, userId]
  );

  if (orderRes.rows.length === 0) {
    return { status: 404, error: "Payment order not found for this user." };
  }

  const orderRow = orderRes.rows[0];
  if (orderRow.status === "paid") {
    const plan = getPlanDetails(orderRow.plan_code);
    return {
      status: 200,
      data: {
        message: "Payment already verified and plan active.",
        planCode: orderRow.plan_code,
        planLabel: plan?.label || orderRow.plan_code,
      },
    };
  }

  const result = await activatePaidPlanForOrder(orderRow, razorpay_payment_id, razorpay_signature);
  return {
    status: 200,
    data: {
      message: "Payment verified and plan upgraded successfully!",
      ...result,
    },
  };
}

function verifyWebhookSignature(rawBodyBuffer, signatureHeader) {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret || !rawBodyBuffer || !signatureHeader) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBodyBuffer)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const actualBuf = Buffer.from(String(signatureHeader), "utf8");
  if (expectedBuf.length !== actualBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

async function handleRazorpayWebhook(rawBodyBuffer, signatureHeader) {
  if (!verifyWebhookSignature(rawBodyBuffer, signatureHeader)) {
    return { status: 400, error: "Invalid Razorpay webhook signature." };
  }

  let event;
  try {
    event = JSON.parse(rawBodyBuffer.toString("utf8"));
  } catch (_) {
    return { status: 400, error: "Invalid webhook JSON payload." };
  }

  const eventType = event?.event;
  if (eventType === "order.paid" || eventType === "payment.captured") {
    const orderEntity = event?.payload?.order?.entity;
    const paymentEntity = event?.payload?.payment?.entity;
    const razorpayOrderId = orderEntity?.id || paymentEntity?.order_id;
    const paymentId = paymentEntity?.id || null;

    if (razorpayOrderId) {
      const orderRes = await db.query(
        `SELECT id, user_id, plan_code, amount_paise, status
         FROM payment_orders
         WHERE razorpay_order_id = $1`,
        [razorpayOrderId]
      );

      if (orderRes.rows.length > 0 && orderRes.rows[0].status !== "paid") {
        await activatePaidPlanForOrder(orderRes.rows[0], paymentId, null);
      }
    }
  }

  return { status: 200, data: { received: true } };
}

module.exports = {
  getPlanDetails,
  createPlanOrder,
  verifyPaymentSignature,
  verifyAndFulfillPayment,
  handleRazorpayWebhook,
};
