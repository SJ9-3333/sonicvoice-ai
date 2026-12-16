-- SonicVoice AI Seed Data (Sample / Test Records)
-- Run AFTER schema.sql

-- Sample Users (password_hash below is a placeholder for testing only)
INSERT INTO users (
  id,
  name,
  email,
  password_hash,
  email_verified,
  plan_code,
  daily_limit_seconds,
  plan_started_at,
  plan_expires_at
)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    'Aarav Sharma',
    'aarav.test@sonicvoice.ai',
    '$2a$10$samplehashedpasswordplaceholder12345678901234567890',
    TRUE,
    'free',
    180,
    NOW(),
    NOW() + INTERVAL '5 days'
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    'Ananya Verma',
    'ananya.pro@sonicvoice.ai',
    '$2a$10$samplehashedpasswordplaceholder12345678901234567890',
    TRUE,
    'monthly',
    900,
    NOW(),
    NOW() + INTERVAL '30 days'
  )
ON CONFLICT (email) DO NOTHING;

-- Sample Today's Usage
INSERT INTO daily_usage (
  user_id,
  usage_date,
  used_seconds,
  request_count
)
VALUES
  (
    '11111111-1111-4111-8111-111111111111',
    CURRENT_DATE,
    45,
    2
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    CURRENT_DATE,
    150,
    4
  )
ON CONFLICT (user_id, usage_date) DO NOTHING;

-- Sample Voice Generations
INSERT INTO voice_generations (
  id,
  user_id,
  input_text,
  char_count,
  language,
  voice_profile,
  style,
  speed,
  duration_seconds,
  audio_url
)
VALUES
  (
    '33333333-3333-4333-8333-333333333331',
    '11111111-1111-4111-8111-111111111111',
    'नमस्ते! SonicVoice AI में आपका स्वागत है।',
    41,
    'hi',
    'female',
    'natural',
    'normal',
    18,
    '/audio/sample-hindi-ananya.mp3'
  ),
  (
    '33333333-3333-4333-8333-333333333332',
    '22222222-2222-4222-8222-222222222222',
    'Welcome to SonicVoice AI. Create realistic voiceovers in seconds.',
    64,
    'en',
    'male',
    'expressive',
    'normal',
    24,
    '/audio/sample-english-aarav.mp3'
  )
ON CONFLICT (id) DO NOTHING;

-- Sample Payment Order
INSERT INTO payment_orders (
  id,
  user_id,
  plan_code,
  amount_paise,
  currency,
  razorpay_order_id,
  status,
  paid_at
)
VALUES
  (
    '44444444-4444-4444-8444-444444444441',
    '22222222-2222-4222-8222-222222222222',
    'monthly',
    40000,
    'INR',
    'order_sample_sonicvoice_001',
    'paid',
    NOW()
  )
ON CONFLICT (razorpay_order_id) DO NOTHING;

-- Sample Newsletter Subscriber
INSERT INTO newsletter_subscribers (email)
VALUES ('updates.test@sonicvoice.ai')
ON CONFLICT (email) DO NOTHING;
