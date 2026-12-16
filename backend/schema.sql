-- SonicVoice AI PostgreSQL Schema

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users & Plans
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verification_token VARCHAR(255),
  plan_code VARCHAR(32) NOT NULL DEFAULT 'free' CHECK (plan_code IN ('free', 'monthly', 'two_months')),
  daily_limit_seconds INTEGER NOT NULL DEFAULT 180, -- Free: 180s (3 min), Monthly: 900s (15 min), 2 Months: 1200s (20 min)
  plan_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  plan_expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '5 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Daily Quota Tracking
CREATE TABLE IF NOT EXISTS daily_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  used_seconds INTEGER NOT NULL DEFAULT 0 CHECK (used_seconds >= 0),
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, usage_date)
);

-- 3. Generated Voice History
CREATE TABLE IF NOT EXISTS voice_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  input_text TEXT NOT NULL,
  char_count INTEGER NOT NULL CHECK (char_count > 0 AND char_count <= 5000),
  language VARCHAR(16) NOT NULL CHECK (language IN ('hi', 'en')),
  voice_profile VARCHAR(64) NOT NULL,
  style VARCHAR(32) NOT NULL DEFAULT 'natural',
  speed VARCHAR(16) NOT NULL DEFAULT 'normal',
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  audio_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Razorpay Orders & Payments
CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_code VARCHAR(32) NOT NULL CHECK (plan_code IN ('monthly', 'two_months')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  razorpay_order_id VARCHAR(128) NOT NULL UNIQUE,
  razorpay_payment_id VARCHAR(128),
  razorpay_signature VARCHAR(255),
  status VARCHAR(32) NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

-- 5. Newsletter Subscribers
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(255) NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for faster lookups
CREATE INDEX IF NOT EXISTS idx_daily_usage_user_date ON daily_usage(user_id, usage_date);
CREATE INDEX IF NOT EXISTS idx_voice_generations_user_created ON voice_generations(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_orders_user_created ON payment_orders(user_id, created_at DESC);
