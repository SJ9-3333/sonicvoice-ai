const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("./database");

const JWT_SECRET = process.env.JWT_SECRET || "dev_jwt_secret_change_in_production";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

const PLAN_CONFIG = {
  free: {
    label: "Free Plan",
    dailyLimitSeconds: 180, // 3 min/day
    validityDays: 5,
    amountPaise: 0,
  },
  monthly: {
    label: "Monthly Plan",
    dailyLimitSeconds: 900, // 15 min/day
    validityDays: 30,
    amountPaise: 40000, // Rs 400
  },
  two_months: {
    label: "2 Months Plan",
    dailyLimitSeconds: 1200, // 20 min/day
    validityDays: 60,
    amountPaise: 60000, // Rs 600
  },
};

function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
    return res.status(401).json({ error: "Authentication token is missing." });
  }

  try {
    const decoded = verifyToken(parts[1]);
    req.user = {
      id: decoded.sub,
      email: decoded.email,
      name: decoded.name,
    };
    return next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid or expired authentication token." });
  }
}

async function signupUser({ name, email, password }) {
  const cleanName = String(name || "").trim();
  const cleanEmail = String(email || "").trim().toLowerCase();
  const rawPassword = String(password || "");

  if (!cleanName || cleanName.length < 2) {
    return { status: 400, error: "Full name is required (at least 2 characters)." };
  }
  if (!cleanEmail || !cleanEmail.includes("@")) {
    return { status: 400, error: "Please provide a valid email address." };
  }
  if (rawPassword.length < 6) {
    return { status: 400, error: "Password must be at least 6 characters long." };
  }

  const existing = await db.query("SELECT id FROM users WHERE email = $1", [cleanEmail]);
  if (existing.rows.length > 0) {
    return { status: 409, error: "An account with this email already exists." };
  }

  const passwordHash = await bcrypt.hash(rawPassword, 10);
  const verificationToken = crypto.randomBytes(24).toString("hex");
  const freePlan = PLAN_CONFIG.free;

  const insertRes = await db.query(
    `INSERT INTO users (
      name,
      email,
      password_hash,
      email_verified,
      verification_token,
      plan_code,
      daily_limit_seconds,
      plan_started_at,
      plan_expires_at
    )
    VALUES ($1, $2, $3, FALSE, $4, 'free', $5, NOW(), NOW() + ($6 || ' days')::INTERVAL)
    RETURNING id, name, email, email_verified, plan_code, daily_limit_seconds, plan_expires_at`,
    [
      cleanName,
      cleanEmail,
      passwordHash,
      verificationToken,
      freePlan.dailyLimitSeconds,
      freePlan.validityDays,
    ]
  );

  const created = insertRes.rows[0];
  const verifyUrl = `${process.env.APP_URL || "http://localhost:5000"}/api/auth/verify?token=${verificationToken}`;

  return {
    status: 201,
    data: {
      message: "Account created! Please verify your email address to activate all features.",
      verifyUrl,
      user: {
        id: created.id,
        name: created.name,
        email: created.email,
        emailVerified: created.email_verified,
        planCode: created.plan_code,
      },
    },
  };
}

async function loginUser({ email, password }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const rawPassword = String(password || "");

  if (!cleanEmail || !rawPassword) {
    return { status: 400, error: "Email and password are required." };
  }

  const res = await db.query(
    `SELECT id, name, email, password_hash, email_verified, plan_code, daily_limit_seconds, plan_expires_at
     FROM users
     WHERE email = $1`,
    [cleanEmail]
  );

  if (res.rows.length === 0) {
    return { status: 401, error: "Invalid email or password." };
  }

  const user = res.rows[0];
  const isMatch = await bcrypt.compare(rawPassword, user.password_hash);
  if (!isMatch) {
    return { status: 401, error: "Invalid email or password." };
  }

  const token = signToken(user);

  return {
    status: 200,
    data: {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: user.email_verified,
        planCode: user.plan_code,
        dailyLimitSeconds: user.daily_limit_seconds,
        planExpiresAt: user.plan_expires_at,
      },
    },
  };
}

async function verifyEmailToken(token) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) {
    return { status: 400, error: "Verification token is missing." };
  }

  const updated = await db.query(
    `UPDATE users
     SET email_verified = TRUE, verification_token = NULL, updated_at = NOW()
     WHERE verification_token = $1
     RETURNING id, name, email, email_verified`,
    [cleanToken]
  );

  if (updated.rows.length === 0) {
    return { status: 400, error: "Invalid or already used verification token." };
  }

  return {
    status: 200,
    data: {
      message: "Email verified successfully! You can now log in.",
      user: updated.rows[0],
    },
  };
}

async function getAccountSummary(userId) {
  const userRes = await db.query(
    `SELECT id, name, email, email_verified, plan_code, daily_limit_seconds, plan_expires_at
     FROM users
     WHERE id = $1`,
    [userId]
  );

  if (userRes.rows.length === 0) {
    return { status: 404, error: "User account not found." };
  }

  const user = userRes.rows[0];
  let planCode = user.plan_code;
  let dailyLimitSeconds = Number(user.daily_limit_seconds || PLAN_CONFIG.free.dailyLimitSeconds);
  let planExpiresAt = user.plan_expires_at;

  // Downgrade expired paid plan back to Free Plan
  if (planCode !== "free" && planExpiresAt && new Date(planExpiresAt) <= new Date()) {
    const expiredRes = await db.query(
      `UPDATE users
       SET plan_code = 'free',
           daily_limit_seconds = $2,
           plan_expires_at = NOW() + ($3 || ' days')::INTERVAL,
           updated_at = NOW()
       WHERE id = $1
       RETURNING plan_code, daily_limit_seconds, plan_expires_at`,
      [userId, PLAN_CONFIG.free.dailyLimitSeconds, PLAN_CONFIG.free.validityDays]
    );
    planCode = expiredRes.rows[0].plan_code;
    dailyLimitSeconds = Number(expiredRes.rows[0].daily_limit_seconds);
    planExpiresAt = expiredRes.rows[0].plan_expires_at;
  }

  const usageRes = await db.query(
    `SELECT used_seconds, request_count
     FROM daily_usage
     WHERE user_id = $1 AND usage_date = CURRENT_DATE`,
    [userId]
  );

  const dailyUsedSeconds = usageRes.rows[0] ? Number(usageRes.rows[0].used_seconds || 0) : 0;
  const currentPlanLabel = PLAN_CONFIG[planCode]?.label || "Free Plan";

  return {
    status: 200,
    data: {
      userId: user.id,
      userName: user.name,
      email: user.email,
      emailVerified: Boolean(user.email_verified),
      planCode,
      currentPlan: currentPlanLabel,
      dailyUsedSeconds,
      dailyLimitSeconds,
      planExpiresAt,
    },
  };
}

module.exports = {
  PLAN_CONFIG,
  signToken,
  verifyToken,
  requireAuth,
  signupUser,
  loginUser,
  verifyEmailToken,
  getAccountSummary,
};
