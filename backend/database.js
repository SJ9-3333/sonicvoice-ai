const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  console.warn("Warning: DATABASE_URL is not set in environment variables.");
}

const isProduction = process.env.NODE_ENV === "production";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_SSL === "true" ||
    (isProduction && !process.env.DATABASE_URL?.includes("localhost"))
      ? { rejectUnauthorized: false }
      : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on("error", (err) => {
  console.error("Unexpected PostgreSQL pool error:", err);
});

async function query(text, params = []) {
  const start = Date.now();
  const result = await pool.query(text, params);
  const duration = Date.now() - start;
  if (process.env.NODE_ENV !== "production" && duration > 250) {
    console.log("Slow SQL query:", { durationMs: duration, text });
  }
  return result;
}

async function getClient() {
  return pool.connect();
}

async function testConnection() {
  const res = await pool.query("SELECT NOW() AS server_time");
  return res.rows[0]?.server_time || null;
}

module.exports = {
  pool,
  query,
  getClient,
  testConnection,
};
