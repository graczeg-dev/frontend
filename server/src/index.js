import "dotenv/config";
import express from "express";
import cors from "cors";
import rateLimit from "express-rate-limit";
import api from "./routes/api.js";
import models from "./routes/models.js";
import persist from "./routes/persist.js";
import assist from "./routes/assist.js";
import { markStaleRunsInterrupted } from "./db.js";

const app = express();
const PORT = process.env.PORT || 8787;

// CORS origins. Supports exact origins AND simple wildcard patterns like
// "https://*.pages.dev" — important because Cloudflare Pages gives every
// deployment its own random subdomain (e.g. 9d4c79ba.your-app.pages.dev).
// Without a wildcard, CORS would break on every new deploy. Set CORS_ORIGIN to
// something like: https://*.pages.dev  (or a comma-separated list).
const originPatterns = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",").map(s => s.trim()).filter(Boolean);

function originAllowed(origin) {
  if (!origin) return true; // non-browser or same-origin requests
  for (const pat of originPatterns) {
    if (pat === "*") return true;
    if (pat === origin) return true;
    if (pat.includes("*")) {
      // turn a wildcard pattern into a safe regex (escape dots, * -> [^.]+ segment or .*)
      const rx = new RegExp("^" + pat.replace(/[.]/g, "\\.").replace(/\*/g, "[^/]*") + "$");
      if (rx.test(origin)) return true;
    }
  }
  return false;
}

app.use(cors({
  origin: (origin, cb) => cb(null, originAllowed(origin)),
  credentials: false,
}));
app.use(express.json({ limit: "1mb" }));

// Basic protection. Streaming endpoints count toward the same budget.
app.use("/api", rateLimit({ windowMs: 60_000, max: 60, standardHeaders: true, legacyHeaders: false }));
app.use("/api", api);
app.use("/api", models);
app.use("/api", persist);
app.use("/api", assist);

// On boot, flag any run left mid-flight (server was killed) so the UI can resume.
markStaleRunsInterrupted();

app.get("/", (_req, res) => res.json({ name: "AI Execution Engine API", health: "/api/health" }));

app.listen(PORT, () => {
  console.log(`AI Execution Engine API → http://localhost:${PORT}`);
  console.log(`OpenRouter key set: ${!!process.env.OPENROUTER_API_KEY} — powers text, image & video`);
});
