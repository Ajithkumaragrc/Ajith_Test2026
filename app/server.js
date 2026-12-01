const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const PORT = process.env.PORT || 3000;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const DEPARTMENTS = ["General enquiry", "Sales", "Support", "Billing", "Careers"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[0-9+()\-\s]{6,30}$/;

const app = express();
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

function validate(body) {
  const errors = {};
  const data = {
    full_name: String(body.full_name || "").trim(),
    email: String(body.email || "").trim().toLowerCase(),
    phone: String(body.phone || "").trim(),
    department: String(body.department || "").trim(),
    message: String(body.message || "").trim(),
  };

  if (data.full_name.length < 2 || data.full_name.length > 120)
    errors.full_name = "Enter your name (2–120 characters).";
  if (!EMAIL_RE.test(data.email) || data.email.length > 254)
    errors.email = "Enter a valid email address, like name@example.com.";
  if (data.phone && !PHONE_RE.test(data.phone))
    errors.phone = "Use digits, spaces, +, - or brackets only.";
  if (!DEPARTMENTS.includes(data.department))
    errors.department = "Choose who this message is for.";
  if (data.message.length < 10 || data.message.length > 5000)
    errors.message = "Write at least 10 characters (5000 max).";

  return { data, errors };
}

app.get("/api/departments", (_req, res) => res.json(DEPARTMENTS));

app.post("/api/submissions", async (req, res) => {
  const { data, errors } = validate(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ errors });

  try {
    const { rows } = await pool.query(
      `INSERT INTO submissions (full_name, email, phone, department, message)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, created_at`,
      [data.full_name, data.email, data.phone || null, data.department, data.message]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error("Insert failed:", err.message);
    res.status(500).json({ error: "The message couldn't be saved. Try again in a moment." });
  }
});

app.get("/api/submissions", async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
  try {
    const { rows } = await pool.query(
      `SELECT id, full_name, email, phone, department, message, created_at
       FROM submissions ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    res.json(rows);
  } catch (err) {
    console.error("Select failed:", err.message);
    res.status(500).json({ error: "Submissions couldn't be loaded." });
  }
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ status: "ok", database: "connected" });
  } catch {
    res.status(503).json({ status: "error", database: "unreachable" });
  }
});

async function waitForDb(retries = 10) {
  for (let i = 1; i <= retries; i++) {
    try {
      await pool.query("SELECT 1");
      console.log("Connected to PostgreSQL");
      return;
    } catch (err) {
      console.log(`Waiting for database (${i}/${retries}): ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error("Could not connect to the database");
}

waitForDb()
  .then(() => app.listen(PORT, () => console.log(`Form app running on port ${PORT}`)))
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});
