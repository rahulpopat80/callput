// server/app.ts
import express from "express";
import cors from "cors";

// shared/tipsRules.ts
function isContractOverResult(result) {
  return result === "SL Hit" || result === "Tgt -2 Achieve";
}
function isOpenForTipsTab(sig) {
  return !isContractOverResult(sig.result);
}
function sortTipsSignals(signals) {
  return [...signals].sort((a, b) => {
    const aPinned = Boolean(a.pinned);
    const bPinned = Boolean(b.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return b.createdAt - a.createdAt;
  });
}

// server/defaults.ts
var DEFAULT_SCRIPTS = [
  {
    id: "SENSEX",
    displayName: "SENSEX",
    yahooSymbol: "^BSESN",
    segment: "INDEX",
    lotSize: 20,
    strikeStep: 100,
    expiryType: "WEEKLY",
    expiryWeekday: 4,
    // Thursday per live Groww BSE schedule (e.g. 24DEC2026)
    use20SmaFallback: true,
    roundNumberStep: 500,
    enabled: true,
    isTopIndex: true,
    decimals: 2
  },
  {
    id: "NIFTY50",
    displayName: "NIFTY50",
    yahooSymbol: "^NSEI",
    segment: "INDEX",
    lotSize: 65,
    strikeStep: 50,
    expiryType: "WEEKLY",
    expiryWeekday: 2,
    // Tuesday per live NSE/Groww schedule
    roundNumberStep: 500,
    enabled: true,
    isTopIndex: true,
    decimals: 2
  },
  {
    id: "BANKNIFTY",
    displayName: "BANK NIFTY",
    yahooSymbol: "^NSEBANK",
    segment: "INDEX",
    lotSize: 30,
    strikeStep: 100,
    expiryType: "MONTHLY",
    expiryWeekday: 2,
    // Monthly Tuesday per live NSE/Groww schedule
    roundNumberStep: 500,
    enabled: true,
    isTopIndex: true,
    decimals: 2
  },
  {
    id: "GOLDM",
    displayName: "GOLD MINI",
    yahooSymbol: "GC=F",
    segment: "MCX",
    lotSize: 10,
    // 100g lot quoted per 10g
    strikeStep: 100,
    expiryType: "MONTHLY",
    expiryWeekday: 5,
    superTrendLengthOverride: 7,
    superTrendFactorOverride: 2,
    enabled: true,
    isTopIndex: true,
    decimals: 0
  },
  {
    id: "SILVERM",
    displayName: "SILVER MINI",
    yahooSymbol: "SI=F",
    segment: "MCX",
    lotSize: 5,
    // 5 kg lot quoted per 1kg
    strikeStep: 250,
    expiryType: "MONTHLY",
    expiryWeekday: 5,
    superTrendLengthOverride: 7,
    superTrendFactorOverride: 2.5,
    // Pro adjustment for Silver Mini volatility
    enabled: true,
    isTopIndex: true,
    decimals: 0
  },
  // Live International Spot USD Reference Boxes (Swissquote + Yahoo GC=F / SI=F)
  {
    id: "XAUUSD",
    displayName: "GOLD ($ USD)",
    yahooSymbol: "GC=F",
    segment: "COMEX",
    lotSize: 1,
    strikeStep: 10,
    expiryType: "MONTHLY",
    expiryWeekday: 5,
    enabled: true,
    isTopIndex: true,
    currency: "USD",
    isReferenceOnly: true,
    quoteUnit: "USD/oz",
    decimals: 2
  },
  {
    id: "XAGUSD",
    displayName: "SILVER ($ USD)",
    yahooSymbol: "SI=F",
    segment: "COMEX",
    lotSize: 1,
    strikeStep: 1,
    expiryType: "MONTHLY",
    expiryWeekday: 5,
    enabled: true,
    isTopIndex: true,
    currency: "USD",
    isReferenceOnly: true,
    quoteUnit: "USD/oz",
    decimals: 3
  },
  // NSE Heavyweights & High-Momentum Stocks
  {
    id: "RELIANCE",
    displayName: "RELIANCE",
    yahooSymbol: "RELIANCE.NS",
    segment: "STOCK",
    lotSize: 500,
    strikeStep: 20,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["NIFTY50"],
    decimals: 2
  },
  {
    id: "HDFCBANK",
    displayName: "HDFCBANK",
    yahooSymbol: "HDFCBANK.NS",
    segment: "STOCK",
    lotSize: 550,
    strikeStep: 20,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["NIFTY50", "BANKNIFTY"],
    decimals: 2
  },
  {
    id: "ICICIBANK",
    displayName: "ICICIBANK",
    yahooSymbol: "ICICIBANK.NS",
    segment: "STOCK",
    lotSize: 700,
    strikeStep: 20,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["NIFTY50", "BANKNIFTY"],
    decimals: 2
  },
  {
    id: "INFY",
    displayName: "INFY",
    yahooSymbol: "INFY.NS",
    segment: "STOCK",
    lotSize: 400,
    strikeStep: 20,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["NIFTY50"],
    decimals: 2
  },
  {
    id: "SBIN",
    displayName: "SBIN",
    yahooSymbol: "SBIN.NS",
    segment: "STOCK",
    lotSize: 750,
    strikeStep: 10,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["BANKNIFTY"],
    decimals: 2
  },
  {
    id: "KOTAKBANK",
    displayName: "KOTAKBANK",
    yahooSymbol: "KOTAKBANK.NS",
    segment: "STOCK",
    lotSize: 400,
    strikeStep: 10,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    isHeavyweightFor: ["BANKNIFTY"],
    decimals: 2
  },
  {
    id: "LT",
    displayName: "LT",
    yahooSymbol: "LT.NS",
    segment: "STOCK",
    lotSize: 175,
    // Live Groww marketLot = 175
    strikeStep: 50,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    decimals: 2
  },
  {
    id: "TRENT",
    displayName: "TRENT",
    yahooSymbol: "TRENT.NS",
    segment: "STOCK",
    lotSize: 100,
    strikeStep: 50,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    decimals: 2
  },
  {
    id: "HCLTECH",
    displayName: "HCLTECH",
    yahooSymbol: "HCLTECH.NS",
    segment: "STOCK",
    lotSize: 350,
    strikeStep: 20,
    expiryType: "MONTHLY",
    expiryWeekday: 4,
    enabled: true,
    decimals: 2
  }
];
var DEFAULT_SETTINGS = {
  indices: {
    superTrendLength: 7,
    superTrendFactor: 2,
    emaFast: 9,
    emaSlow: 21,
    adxLength: 14,
    adxThreshold: 22,
    adxMustRise: true,
    atrLength: 14,
    rsiLength: 14,
    rsiCeMin: 60,
    rsiPeMax: 40,
    enableOptionVwapFilter: true,
    enableHeavyweightBreadthFilter: true,
    enableRoundNumberCheck: true,
    roundNumberStep: 500,
    enableFirst3CandleRetestGuard: true,
    sensexUse20SmaFallback: true,
    slAtrMultiplier: 1,
    tgt1AtrMultiplier: 1.5,
    tgt2AtrMultiplier: 2.5
  },
  mcx: {
    superTrendLength: 7,
    goldFactor: 2,
    silverFactor: 2.5,
    emaFast: 9,
    emaSlow: 21,
    adxLength: 14,
    adxThreshold: 22,
    atrLength: 14,
    rsiLength: 14,
    rsiCeMin: 60,
    rsiPeMax: 40,
    enableOptionVwapFilter: true,
    primeHoursStart: "17:30",
    primeHoursEnd: "22:30",
    usDataAlertTimes: ["18:00", "19:00", "20:30"],
    usDataBlockMinutesBefore: 5,
    slAtrMultiplier: 1,
    tgt1AtrMultiplier: 1.5,
    tgt2AtrMultiplier: 2.5
  },
  stocks: {
    orbStart: "09:15",
    orbEnd: "09:30",
    volumeSmaLength: 20,
    minRvol: 2,
    emaFast: 9,
    emaSlow: 21,
    adxLength: 14,
    adxThreshold: 22,
    atrLength: 14,
    rsiLength: 14,
    rsiCeMin: 60,
    rsiPeMax: 40,
    requirePdhPdlBreakout: true,
    enableOptionVwapFilter: true,
    strikeSelection: "ATM",
    minMovePct: 2,
    minDailyAtrPct: 2.5,
    expiryRollDaysBefore: 3,
    slAtrMultiplier: 1,
    tgt1AtrMultiplier: 1.5,
    tgt2AtrMultiplier: 2.5
  },
  aiDigital: {
    enabled: true,
    emaFast: 9,
    emaSlow: 21,
    bbPeriod: 20,
    bbStdDev: 2,
    kcPeriod: 20,
    kcAtrPeriod: 20,
    kcMultiplier: 1.5,
    ttmLength: 20,
    squeezeLookback: 8,
    adxLength: 14,
    adxThreshold: 22,
    rsiLength: 14,
    rsiCeMin: 60,
    rsiCeMax: 84,
    rsiPeMin: 16,
    rsiPeMax: 40,
    volLookback: 10,
    mcxVolMult: 1.5,
    indexStockVolMult: 1.05,
    minProfitPts: 50,
    maxProfitPts: 100,
    middayChopBlock: true
  },
  execution: {
    tickIntervalMs: 200,
    // Exact 5 updates/sec (5 Hz)
    onTarget1Behavior: "TRAIL_TO_TGT2",
    contractOverRetentionDays: 10,
    feedMode: "LIVE_HYBRID",
    soundEnabled: true,
    minChanceThreshold: 65
  },
  scripts: DEFAULT_SCRIPTS
};

// server/auth.ts
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// shared/authAllowlist.ts
var ALLOWED_GOOGLE_EMAILS = [
  "rahuljcombank@gmail.com",
  "akshatpopat9311@gmail.com",
  "tilakpopat2007@gmail.com",
  "support.obsidian@gmail.com",
  "poojapopat84@gmail.com",
  "work.tilakpopatfilms@gmail.com",
  "tilakpopatfilms@gmail.com",
  "enquiry.akshatpopat@gmail.com",
  "rahuljcombank1@gmail.com"
];
var ALLOWED_SET = new Set(ALLOWED_GOOGLE_EMAILS.map((e) => e.trim().toLowerCase()));
function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}
function isAllowedGoogleEmail(email) {
  const normalized = normalizeEmail(email);
  return Boolean(normalized) && ALLOWED_SET.has(normalized);
}

// server/auth.ts
var DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? path.join("/tmp", "callput-data") : path.resolve(process.cwd(), "data"));
var AUTH_PATH = path.join(DATA_DIR, "auth.json");
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
var authStore = { users: {} };
var runtimeTokenSecret = null;
var revokedTokens = /* @__PURE__ */ new Set();
function normalizeLoginId(raw) {
  return raw.trim().toUpperCase();
}
function getDefaultLoginId() {
  return normalizeLoginId(process.env.APP_LOGIN_ID || "RAHUL") || "RAHUL";
}
function isProductionEnv() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}
function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
  }
}
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}
function createAuthRecord(loginId, password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return {
    loginId,
    passwordSalt: salt,
    passwordHash: hashPassword(password, salt),
    updatedAt: Date.now()
  };
}
function verifyPasswordHash(password, record) {
  const candidate = Buffer.from(hashPassword(password, record.passwordSalt), "hex");
  const expected = Buffer.from(record.passwordHash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
function saveAuthStore() {
  try {
    ensureDataDir();
    const tmp = `${AUTH_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(authStore, null, 2), "utf-8");
    fs.renameSync(tmp, AUTH_PATH);
  } catch {
  }
}
function getTokenSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 8) {
    return process.env.AUTH_SECRET;
  }
  if (process.env.APP_PASSWORD && process.env.APP_PASSWORD.length >= 4) {
    return crypto.createHash("sha256").update(`rcpm-token-v1:${getDefaultLoginId()}:${process.env.APP_PASSWORD}`).digest("hex");
  }
  if (authStore.tokenSecret) {
    return authStore.tokenSecret;
  }
  if (!runtimeTokenSecret) {
    runtimeTokenSecret = crypto.randomBytes(32).toString("hex");
    authStore.tokenSecret = runtimeTokenSecret;
    saveAuthStore();
  }
  return runtimeTokenSecret;
}
function signToken(loginId, extra) {
  const now = Date.now();
  const payload = {
    sub: loginId,
    email: extra?.email,
    provider: extra?.provider ?? "password",
    iat: now,
    exp: now + SESSION_TTL_MS
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const sig = crypto.createHmac("sha256", getTokenSecret()).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${sig}`;
}
function initAuth() {
  ensureDataDir();
  if (fs.existsSync(AUTH_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AUTH_PATH, "utf-8"));
      if (parsed.users && typeof parsed.users === "object") {
        authStore = { users: parsed.users, tokenSecret: parsed.tokenSecret };
      }
    } catch {
      authStore = { users: {} };
    }
  }
  const defaultLoginId = getDefaultLoginId();
  const envPassword = process.env.APP_PASSWORD;
  if (!authStore.users[defaultLoginId] && envPassword && envPassword.length >= 4) {
    authStore.users[defaultLoginId] = createAuthRecord(defaultLoginId, envPassword);
    saveAuthStore();
  } else if (!authStore.users[defaultLoginId] && Object.keys(authStore.users).length === 0) {
    console.warn(
      `[Auth] No stored account or APP_PASSWORD env var found for ${defaultLoginId}. ` + (isProductionEnv() ? "Set APP_PASSWORD in your environment variables to enable sign-in." : "First sign-in in development mode will initialize and hash the password.")
    );
  }
}
function verifyLogin(loginId, password) {
  const id = normalizeLoginId(loginId);
  if (!id || !password) {
    return { ok: false, error: "Please enter Login ID and Password.", status: 400 };
  }
  const defaultLoginId = getDefaultLoginId();
  const envPassword = process.env.APP_PASSWORD;
  const existing = authStore.users[id];
  if (!existing && envPassword && envPassword.length >= 4 && id === defaultLoginId) {
    authStore.users[id] = createAuthRecord(id, envPassword);
    saveAuthStore();
  }
  const record = authStore.users[id];
  if (!record) {
    const noUsersConfigured = Object.keys(authStore.users).length === 0;
    if (noUsersConfigured && !envPassword && isProductionEnv()) {
      return {
        ok: false,
        error: "Server login password is not configured yet. Set APP_PASSWORD in Vercel Environment Variables and redeploy.",
        status: 503
      };
    }
    const isDevBootstrap = !isProductionEnv() && !envPassword && noUsersConfigured && id === defaultLoginId && password.length >= 4;
    if (isDevBootstrap) {
      authStore.users[id] = createAuthRecord(id, password);
      saveAuthStore();
      return { ok: true, token: signToken(id), loginId: id };
    }
    return { ok: false, error: "Invalid Login ID or Password", status: 401 };
  }
  if (!verifyPasswordHash(password, record)) {
    return { ok: false, error: "Invalid Login ID or Password", status: 401 };
  }
  return { ok: true, token: signToken(record.loginId), loginId: record.loginId };
}
function verifySessionDetails(token) {
  if (!token || revokedTokens.has(token)) return null;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;
  const encodedPayload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encodedPayload || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getTokenSecret()).update(encodedPayload).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf-8");
  const expectedBuf = Buffer.from(expectedSig, "utf-8");
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf-8")
    );
    if (typeof parsed.sub !== "string" || typeof parsed.exp !== "number") return null;
    if (Date.now() > parsed.exp) return null;
    if (parsed.provider === "google") {
      if (!parsed.email || !isAllowedGoogleEmail(parsed.email)) return null;
      return { loginId: parsed.sub, email: normalizeEmail(parsed.email), provider: "google" };
    }
    const existing = authStore.users[parsed.sub];
    if (existing && typeof parsed.iat === "number" && parsed.iat < existing.updatedAt - 1e3) {
      return null;
    }
    return { loginId: parsed.sub, email: parsed.email, provider: "password" };
  } catch {
    return null;
  }
}
var FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "rahulcallput";
var GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedGoogleCerts = null;
async function getGoogleCerts() {
  if (cachedGoogleCerts && Date.now() < cachedGoogleCerts.expiresAtMs) {
    return cachedGoogleCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(5e3) });
  if (!res.ok) {
    throw new Error("Could not fetch Google signing certificates");
  }
  const certs = await res.json();
  const cc = res.headers.get("cache-control") || "";
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1e3 : 3600 * 1e3;
  cachedGoogleCerts = { certs, expiresAtMs: Date.now() + Math.max(6e4, ttlMs) };
  return certs;
}
async function verifyGoogleLogin(idToken) {
  const trimmed = String(idToken || "").trim();
  const parts = trimmed.split(".");
  if (parts.length !== 3) {
    return { ok: false, error: "Invalid Google sign-in token.", status: 401 };
  }
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf-8"));
  } catch {
    return { ok: false, error: "Malformed Google sign-in token.", status: 401 };
  }
  if (header.alg !== "RS256" || !header.kid) {
    return { ok: false, error: "Unsupported token signing algorithm.", status: 401 };
  }
  let certs;
  try {
    certs = await getGoogleCerts();
  } catch {
    return { ok: false, error: "Unable to verify Google sign-in right now. Please retry.", status: 503 };
  }
  const cert = certs[header.kid];
  if (!cert) {
    return { ok: false, error: "Google token signing key not recognized.", status: 401 };
  }
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const isValidSig = verifier.verify(cert, Buffer.from(parts[2], "base64url"));
  if (!isValidSig) {
    return { ok: false, error: "Invalid Google token signature.", status: 401 };
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  const expectedIss = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID || payload.iss !== expectedIss || !payload.sub || typeof payload.exp !== "number" || payload.exp <= nowSec || typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    return { ok: false, error: "Google sign-in token expired or invalid.", status: 401 };
  }
  const email = normalizeEmail(payload.email);
  if (!email || payload.email_verified !== true) {
    return { ok: false, error: "A verified Google email address is required.", status: 403 };
  }
  if (!isAllowedGoogleEmail(email)) {
    return {
      ok: false,
      error: `Access denied. ${email} is not on the authorized users list.`,
      status: 403
    };
  }
  const loginId = normalizeLoginId(email.split("@")[0] || "GOOGLE");
  const token = signToken(loginId, { email, provider: "google" });
  return { ok: true, token, loginId, email, provider: "google" };
}
function changePassword(loginId, currentPassword, newPassword) {
  const id = normalizeLoginId(loginId);
  if (!id || !currentPassword || !newPassword) {
    return { ok: false, error: "All fields are required" };
  }
  if (newPassword.length < 4) {
    return { ok: false, error: "New password must be at least 4 characters" };
  }
  const defaultLoginId = getDefaultLoginId();
  if (!authStore.users[id] && process.env.APP_PASSWORD && id === defaultLoginId) {
    authStore.users[id] = createAuthRecord(id, process.env.APP_PASSWORD);
  }
  const existing = authStore.users[id];
  if (!existing) {
    return { ok: false, error: "Invalid Login ID or Current Password" };
  }
  if (!verifyPasswordHash(currentPassword, existing)) {
    return { ok: false, error: "Current password is incorrect" };
  }
  authStore.users[id] = createAuthRecord(id, newPassword);
  saveAuthStore();
  return { ok: true };
}
function logoutSession(token) {
  if (!token) return;
  revokedTokens.add(token);
  if (revokedTokens.size > 500) {
    revokedTokens.clear();
  }
}

// server/storage.ts
import fs2 from "node:fs";
import path2 from "node:path";

// server/indicators.ts
var MONTHS_UPPER = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC"
];
function getIstParts(ms) {
  const istDate = new Date(ms + 330 * 60 * 1e3);
  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const second = istDate.getUTCSeconds();
  const weekday = istDate.getUTCDay();
  const dd = String(day).padStart(2, "0");
  const mm = String(month).padStart(2, "0");
  const hh12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour >= 12 ? "PM" : "AM";
  const minStr = String(minute).padStart(2, "0");
  const secStr = String(second).padStart(2, "0");
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    weekday,
    dateKey: `${year}-${mm}-${dd}`,
    ddMmYyyy: `${dd}/${mm}/${year}`,
    ddMmmYyyy: `${dd}${MONTHS_UPPER[month - 1]}${year}`,
    time12: `${String(hh12).padStart(2, "0")}:${minStr}:${secStr} ${ampm}`,
    minutesOfDay: hour * 60 + minute
  };
}
function formatUtcDateAsExpiry(d) {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mmm = MONTHS_UPPER[d.getUTCMonth()];
  const yyyy = d.getUTCFullYear();
  return `${dd}${mmm}${yyyy}`;
}
function getLastWeekdayOfMonth(year, month0, weekday) {
  const lastDay = new Date(Date.UTC(year, month0 + 1, 0));
  while (lastDay.getUTCDay() !== weekday) {
    lastDay.setUTCDate(lastDay.getUTCDate() - 1);
  }
  return lastDay;
}
function parseDdMmmYyyyToUtcMs(s) {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(s.trim().toUpperCase());
  if (!m) return null;
  const dd = Number(m[1]);
  const monthIdx = MONTHS_UPPER.indexOf(m[2]);
  const yyyy = Number(m[3]);
  if (monthIdx === -1) return null;
  return Date.UTC(yyyy, monthIdx, dd);
}
function computeExpiryForScript(script, nowMs, stockRollDaysBefore = 3, options) {
  const ist = getIstParts(nowMs);
  const todayUtc = new Date(Date.UTC(ist.year, ist.month - 1, ist.day));
  if (options?.overrideExpDate) {
    const expMs = parseDdMmmYyyyToUtcMs(options.overrideExpDate);
    if (expMs !== null && expMs >= todayUtc.getTime()) {
      const days = Math.round((expMs - todayUtc.getTime()) / (24 * 60 * 60 * 1e3));
      return {
        expDate: options.overrideExpDate,
        expiryKind: script.expiryType === "WEEKLY" && !options.forceMonthly ? "WEEKLY" : "MONTHLY",
        isTodayExpiry: days === 0,
        isNextMonthRoll: false,
        daysToExpiry: days
      };
    }
  }
  if (script.expiryType === "WEEKLY" && !options?.forceMonthly) {
    const diff = (script.expiryWeekday - ist.weekday + 7) % 7;
    const exp2 = new Date(todayUtc);
    exp2.setUTCDate(exp2.getUTCDate() + diff);
    const expDate2 = formatUtcDateAsExpiry(exp2);
    const lastMonthly = getLastWeekdayOfMonth(
      exp2.getUTCFullYear(),
      exp2.getUTCMonth(),
      script.expiryWeekday
    );
    const isActuallyMonthly = exp2.getTime() === lastMonthly.getTime();
    return {
      expDate: expDate2,
      expiryKind: isActuallyMonthly ? "MONTHLY" : "WEEKLY",
      isTodayExpiry: diff === 0,
      isNextMonthRoll: false,
      daysToExpiry: diff
    };
  }
  let exp = getLastWeekdayOfMonth(ist.year, ist.month - 1, script.expiryWeekday);
  if (exp.getTime() < todayUtc.getTime()) {
    const nextMonth0 = ist.month === 12 ? 0 : ist.month;
    const nextYear = ist.month === 12 ? ist.year + 1 : ist.year;
    exp = getLastWeekdayOfMonth(nextYear, nextMonth0, script.expiryWeekday);
  }
  let daysToExpiry = Math.round((exp.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1e3));
  let isNextMonthRoll = false;
  if (script.segment === "STOCK" && daysToExpiry <= stockRollDaysBefore) {
    const curMonth0 = exp.getUTCMonth();
    const nextMonth0 = curMonth0 === 11 ? 0 : curMonth0 + 1;
    const nextYear = curMonth0 === 11 ? exp.getUTCFullYear() + 1 : exp.getUTCFullYear();
    exp = getLastWeekdayOfMonth(nextYear, nextMonth0, script.expiryWeekday);
    daysToExpiry = Math.round((exp.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1e3));
    isNextMonthRoll = true;
  }
  const expDate = formatUtcDateAsExpiry(exp);
  return {
    expDate,
    expiryKind: isNextMonthRoll ? "NEXT MONTH" : "MONTHLY",
    isTodayExpiry: !isNextMonthRoll && daysToExpiry === 0,
    isNextMonthRoll,
    daysToExpiry
  };
}
function computeEmaSeries(values, period) {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array(values.length);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}
function computeSmaSeededEmaSeries(values, period) {
  const n = values.length;
  if (n === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    if (i < period) {
      sum += values[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = values[i] * k + out[i - 1] * (1 - k);
    }
  }
  return out;
}
function computeUtcVwapSeries(bars) {
  const out = new Array(bars.length);
  let currentDay = "";
  let cumPv = 0;
  let cumVol = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const utcDay = new Date(b.time * 1e3).toISOString().slice(0, 10);
    if (utcDay !== currentDay) {
      currentDay = utcDay;
      cumPv = 0;
      cumVol = 0;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = Math.max(1, b.volume || 0);
    cumPv += tp * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPv / cumVol : tp;
  }
  return out;
}
function computeSmaSeries(values, period) {
  const out = new Array(values.length);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    const count = Math.min(i + 1, period);
    out[i] = sum / count;
  }
  return out;
}
function computeTrueRange(bars) {
  const tr = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (i === 0) {
      tr[i] = b.high - b.low;
    } else {
      const prevC = bars[i - 1].close;
      tr[i] = Math.max(
        b.high - b.low,
        Math.abs(b.high - prevC),
        Math.abs(b.low - prevC)
      );
    }
  }
  return tr;
}
function computeWilderRma(values, period) {
  const out = new Array(values.length).fill(0);
  if (values.length === 0) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period) {
      sum += values[i];
      out[i] = sum / (i + 1);
    } else {
      out[i] = (out[i - 1] * (period - 1) + values[i]) / period;
    }
  }
  return out;
}
function computeSuperTrend(bars, length, factor) {
  if (bars.length === 0) return [];
  const tr = computeTrueRange(bars);
  const atr = computeWilderRma(tr, length);
  const out = new Array(bars.length);
  let finalUpper = 0;
  let finalLower = 0;
  let dir = 1;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const hl2 = (b.high + b.low) / 2;
    const basicUpper = hl2 + factor * atr[i];
    const basicLower = hl2 - factor * atr[i];
    if (i === 0) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      dir = b.close >= hl2 ? 1 : -1;
    } else {
      const prevC = bars[i - 1].close;
      finalUpper = basicUpper < finalUpper || prevC > finalUpper ? basicUpper : finalUpper;
      finalLower = basicLower > finalLower || prevC < finalLower ? basicLower : finalLower;
      if (dir === -1 && b.close > finalUpper) {
        dir = 1;
      } else if (dir === 1 && b.close < finalLower) {
        dir = -1;
      }
    }
    out[i] = {
      value: dir === 1 ? finalLower : finalUpper,
      dir
    };
  }
  return out;
}
function computeAdxWithDiSeries(bars, length) {
  const n = bars.length;
  if (n === 0) return { adx: [], plusDi: [], minusDi: [] };
  const tr = computeTrueRange(bars);
  const plusDm = new Array(n).fill(0);
  const minusDm = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    plusDm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }
  const trSmooth = computeWilderRma(tr, length);
  const plusSmooth = computeWilderRma(plusDm, length);
  const minusSmooth = computeWilderRma(minusDm, length);
  const plusDi = new Array(n).fill(0);
  const minusDi = new Array(n).fill(0);
  const dx = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    if (trSmooth[i] <= 0) continue;
    const pdi = 100 * plusSmooth[i] / trSmooth[i];
    const ndi = 100 * minusSmooth[i] / trSmooth[i];
    plusDi[i] = pdi;
    minusDi[i] = ndi;
    const sum = pdi + ndi;
    dx[i] = sum > 0 ? 100 * Math.abs(pdi - ndi) / sum : 0;
  }
  return {
    adx: computeWilderRma(dx, length),
    plusDi,
    minusDi
  };
}
function computeBollingerAndKeltner(bars, bbPeriod = 20, bbMult = 2, kcPeriod = 20, kcAtrPeriod = 20, kcMult = 1.5, ttmLength = 20) {
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const sma = computeSmaSeries(closes, bbPeriod);
  const kcMid = computeSmaSeededEmaSeries(closes, kcPeriod);
  const atrKc = computeWilderRma(computeTrueRange(bars), kcAtrPeriod);
  const bbUpper = new Array(n);
  const bbLower = new Array(n);
  const bbWidth = new Array(n);
  const kcUpper = new Array(n);
  const kcLower = new Array(n);
  const kcWidth = new Array(n);
  const squeezeOn = new Array(n);
  const dev = new Array(n);
  const ttmMomentum = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - bbPeriod + 1);
    const len = i - start + 1;
    const mean = sma[i];
    let sqSum = 0;
    for (let j = start; j <= i; j++) {
      const diff = closes[j] - mean;
      sqSum += diff * diff;
    }
    const sd = Math.sqrt(sqSum / Math.max(1, len));
    bbUpper[i] = mean + bbMult * sd;
    bbLower[i] = mean - bbMult * sd;
    bbWidth[i] = bbUpper[i] - bbLower[i];
    kcUpper[i] = kcMid[i] + kcMult * atrKc[i];
    kcLower[i] = kcMid[i] - kcMult * atrKc[i];
    kcWidth[i] = kcUpper[i] - kcLower[i];
    squeezeOn[i] = bbUpper[i] <= kcUpper[i] && bbLower[i] >= kcLower[i] || bbWidth[i] / Math.max(1e-9, kcWidth[i]) <= 1.02;
    const dStart = Math.max(0, i - ttmLength + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = dStart; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const donchianMid = (hi + lo) / 2;
    dev[i] = closes[i] - (donchianMid + mean) / 2;
    const rStart = Math.max(0, i - ttmLength + 1);
    const m = i - rStart + 1;
    if (m <= 1) {
      ttmMomentum[i] = dev[i];
    } else {
      let sumX = 0;
      let sumY = 0;
      let sumXY = 0;
      let sumXX = 0;
      for (let k = 0; k < m; k++) {
        const y = dev[rStart + k];
        sumX += k;
        sumY += y;
        sumXY += k * y;
        sumXX += k * k;
      }
      const denom = m * sumXX - sumX * sumX;
      const slope = denom !== 0 ? (m * sumXY - sumX * sumY) / denom : 0;
      const intercept = (sumY - slope * sumX) / m;
      ttmMomentum[i] = intercept + slope * (m - 1);
    }
  }
  return {
    bbUpper,
    bbMid: sma,
    bbLower,
    bbWidth,
    kcUpper,
    kcMid,
    kcLower,
    kcWidth,
    squeezeOn,
    ttmMomentum
  };
}
function computeRsiSeries(closes, length) {
  const n = closes.length;
  if (n === 0) return [];
  const gains = new Array(n).fill(0);
  const losses = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    gains[i] = diff > 0 ? diff : 0;
    losses[i] = diff < 0 ? -diff : 0;
  }
  const avgGain = computeWilderRma(gains, length);
  const avgLoss = computeWilderRma(losses, length);
  const rsi = new Array(n).fill(50);
  for (let i = 0; i < n; i++) {
    if (avgLoss[i] === 0) {
      rsi[i] = avgGain[i] === 0 ? 50 : 100;
    } else {
      const rs = avgGain[i] / avgLoss[i];
      rsi[i] = 100 - 100 / (1 + rs);
    }
  }
  return rsi;
}
function computeSessionVwapSeries(bars, use20SmaIfZeroVol) {
  if (bars.length === 0) return { values: [], label: "Session VWAP" };
  const totalVol = bars.reduce((acc, b) => acc + (b.volume || 0), 0);
  if (totalVol === 0 && use20SmaIfZeroVol) {
    return {
      values: computeSmaSeries(bars.map((b) => b.close), 20),
      label: "20 SMA (Spot VWAP Alt)"
    };
  }
  const out = new Array(bars.length);
  let currentDay = "";
  let cumPv = 0;
  let cumVol = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const dayKey = getIstParts(b.time * 1e3).dateKey;
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      cumPv = 0;
      cumVol = 0;
    }
    const tp = (b.high + b.low + b.close) / 3;
    const vol = b.volume > 0 ? b.volume : 1;
    cumPv += tp * vol;
    cumVol += vol;
    out[i] = cumVol > 0 ? cumPv / cumVol : tp;
  }
  return { values: out, label: "Session VWAP" };
}
function computeDailyPivots(bars) {
  if (bars.length === 0) {
    return {
      pdh: 0,
      pdl: 0,
      pdc: 0,
      pivot: 0,
      tc: 0,
      bc: 0,
      r1: 0,
      r2: 0,
      s1: 0,
      s2: 0
    };
  }
  const days = /* @__PURE__ */ new Map();
  for (const b of bars) {
    const key = getIstParts(b.time * 1e3).dateKey;
    let list = days.get(key);
    if (!list) {
      list = [];
      days.set(key, list);
    }
    list.push(b);
  }
  const sortedKeys = Array.from(days.keys()).sort();
  const prevKey = sortedKeys.length >= 2 ? sortedKeys[sortedKeys.length - 2] : sortedKeys[0];
  const prevBars = days.get(prevKey);
  let pdh = -Infinity;
  let pdl = Infinity;
  for (const b of prevBars) {
    if (b.high > pdh) pdh = b.high;
    if (b.low < pdl) pdl = b.low;
  }
  const pdc = prevBars[prevBars.length - 1].close;
  const pivot = (pdh + pdl + pdc) / 3;
  const rawBc = (pdh + pdl) / 2;
  const rawTc = pivot - rawBc + pivot;
  const tc = Math.max(rawTc, rawBc);
  const bc = Math.min(rawTc, rawBc);
  const r1 = 2 * pivot - pdl;
  const s1 = 2 * pivot - pdh;
  const r2 = pivot + (pdh - pdl);
  const s2 = pivot - (pdh - pdl);
  return { pdh, pdl, pdc, pivot, tc, bc, r1, r2, s1, s2 };
}
function computeOrb15Min(bars) {
  if (bars.length === 0) return { orbHigh: null, orbLow: null, first3Range: null };
  const lastDayKey = getIstParts(bars[bars.length - 1].time * 1e3).dateKey;
  const orbBars = bars.filter((b) => {
    const p = getIstParts(b.time * 1e3);
    return p.dateKey === lastDayKey && p.minutesOfDay >= 9 * 60 + 15 && p.minutesOfDay < 9 * 60 + 30;
  });
  if (orbBars.length === 0) return { orbHigh: null, orbLow: null, first3Range: null };
  let orbHigh = -Infinity;
  let orbLow = Infinity;
  for (const b of orbBars) {
    if (b.high > orbHigh) orbHigh = b.high;
    if (b.low < orbLow) orbLow = b.low;
  }
  return { orbHigh, orbLow, first3Range: orbHigh - orbLow };
}
function getSegmentIndicatorParams(script, settings) {
  if (script.segment === "INDEX") {
    const c2 = settings.indices;
    return {
      stLength: script.superTrendLengthOverride ?? c2.superTrendLength,
      stFactor: script.superTrendFactorOverride ?? c2.superTrendFactor,
      emaFast: c2.emaFast,
      emaSlow: c2.emaSlow,
      adxLength: c2.adxLength,
      adxThreshold: c2.adxThreshold,
      atrLength: c2.atrLength,
      rsiLength: c2.rsiLength,
      use20SmaFallback: Boolean(script.use20SmaFallback && c2.sensexUse20SmaFallback),
      volSmaLength: 20
    };
  }
  if (script.segment === "MCX") {
    const c2 = settings.mcx;
    const defaultFactor = script.id === "SILVERM" ? c2.silverFactor : c2.goldFactor;
    return {
      stLength: script.superTrendLengthOverride ?? c2.superTrendLength,
      stFactor: script.superTrendFactorOverride ?? defaultFactor,
      emaFast: c2.emaFast,
      emaSlow: c2.emaSlow,
      adxLength: c2.adxLength,
      adxThreshold: c2.adxThreshold,
      atrLength: c2.atrLength,
      rsiLength: c2.rsiLength,
      use20SmaFallback: false,
      volSmaLength: 20
    };
  }
  const c = settings.stocks;
  return {
    stLength: script.superTrendLengthOverride ?? 7,
    stFactor: script.superTrendFactorOverride ?? 2,
    emaFast: c.emaFast,
    emaSlow: c.emaSlow,
    adxLength: c.adxLength,
    adxThreshold: c.adxThreshold,
    atrLength: c.atrLength,
    rsiLength: c.rsiLength,
    use20SmaFallback: false,
    volSmaLength: c.volumeSmaLength
  };
}
function analyzeScriptIndicators(script, bars, optionBars, settings) {
  const params = getSegmentIndicatorParams(script, settings);
  const closes = bars.map((b) => b.close);
  const stSeries = computeSuperTrend(bars, params.stLength, params.stFactor);
  const vwapRes = computeSessionVwapSeries(bars, params.use20SmaFallback);
  const ema9Arr = computeEmaSeries(closes, params.emaFast);
  const ema21Arr = computeEmaSeries(closes, params.emaSlow);
  const adxWithDi = computeAdxWithDiSeries(bars, params.adxLength);
  const adxArr = adxWithDi.adx;
  const vwapUtcArr = computeUtcVwapSeries(bars);
  const ema9SeededArr = computeSmaSeededEmaSeries(closes, settings.aiDigital.emaFast);
  const ema21SeededArr = computeSmaSeededEmaSeries(closes, settings.aiDigital.emaSlow);
  const bbKc = computeBollingerAndKeltner(
    bars,
    settings.aiDigital.bbPeriod,
    settings.aiDigital.bbStdDev,
    settings.aiDigital.kcPeriod,
    settings.aiDigital.kcAtrPeriod,
    settings.aiDigital.kcMultiplier,
    settings.aiDigital.ttmLength
  );
  const tr = computeTrueRange(bars);
  const atrArr = computeWilderRma(tr, params.atrLength);
  const rsiArr = computeRsiSeries(closes, params.rsiLength);
  const volSmaArr = computeSmaSeries(
    bars.map((b) => b.volume || 0),
    params.volSmaLength
  );
  const pivots = computeDailyPivots(bars);
  const { orbHigh, orbLow, first3Range } = computeOrb15Min(bars);
  const optVwapRes = computeSessionVwapSeries(optionBars, false);
  const idx = Math.max(0, bars.length - 1);
  const prevIdx = Math.max(0, bars.length - 2);
  const curBar = bars[idx] ?? { time: 0, open: 0, high: 0, low: 0, close: 0, volume: 0 };
  const curAtr = atrArr[idx] ?? 0;
  const curEma9 = ema9Arr[idx] ?? curBar.close;
  const curVwap = vwapRes.values[idx] ?? curBar.close;
  const curVolSma = volSmaArr[idx] ?? 1;
  const rvol = curVolSma > 0 ? (curBar.volume || 0) / curVolSma : 1;
  const istNow = getIstParts(curBar.time * 1e3);
  const after930 = istNow.minutesOfDay >= 9 * 60 + 30 && istNow.minutesOfDay <= 10 * 60 + 15;
  const isLargeFirst3 = script.segment === "INDEX" && after930 && first3Range !== null && curAtr > 0 && first3Range > 3.2 * curAtr;
  const nearEmaOrVwap = Math.abs(curBar.close - curEma9) <= 0.65 * curAtr || Math.abs(curBar.close - curVwap) <= 0.65 * curAtr;
  const first3LargeCandleWait = Boolean(isLargeFirst3 && !nearEmaOrVwap);
  const snapshot = {
    superTrendValue: stSeries[idx]?.value ?? curBar.close,
    superTrendDir: stSeries[idx]?.dir ?? 1,
    vwap: curVwap,
    vwapLabel: vwapRes.label,
    ema9: curEma9,
    ema21: ema21Arr[idx] ?? curBar.close,
    adx: adxArr[idx] ?? 20,
    adxRising: (adxArr[idx] ?? 0) > (adxArr[prevIdx] ?? 0),
    atr: curAtr,
    rsi: rsiArr[idx] ?? 50,
    rvol,
    orbHigh,
    orbLow,
    first3LargeCandleWait,
    pivots
  };
  const series = {
    bars,
    optionBars,
    superTrend: bars.map((b, i) => ({
      time: b.time,
      value: stSeries[i]?.value ?? b.close,
      dir: stSeries[i]?.dir ?? 1
    })),
    vwap: bars.map((b, i) => ({
      time: b.time,
      value: vwapRes.values[i] ?? b.close
    })),
    optionVwap: optionBars.map((b, i) => ({
      time: b.time,
      value: optVwapRes.values[i] ?? b.close
    })),
    ema9: bars.map((b, i) => ({
      time: b.time,
      value: ema9Arr[i] ?? b.close
    })),
    ema21: bars.map((b, i) => ({
      time: b.time,
      value: ema21Arr[i] ?? b.close
    })),
    adx: bars.map((b, i) => ({
      time: b.time,
      value: adxArr[i] ?? 20
    })),
    rsi: bars.map((b, i) => ({
      time: b.time,
      value: rsiArr[i] ?? 50
    })),
    pivots,
    orbHigh,
    orbLow,
    vwapLabel: vwapRes.label,
    vwapUtc: bars.map((b, i) => ({ time: b.time, value: vwapUtcArr[i] ?? b.close })),
    ema9Seeded: bars.map((b, i) => ({ time: b.time, value: ema9SeededArr[i] ?? b.close })),
    ema21Seeded: bars.map((b, i) => ({ time: b.time, value: ema21SeededArr[i] ?? b.close })),
    bbUpper: bars.map((b, i) => ({ time: b.time, value: bbKc.bbUpper[i] ?? b.close })),
    bbMid: bars.map((b, i) => ({ time: b.time, value: bbKc.bbMid[i] ?? b.close })),
    bbLower: bars.map((b, i) => ({ time: b.time, value: bbKc.bbLower[i] ?? b.close })),
    kcUpper: bars.map((b, i) => ({ time: b.time, value: bbKc.kcUpper[i] ?? b.close })),
    kcLower: bars.map((b, i) => ({ time: b.time, value: bbKc.kcLower[i] ?? b.close })),
    plusDi: bars.map((b, i) => ({ time: b.time, value: adxWithDi.plusDi[i] ?? 0 })),
    minusDi: bars.map((b, i) => ({ time: b.time, value: adxWithDi.minusDi[i] ?? 0 }))
  };
  return { snapshot, series };
}

// server/storage.ts
var DATA_DIR2 = process.env.DATA_DIR || (process.env.VERCEL ? path2.join("/tmp", "callput-data") : path2.resolve(process.cwd(), "data"));
var CONFIG_PATH = path2.join(DATA_DIR2, "config.json");
var STORE_PATH = path2.join(DATA_DIR2, "store.json");
var LIFETIME_PATH = path2.join(DATA_DIR2, "lifetime_script_stats.json");
function normalizeSignalDedupKey(sig) {
  const scriptKey = String(sig.scriptId || sig.scriptName || "").trim().toUpperCase().replace(/\s+/g, "");
  const dateKey = String(sig.date || "").trim();
  const timeKey = String(sig.time || "").trim().toUpperCase().replace(/\s+/g, " ");
  const entryKey = Number(sig.entry).toFixed(2);
  return `${scriptKey}|${dateKey}|${timeKey}|${entryKey}`;
}
function deduplicateStoreSignals(store2) {
  const combined = [
    ...store2.contractOverSignals.map((sig) => ({ bucket: "OVER", sig })),
    ...store2.openSignals.map((sig) => ({ bucket: "OPEN", sig }))
  ];
  combined.sort((a, b) => {
    if (a.sig.createdAt !== b.sig.createdAt) return a.sig.createdAt - b.sig.createdAt;
    if (a.bucket !== b.bucket) return a.bucket === "OVER" ? -1 : 1;
    return 0;
  });
  const seenKeys = /* @__PURE__ */ new Set();
  const keptOpenIds = /* @__PURE__ */ new Set();
  const keptOverIds = /* @__PURE__ */ new Set();
  const removedIds = /* @__PURE__ */ new Set();
  for (const item of combined) {
    const key = normalizeSignalDedupKey(item.sig);
    if (seenKeys.has(key)) {
      removedIds.add(item.sig.id);
      continue;
    }
    seenKeys.add(key);
    if (item.bucket === "OVER") keptOverIds.add(item.sig.id);
    else keptOpenIds.add(item.sig.id);
  }
  let removedCount = removedIds.size;
  if (removedCount > 0) {
    store2.openSignals = store2.openSignals.filter((s) => keptOpenIds.has(s.id));
    store2.contractOverSignals = store2.contractOverSignals.filter((s) => keptOverIds.has(s.id));
  }
  const seenMsgKeys = /* @__PURE__ */ new Set();
  const beforeMsgs = store2.massages.length;
  store2.massages = store2.massages.filter((m) => {
    if (m.signalSnapshot && removedIds.has(m.signalSnapshot.id)) return false;
    if (m.kind === "NEW_SIGNAL" && m.signalSnapshot) {
      const mKey = normalizeSignalDedupKey(m.signalSnapshot);
      if (seenMsgKeys.has(mKey)) return false;
      seenMsgKeys.add(mKey);
    }
    return true;
  });
  const removedMsgs = beforeMsgs - store2.massages.length;
  if (removedCount > 0 || removedMsgs > 0) {
    console.log(
      `[DEDUP] Auto-deleted ${removedCount} duplicate signal(s) and ${removedMsgs} duplicate massage(s)`
    );
    saveStore(store2);
  }
  return removedCount;
}
function ensureDataDir2() {
  try {
    if (!fs2.existsSync(DATA_DIR2)) {
      fs2.mkdirSync(DATA_DIR2, { recursive: true });
    }
  } catch {
  }
}
function loadSettings() {
  ensureDataDir2();
  if (!fs2.existsSync(CONFIG_PATH)) {
    saveSettings(DEFAULT_SETTINGS);
    return structuredClone(DEFAULT_SETTINGS);
  }
  try {
    const raw = fs2.readFileSync(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    const existingScripts = Array.isArray(parsed.scripts) && parsed.scripts.length > 0 ? [...parsed.scripts] : structuredClone(DEFAULT_SETTINGS.scripts);
    for (const defScript of DEFAULT_SETTINGS.scripts) {
      if ((defScript.id === "XAUUSD" || defScript.id === "XAGUSD") && !existingScripts.some((s) => s.id === defScript.id)) {
        existingScripts.push(structuredClone(defScript));
      }
    }
    return {
      indices: { ...DEFAULT_SETTINGS.indices, ...parsed.indices },
      mcx: { ...DEFAULT_SETTINGS.mcx, ...parsed.mcx },
      stocks: { ...DEFAULT_SETTINGS.stocks, ...parsed.stocks },
      aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...parsed.aiDigital },
      execution: { ...DEFAULT_SETTINGS.execution, ...parsed.execution },
      scripts: existingScripts
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}
function saveSettings(settings) {
  try {
    ensureDataDir2();
    const tmp = `${CONFIG_PATH}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify(settings, null, 2), "utf-8");
    fs2.renameSync(tmp, CONFIG_PATH);
  } catch {
  }
}
function loadStore() {
  ensureDataDir2();
  if (!fs2.existsSync(STORE_PATH)) {
    const empty = {
      version: 7,
      openSignals: [],
      contractOverSignals: [],
      dailyArchive: {},
      massages: []
    };
    saveStore(empty);
    return empty;
  }
  try {
    const raw = fs2.readFileSync(STORE_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    if (parsed.version !== 7) {
      const fresh = {
        version: 7,
        openSignals: [],
        contractOverSignals: [],
        dailyArchive: {},
        massages: []
      };
      saveStore(fresh);
      return fresh;
    }
    const loaded2 = {
      version: 7,
      openSignals: Array.isArray(parsed.openSignals) ? parsed.openSignals : [],
      contractOverSignals: Array.isArray(parsed.contractOverSignals) ? parsed.contractOverSignals : [],
      dailyArchive: parsed.dailyArchive && typeof parsed.dailyArchive === "object" ? parsed.dailyArchive : {},
      massages: Array.isArray(parsed.massages) ? parsed.massages : []
    };
    deduplicateStoreSignals(loaded2);
    return loaded2;
  } catch {
    return {
      version: 7,
      openSignals: [],
      contractOverSignals: [],
      dailyArchive: {},
      massages: []
    };
  }
}
function purgeOldMassages(store2, nowMs = Date.now()) {
  const todayKey = getIstParts(nowMs).dateKey;
  const before = store2.massages.length;
  const kept = store2.massages.filter((m) => m.istDateKey === todayKey);
  if (kept.length !== before) {
    store2.massages = kept;
    saveStore(store2);
    return true;
  }
  return false;
}
function saveStore(store2) {
  try {
    ensureDataDir2();
    const tmp = `${STORE_PATH}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify(store2, null, 2), "utf-8");
    fs2.renameSync(tmp, STORE_PATH);
  } catch {
  }
}
function toSortKey(ddMmYyyy) {
  const [dd, mm, yyyy] = ddMmYyyy.split("/");
  if (!dd || !mm || !yyyy) return ddMmYyyy;
  return `${yyyy}-${mm}-${dd}`;
}
function purgeExpiredContractOver(store2, retentionDays, nowMs = Date.now()) {
  const maxAgeMs = retentionDays * 24 * 60 * 60 * 1e3;
  const kept = [];
  let changed = false;
  for (const sig of store2.contractOverSignals) {
    recordClosedSignalInLifetime(sig);
    const refTime = sig.closedAt ?? sig.createdAt;
    if (nowMs - refTime > maxAgeMs) {
      changed = true;
      const existing = store2.dailyArchive[sig.date] ?? {
        date: sig.date,
        sortKey: toSortKey(sig.date),
        totalSuggestions: 0,
        successEntry: 0,
        failEntry: 0,
        openPosition: 0,
        profitRs: 0,
        lossRs: 0,
        netPosition: 0,
        ind1ProfitRs: 0,
        ind1LossRs: 0,
        ind2ProfitRs: 0,
        ind2LossRs: 0
      };
      const isInd1 = sig.signalType === "Rahul's Ind 1";
      existing.totalSuggestions += 1;
      if (sig.result === "Tgt -1 Achieve" || sig.result === "Tgt -2 Achieve") {
        const amt = Math.max(0, Math.round(sig.pnl));
        existing.successEntry += 1;
        existing.profitRs += amt;
        if (isInd1) existing.ind1ProfitRs = (existing.ind1ProfitRs ?? 0) + amt;
        else existing.ind2ProfitRs = (existing.ind2ProfitRs ?? 0) + amt;
      } else if (sig.result === "SL Hit") {
        const amt = Math.max(0, Math.round(Math.abs(sig.pnl)));
        existing.failEntry += 1;
        existing.lossRs += amt;
        if (isInd1) existing.ind1LossRs = (existing.ind1LossRs ?? 0) + amt;
        else existing.ind2LossRs = (existing.ind2LossRs ?? 0) + amt;
      }
      existing.netPosition = existing.profitRs - existing.lossRs;
      store2.dailyArchive[sig.date] = existing;
    } else {
      kept.push(sig);
    }
  }
  if (changed) {
    store2.contractOverSignals = kept;
    saveStore(store2);
  }
  return changed;
}
function buildDailyPositions(store2) {
  const map = /* @__PURE__ */ new Map();
  for (const [date, row] of Object.entries(store2.dailyArchive)) {
    map.set(date, { ...row });
  }
  const addSignalToDay = (sig) => {
    const row = map.get(sig.date) ?? {
      date: sig.date,
      sortKey: toSortKey(sig.date),
      totalSuggestions: 0,
      successEntry: 0,
      failEntry: 0,
      openPosition: 0,
      profitRs: 0,
      lossRs: 0,
      netPosition: 0,
      ind1ProfitRs: 0,
      ind1LossRs: 0,
      ind2ProfitRs: 0,
      ind2LossRs: 0
    };
    const isInd1 = sig.signalType === "Rahul's Ind 1";
    row.totalSuggestions += 1;
    if (sig.result === "OPEN") {
      row.openPosition += 1;
    } else if (sig.result === "Tgt -1 Achieve" || sig.result === "Tgt -2 Achieve") {
      const amt = Math.max(0, Math.round(sig.pnl));
      row.successEntry += 1;
      row.profitRs += amt;
      if (isInd1) row.ind1ProfitRs = (row.ind1ProfitRs ?? 0) + amt;
      else row.ind2ProfitRs = (row.ind2ProfitRs ?? 0) + amt;
    } else if (sig.result === "SL Hit") {
      const amt = Math.max(0, Math.round(Math.abs(sig.pnl)));
      row.failEntry += 1;
      row.lossRs += amt;
      if (isInd1) row.ind1LossRs = (row.ind1LossRs ?? 0) + amt;
      else row.ind2LossRs = (row.ind2LossRs ?? 0) + amt;
    }
    row.netPosition = row.profitRs - row.lossRs;
    map.set(sig.date, row);
  };
  for (const sig of store2.openSignals) addSignalToDay(sig);
  for (const sig of store2.contractOverSignals) addSignalToDay(sig);
  return Array.from(map.values()).sort(
    (a, b) => b.sortKey.localeCompare(a.sortKey)
  );
}
function computeAccuracyMetrics(store2) {
  const daily = buildDailyPositions(store2);
  let totalSuggestions = 0;
  let successCount = 0;
  let failCount = 0;
  let openCount = 0;
  let totalProfitRs = 0;
  let totalLossRs = 0;
  for (const d of daily) {
    totalSuggestions += d.totalSuggestions;
    successCount += d.successEntry;
    failCount += d.failEntry;
    openCount += d.openPosition;
    totalProfitRs += d.profitRs;
    totalLossRs += d.lossRs;
  }
  let tgt1Count = 0;
  let tgt2Count = 0;
  for (const s of store2.contractOverSignals) {
    if (s.result === "Tgt -1 Achieve") tgt1Count += 1;
    if (s.result === "Tgt -2 Achieve") tgt2Count += 1;
  }
  const closedCount = successCount + failCount;
  const accuracyPct = closedCount > 0 ? Math.round(successCount / closedCount * 1e3) / 10 : 0;
  return {
    totalSuggestions,
    successCount,
    failCount,
    openCount,
    accuracyPct,
    totalProfitRs,
    totalLossRs,
    netPnlRs: totalProfitRs - totalLossRs,
    tgt1Count,
    tgt2Count
  };
}
function computeAccuracyMetricsByType(store2, signalType) {
  let successCount = 0;
  let failCount = 0;
  let openCount = 0;
  let totalProfitRs = 0;
  let totalLossRs = 0;
  let tgt1Count = 0;
  let tgt2Count = 0;
  for (const s of store2.openSignals) {
    if ((s.signalType || "Rahul's Ind 2") !== signalType) continue;
    openCount += 1;
  }
  for (const s of store2.contractOverSignals) {
    if ((s.signalType || "Rahul's Ind 2") !== signalType) continue;
    if (s.result === "Tgt -1 Achieve") {
      successCount += 1;
      tgt1Count += 1;
      totalProfitRs += Math.max(0, Math.round(s.pnl));
    } else if (s.result === "Tgt -2 Achieve") {
      successCount += 1;
      tgt2Count += 1;
      totalProfitRs += Math.max(0, Math.round(s.pnl));
    } else if (s.result === "SL Hit") {
      failCount += 1;
      totalLossRs += Math.max(0, Math.round(Math.abs(s.pnl)));
    }
  }
  const totalSuggestions = successCount + failCount + openCount;
  const closedCount = successCount + failCount;
  const accuracyPct = closedCount > 0 ? Math.round(successCount / closedCount * 1e3) / 10 : 0;
  return {
    totalSuggestions,
    successCount,
    failCount,
    openCount,
    accuracyPct,
    totalProfitRs,
    totalLossRs,
    netPnlRs: totalProfitRs - totalLossRs,
    tgt1Count,
    tgt2Count
  };
}
var cachedLifetime = null;
function loadLifetimeLedger() {
  if (cachedLifetime) return cachedLifetime;
  ensureDataDir2();
  if (!fs2.existsSync(LIFETIME_PATH)) {
    const empty = {
      recordedIds: [],
      recordedDedupKeys: [],
      stats: {},
      lastUpdatedDate: getIstParts(Date.now()).ddMmYyyy
    };
    saveLifetimeLedger(empty);
    cachedLifetime = empty;
    return empty;
  }
  try {
    const raw = fs2.readFileSync(LIFETIME_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    const ledger = {
      recordedIds: Array.isArray(parsed.recordedIds) ? parsed.recordedIds : [],
      recordedDedupKeys: Array.isArray(parsed.recordedDedupKeys) ? parsed.recordedDedupKeys : [],
      stats: parsed.stats && typeof parsed.stats === "object" ? parsed.stats : {},
      lastUpdatedDate: parsed.lastUpdatedDate || getIstParts(Date.now()).ddMmYyyy
    };
    cachedLifetime = ledger;
    return ledger;
  } catch {
    const empty = {
      recordedIds: [],
      recordedDedupKeys: [],
      stats: {},
      lastUpdatedDate: getIstParts(Date.now()).ddMmYyyy
    };
    cachedLifetime = empty;
    return empty;
  }
}
function saveLifetimeLedger(ledger) {
  try {
    ensureDataDir2();
    const tmp = `${LIFETIME_PATH}.tmp`;
    fs2.writeFileSync(tmp, JSON.stringify(ledger, null, 2), "utf-8");
    fs2.renameSync(tmp, LIFETIME_PATH);
  } catch {
  }
}
function recordClosedSignalInLifetime(sig) {
  if (sig.result === "OPEN") return false;
  const ledger = loadLifetimeLedger();
  if (!Array.isArray(ledger.recordedDedupKeys)) ledger.recordedDedupKeys = [];
  const dedupKey = normalizeSignalDedupKey(sig);
  if (ledger.recordedIds.includes(sig.id)) {
    if (!ledger.recordedDedupKeys.includes(dedupKey)) {
      ledger.recordedDedupKeys.push(dedupKey);
      saveLifetimeLedger(ledger);
    }
    return false;
  }
  if (ledger.recordedDedupKeys.includes(dedupKey)) {
    return false;
  }
  const signalType = sig.signalType === "Rahul's Ind 1" ? "Rahul's Ind 1" : "Rahul's Ind 2";
  const key = `${signalType}::${sig.scriptId}`;
  const todayStr = sig.date || getIstParts(sig.closedAt ?? Date.now()).ddMmYyyy;
  const cur = ledger.stats[key] ?? {
    signalType,
    scriptId: sig.scriptId,
    scriptName: sig.scriptName,
    totalClosed: 0,
    wins: 0,
    losses: 0,
    profitRs: 0,
    lossRs: 0,
    netPnlRs: 0,
    accuracyPct: 0,
    lastUpdatedDate: todayStr,
    lastUpdatedMs: sig.closedAt ?? Date.now()
  };
  cur.scriptName = sig.scriptName;
  cur.totalClosed += 1;
  if (sig.result === "SL Hit") {
    cur.losses += 1;
    cur.lossRs += Math.max(0, Math.round(Math.abs(sig.pnl)));
  } else {
    cur.wins += 1;
    cur.profitRs += Math.max(0, Math.round(sig.pnl));
  }
  cur.netPnlRs = cur.profitRs - cur.lossRs;
  cur.accuracyPct = cur.totalClosed > 0 ? Math.round(cur.wins / cur.totalClosed * 1e3) / 10 : 0;
  cur.lastUpdatedDate = todayStr;
  cur.lastUpdatedMs = Math.max(cur.lastUpdatedMs, sig.closedAt ?? Date.now());
  ledger.stats[key] = cur;
  ledger.recordedIds.push(sig.id);
  ledger.recordedDedupKeys.push(dedupKey);
  ledger.lastUpdatedDate = getIstParts(Date.now()).ddMmYyyy;
  saveLifetimeLedger(ledger);
  return true;
}
function syncAllClosedToLifetime(store2) {
  let added = 0;
  for (const sig of store2.contractOverSignals) {
    if (recordClosedSignalInLifetime(sig)) added += 1;
  }
  return added;
}
function getLifetimeBestSummary() {
  const ledger = loadLifetimeLedger();
  const sortFn = (a, b) => {
    if (b.netPnlRs !== a.netPnlRs) return b.netPnlRs - a.netPnlRs;
    if (b.profitRs !== a.profitRs) return b.profitRs - a.profitRs;
    return b.accuracyPct - a.accuracyPct;
  };
  const all = Object.values(ledger.stats);
  const ind1Ranking = all.filter((s) => s.signalType === "Rahul's Ind 1").sort(sortFn);
  const ind2Ranking = all.filter((s) => s.signalType === "Rahul's Ind 2").sort(sortFn);
  return {
    ind1Best: ind1Ranking[0] ?? null,
    ind2Best: ind2Ranking[0] ?? null,
    ind1Ranking,
    ind2Ranking,
    totalArchivedTrades: ledger.recordedIds.length,
    lastUpdatedDate: ledger.lastUpdatedDate
  };
}
function replaceLifetimeLedger(incoming) {
  if (!incoming || typeof incoming !== "object") return;
  const current = loadLifetimeLedger();
  const mergedIds = Array.from(
    /* @__PURE__ */ new Set([
      ...current.recordedIds,
      ...Array.isArray(incoming.recordedIds) ? incoming.recordedIds : []
    ])
  );
  const mergedKeys = Array.from(
    /* @__PURE__ */ new Set([
      ...Array.isArray(current.recordedDedupKeys) ? current.recordedDedupKeys : [],
      ...Array.isArray(incoming.recordedDedupKeys) ? incoming.recordedDedupKeys : []
    ])
  );
  const mergedStats = { ...current.stats };
  if (incoming.stats && typeof incoming.stats === "object") {
    for (const [k, v] of Object.entries(incoming.stats)) {
      if (!v || typeof v !== "object") continue;
      const existing = mergedStats[k];
      if (!existing || (v.totalClosed ?? 0) >= existing.totalClosed) {
        mergedStats[k] = v;
      }
    }
  }
  const next = {
    recordedIds: mergedIds,
    recordedDedupKeys: mergedKeys,
    stats: mergedStats,
    lastUpdatedDate: incoming.lastUpdatedDate || current.lastUpdatedDate
  };
  cachedLifetime = next;
  saveLifetimeLedger(next);
}

// server/marketHours.ts
var INDIAN_TRADING_HOLIDAYS = {
  // 2025
  "2025-02-26": "Mahashivratri",
  "2025-03-14": "Holi",
  "2025-03-31": "Id-ul-Fitr (Ramzan Id)",
  "2025-04-10": "Shri Mahavir Jayanti",
  "2025-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2025-04-18": "Good Friday",
  "2025-05-01": "Maharashtra Day",
  "2025-08-15": "Independence Day",
  "2025-08-27": "Ganesh Chaturthi",
  "2025-10-02": "Mahatma Gandhi Jayanti / Dussehra",
  "2025-10-21": "Diwali Laxmi Pujan",
  "2025-10-22": "Diwali Balipratipada",
  "2025-11-05": "Prakash Gurpurb Sri Guru Nanak Dev",
  "2025-12-25": "Christmas",
  // 2026
  "2026-01-26": "Republic Day",
  "2026-03-03": "Holi",
  "2026-03-26": "Shri Ram Navami",
  "2026-03-31": "Shri Mahavir Jayanti",
  "2026-04-03": "Good Friday",
  "2026-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2026-05-01": "Maharashtra Day",
  "2026-05-28": "Bakri Id",
  "2026-06-26": "Muharram",
  "2026-09-14": "Ganesh Chaturthi",
  "2026-10-02": "Mahatma Gandhi Jayanti",
  "2026-10-20": "Dussehra",
  "2026-11-10": "Diwali Balipratipada",
  "2026-11-24": "Prakash Gurpurb Sri Guru Nanak Dev",
  "2026-12-25": "Christmas",
  // 2027
  "2027-01-26": "Republic Day",
  "2027-03-06": "Mahashivratri",
  "2027-03-22": "Holi",
  "2027-03-26": "Good Friday",
  "2027-04-14": "Dr. Baba Saheb Ambedkar Jayanti",
  "2027-04-15": "Shri Ram Navami",
  "2027-04-19": "Shri Mahavir Jayanti",
  "2027-05-01": "Maharashtra Day",
  "2027-08-15": "Independence Day",
  "2027-09-04": "Ganesh Chaturthi",
  "2027-10-02": "Mahatma Gandhi Jayanti",
  "2027-10-09": "Dussehra",
  "2027-10-29": "Diwali Laxmi Pujan",
  "2027-11-14": "Prakash Gurpurb Sri Guru Nanak Dev",
  "2027-12-25": "Christmas"
};
var IND2_WINDOW_START_MINUTES = 9 * 60;
var IND2_WINDOW_END_MINUTES = 23 * 60 + 30;
function getHolidayInfo(nowMs = Date.now()) {
  const ist = getIstParts(nowMs);
  const isWeekend = ist.weekday === 0 || ist.weekday === 6;
  const holidayName = INDIAN_TRADING_HOLIDAYS[ist.dateKey] ?? null;
  return {
    dateKey: ist.dateKey,
    isWeekend,
    isHoliday: Boolean(holidayName),
    holidayName
  };
}
function isAllSignalsWindowOpen(nowMs = Date.now()) {
  const ist = getIstParts(nowMs);
  const holiday = getHolidayInfo(nowMs);
  if (holiday.isWeekend) {
    return {
      allowed: false,
      reason: "Weekend (Market Closed) \u2014 No Rahul\u2019s Ind 1, Ind 2 or other suggestions today"
    };
  }
  if (holiday.isHoliday) {
    return {
      allowed: false,
      reason: `Trading Holiday (${holiday.holidayName}) \u2014 No Rahul\u2019s Ind 1, Ind 2 or other suggestions today`
    };
  }
  if (ist.minutesOfDay < IND2_WINDOW_START_MINUTES || ist.minutesOfDay > IND2_WINDOW_END_MINUTES) {
    return {
      allowed: false,
      reason: "Rahul's Ind 1, Ind 2 & all suggestions run strictly 9:00 AM \u2013 11:30 PM IST"
    };
  }
  return { allowed: true, reason: null };
}
function getTradingSessionStatus(nowMs = Date.now()) {
  const holiday = getHolidayInfo(nowMs);
  const windowStatus = isAllSignalsWindowOpen(nowMs);
  return {
    isTradingHoliday: holiday.isHoliday,
    holidayName: holiday.holidayName,
    isWeekend: holiday.isWeekend,
    isInd2WindowOpen: windowStatus.allowed,
    ind2WindowLabel: "09:00 AM \u2013 11:30 PM IST",
    ind2BlockReason: windowStatus.reason
  };
}

// server/marketData.ts
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
var MONTHS_UPPER2 = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC"
];
var GROWW_OC_SLUGS = {
  NIFTY50: "nifty",
  BANKNIFTY: "nifty-bank",
  SENSEX: "sp-bse-sensex",
  RELIANCE: "reliance-industries-ltd",
  HDFCBANK: "hdfc-bank-ltd",
  ICICIBANK: "icici-bank-ltd",
  INFY: "infosys-ltd",
  SBIN: "state-bank-of-india",
  KOTAKBANK: "kotak-mahindra-bank-ltd",
  LT: "larsen-toubro-ltd",
  TRENT: "trent-ltd",
  HCLTECH: "hcl-technologies-ltd"
};
var MCX_YAHOO_PROXY = {
  GOLD: "GC=F",
  GOLDM: "GC=F",
  GOLDTEN: "GC=F",
  GOLDGUINEA: "GC=F",
  GOLDPETAL: "GC=F",
  SILVER: "SI=F",
  SILVERM: "SI=F",
  SILVERMIC: "SI=F",
  CRUDEOIL: "CL=F",
  CRUDEOILM: "CL=F",
  NATURALGAS: "NG=F",
  NATGASMINI: "NG=F",
  COPPER: "HG=F",
  ALUMINIUM: "ALI=F",
  ALUMINI: "ALI=F",
  ZINC: "ZNC=F",
  ZINCMINI: "ZNC=F"
};
function ddMmmYyyyToIso(d) {
  const m = /^(\d{2})([A-Z]{3})(\d{4})$/.exec(d.trim().toUpperCase());
  if (!m) return void 0;
  const idx = MONTHS_UPPER2.indexOf(m[2]);
  if (idx < 0) return void 0;
  return `${m[3]}-${String(idx + 1).padStart(2, "0")}-${m[1]}`;
}
function isoToDdMmmYyyy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return void 0;
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return void 0;
  return `${m[3]}${MONTHS_UPPER2[monthIdx]}${m[1]}`;
}
var MarketDataManager = class {
  constructor(getSettings) {
    this.getSettings = getSettings;
  }
  getSettings;
  states = /* @__PURE__ */ new Map();
  // Official Exchange Live Option LTPs: key = `${symbol}_${strike}_${side}`
  liveOptionLtpMap = /* @__PURE__ */ new Map();
  // Official Exchange Live Option Chain Stats (Volume + OI per strike)
  liveOptionStatsMap = /* @__PURE__ */ new Map();
  officialExpiryMap = /* @__PURE__ */ new Map();
  mcxCatalogRows = [];
  mcxScaleFactor = /* @__PURE__ */ new Map();
  swissquoteRatio = /* @__PURE__ */ new Map();
  swissquoteSpotUsd = /* @__PURE__ */ new Map();
  growwLastSyncByScript = /* @__PURE__ */ new Map();
  mcxFutExpiryIso = /* @__PURE__ */ new Map([
    ["GOLDM", "2027-01-05"],
    ["SILVERM", "2027-02-26"]
  ]);
  yahooDailyChangePct = /* @__PURE__ */ new Map();
  lastStockOcSyncMs = 0;
  usdInr = 92.3;
  isMcxOnline = false;
  isMoneycontrolOnline = false;
  isSwissquoteOnline = false;
  isGrowwOnline = false;
  hasSensexOfficialSync = false;
  swissquoteTimer = null;
  exchangeSyncTimer = null;
  slowBarsTimer = null;
  sqInFlight = false;
  exchangeInFlight = false;
  lastOnDemandQuoteMs = 0;
  lastOnDemandBarsMs = 0;
  async init(startBackgroundTimers = true) {
    await this.pollSwissquoteAndParity().catch(() => {
    });
    await this.syncHistoricalYahooBars().catch(() => {
    });
    await this.syncOfficialExchangeQuotes(true).catch(() => {
    });
    const now = Date.now();
    this.lastOnDemandQuoteMs = now;
    this.lastOnDemandBarsMs = now;
    if (!startBackgroundTimers) return;
    this.swissquoteTimer = setInterval(() => {
      void this.pollSwissquoteAndParity();
    }, 200);
    this.exchangeSyncTimer = setInterval(() => {
      void this.syncOfficialExchangeQuotes(false);
    }, 200);
    this.slowBarsTimer = setInterval(() => {
      void this.syncHistoricalYahooBars();
    }, 3e4);
  }
  async refreshLiveOnDemand(nowMs = Date.now()) {
    const tasks = [];
    if (nowMs - this.lastOnDemandQuoteMs >= 200) {
      this.lastOnDemandQuoteMs = nowMs;
      tasks.push(this.pollSwissquoteAndParity(), this.syncOfficialExchangeQuotes(false));
    }
    if (nowMs - this.lastOnDemandBarsMs >= 3e4) {
      this.lastOnDemandBarsMs = nowMs;
      tasks.push(this.syncHistoricalYahooBars());
    }
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }
  stop() {
    if (this.swissquoteTimer) clearInterval(this.swissquoteTimer);
    if (this.exchangeSyncTimer) clearInterval(this.exchangeSyncTimer);
    if (this.slowBarsTimer) clearInterval(this.slowBarsTimer);
    this.swissquoteTimer = null;
    this.exchangeSyncTimer = null;
    this.slowBarsTimer = null;
  }
  isMarketOpen(script, nowMs = Date.now()) {
    if (this.getSettings().execution.feedMode === "ACTIVE_SIMULATOR") {
      return true;
    }
    const ist = getIstParts(nowMs);
    if (script.segment === "COMEX") {
      if (ist.weekday === 0) return false;
      if (ist.weekday === 6) return ist.minutesOfDay < 3 * 60 + 30;
      if (ist.weekday === 1) return ist.minutesOfDay >= 3 * 60 + 30;
      return true;
    }
    if (ist.weekday === 0 || ist.weekday === 6) return false;
    const holiday = getHolidayInfo(nowMs);
    if (holiday.isHoliday) return false;
    if (script.segment === "MCX") {
      return ist.minutesOfDay >= 9 * 60 && ist.minutesOfDay <= 23 * 60 + 55;
    }
    return ist.minutesOfDay >= 9 * 60 + 15 && ist.minutesOfDay <= 15 * 60 + 30;
  }
  getUsdInr() {
    return this.usdInr;
  }
  getSourceTag(script) {
    if (script.segment === "COMEX") {
      return this.isSwissquoteOnline ? "Swissquote+Yahoo" : "Yahoo GC=F/SI=F";
    }
    if (script.segment === "MCX") {
      return this.isMoneycontrolOnline ? `MCX/MC${this.isSwissquoteOnline ? "+SQ" : ""}` : `MCX${this.isSwissquoteOnline ? "+SQ" : ""}`;
    }
    return (this.growwLastSyncByScript.get(script.id) ?? 0) > 0 ? "Groww" : "NSE/BSE/TV";
  }
  getSourceStatusLabel(nowMs = Date.now()) {
    if (this.getSettings().execution.feedMode === "ACTIVE_SIMULATOR") {
      return "Simulator Testing Mode (4\u20135 Hz Active Stream)";
    }
    const nseOpen = this.isMarketOpen(
      {
        id: "NIFTY50",
        displayName: "NIFTY50",
        yahooSymbol: "^NSEI",
        segment: "INDEX",
        lotSize: 65,
        strikeStep: 50,
        expiryType: "WEEKLY",
        expiryWeekday: 2,
        enabled: true,
        decimals: 2
      },
      nowMs
    );
    const mcxOpen = this.isMarketOpen(
      {
        id: "GOLDM",
        displayName: "GOLD MINI",
        yahooSymbol: "GC=F",
        segment: "MCX",
        lotSize: 10,
        strikeStep: 100,
        expiryType: "MONTHLY",
        expiryWeekday: 5,
        enabled: true,
        decimals: 0
      },
      nowMs
    );
    const holiday = getHolidayInfo(nowMs);
    const holidayTag = holiday.isHoliday ? ` \u2022 HOLIDAY: ${holiday.holidayName}` : "";
    const feeds = [
      nseOpen ? `${this.isGrowwOnline ? "Groww PRIMARY" : "NSE/BSE"} LIVE (5 Hz)` : `${holiday.isHoliday ? "NSE/BSE Holiday" : this.isGrowwOnline ? "Groww Close" : "NSE/BSE Closed"}`,
      mcxOpen ? `MCX${this.isMoneycontrolOnline ? "+MC" : ""}${this.isSwissquoteOnline ? "+Swissquote 5Hz" : ""} LIVE` : holiday.isHoliday ? "MCX Holiday" : "MCX Closed",
      this.isSwissquoteOnline ? "USD Spot Swissquote+Yahoo LIVE" : "Yahoo GC=F/SI=F"
    ];
    return `Public Feeds (${feeds.join(" \u2022 ")})${holidayTag}`;
  }
  getState(scriptId) {
    return this.states.get(scriptId);
  }
  getAllStates() {
    return Array.from(this.states.values());
  }
  getOfficialOptionExpiry(scriptId) {
    return this.officialExpiryMap.get(scriptId);
  }
  async fetchYahooChart(symbol, range = "5d", interval = "5m") {
    const hosts = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"];
    for (const host of hosts) {
      try {
        const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
          symbol
        )}?interval=${interval}&range=${range}`;
        const res = await fetch(url, {
          headers: { "User-Agent": BROWSER_UA },
          signal: AbortSignal.timeout(5500)
        });
        if (!res.ok) continue;
        const json = await res.json();
        const result = json?.chart?.result?.[0];
        if (!result || !result.timestamp) continue;
        const meta = result.meta ?? {};
        const quote = result.indicators?.quote?.[0] ?? {};
        const ts = result.timestamp;
        const opens = quote.open ?? [];
        const highs = quote.high ?? [];
        const lows = quote.low ?? [];
        const closes = quote.close ?? [];
        const volumes = quote.volume ?? [];
        const dedup = /* @__PURE__ */ new Map();
        let lastValidClose = meta.chartPreviousClose ?? 0;
        for (let i = 0; i < ts.length; i++) {
          const t = ts[i];
          const c = closes[i];
          const o = opens[i];
          const h = highs[i];
          const l = lows[i];
          if (t == null || c == null || !Number.isFinite(c)) continue;
          const closeVal = c;
          const openVal = o != null && Number.isFinite(o) ? o : lastValidClose || closeVal;
          const highVal = h != null && Number.isFinite(h) ? Math.max(h, openVal, closeVal) : Math.max(openVal, closeVal);
          const lowVal = l != null && Number.isFinite(l) ? Math.min(l, openVal, closeVal) : Math.min(openVal, closeVal);
          const volVal = volumes[i] != null && Number.isFinite(volumes[i]) ? Math.max(0, volumes[i]) : 0;
          dedup.set(t, {
            time: t,
            open: openVal,
            high: highVal,
            low: lowVal,
            close: closeVal,
            volume: volVal
          });
          lastValidClose = closeVal;
        }
        const bars = Array.from(dedup.values()).sort((a, b) => a.time - b.time);
        if (bars.length > 0) return { meta, bars };
      } catch {
      }
    }
    return null;
  }
  async syncHistoricalYahooBars() {
    const settings = this.getSettings();
    const isSim = settings.execution.feedMode === "ACTIVE_SIMULATOR";
    const fx = await this.fetchYahooChart("INR=X", "1d", "5m");
    if (fx?.meta?.regularMarketPrice) {
      this.usdInr = fx.meta.regularMarketPrice;
    }
    await Promise.all(
      settings.scripts.filter((s) => s.enabled).map(async (script) => {
        const existing = this.states.get(script.id);
        if (isSim && existing && existing.bars.length > 30) {
          existing.script = script;
          return;
        }
        const data = await this.fetchYahooChart(script.yahooSymbol, "5d", "5m");
        if (!data) {
          if (!existing) this.initFallbackState(script);
          return;
        }
        const yahooSpot = data.meta.regularMarketPrice ?? data.bars[data.bars.length - 1].close;
        const yahooPrevRaw = data.meta.previousClose ?? data.meta.chartPreviousClose ?? yahooSpot;
        if ((script.id === "XAUUSD" || script.id === "XAGUSD") && yahooPrevRaw > 0) {
          this.yahooDailyChangePct.set(script.id, (yahooSpot - yahooPrevRaw) / yahooPrevRaw);
        }
        let scale = 1;
        if (script.segment === "COMEX") {
          const sqKey = script.id === "XAUUSD" ? "GOLDM" : "SILVERM";
          const sqSpot = this.swissquoteSpotUsd.get(sqKey);
          scale = sqSpot && yahooSpot > 0 ? sqSpot / yahooSpot : 1;
        } else if (script.segment === "MCX") {
          scale = this.mcxScaleFactor.get(script.id) ?? (script.id === "GOLDM" ? 34.1 : 3560);
        }
        const scaledBars = data.bars.map((b) => ({
          time: b.time,
          open: this.roundPrice(b.open * scale, script.decimals),
          high: this.roundPrice(b.high * scale, script.decimals),
          low: this.roundPrice(b.low * scale, script.decimals),
          close: this.roundPrice(b.close * scale, script.decimals),
          volume: b.volume > 0 ? b.volume : script.segment === "MCX" || script.segment === "COMEX" ? 850 : 0
        }));
        const spot = this.roundPrice(yahooSpot * scale, script.decimals);
        const lastDayKey = getIstParts(scaledBars[scaledBars.length - 1].time * 1e3).dateKey;
        const prevDayBars = scaledBars.filter(
          (b) => getIstParts(b.time * 1e3).dateKey < lastDayKey
        );
        const prevClose = script.segment === "COMEX" && yahooPrevRaw > 0 ? this.roundPrice(yahooPrevRaw * scale, script.decimals) : prevDayBars.length > 0 ? prevDayBars[prevDayBars.length - 1].close : this.roundPrice(yahooPrevRaw * scale, script.decimals);
        const todayBars = scaledBars.filter(
          (b) => getIstParts(b.time * 1e3).dateKey === lastDayKey
        );
        const dayHigh = todayBars.length > 0 ? Math.max(...todayBars.map((b) => b.high)) : spot;
        const dayLow = todayBars.length > 0 ? Math.min(...todayBars.map((b) => b.low)) : spot;
        if (!existing) {
          this.states.set(script.id, {
            script,
            bars: scaledBars,
            price: spot,
            anchorPrice: spot,
            prevClose,
            dayHigh,
            dayLow,
            lastExchangeSyncMs: Date.now(),
            trendBias: 1,
            simBarStartMs: Date.now()
          });
        } else {
          existing.script = script;
          const barMap = /* @__PURE__ */ new Map();
          for (const b of scaledBars) barMap.set(b.time, b);
          const latestExisting = existing.bars[existing.bars.length - 1];
          const latestYahoo = scaledBars[scaledBars.length - 1];
          if (latestExisting && latestYahoo && latestExisting.time >= latestYahoo.time) {
            barMap.set(latestExisting.time, latestExisting);
          }
          existing.bars = Array.from(barMap.values()).sort((a, b) => a.time - b.time);
        }
      })
    );
  }
  /**
   * High-frequency 220ms (4-5x/sec) Swissquote XAU/USD & XAG/USD live spot stream
   * mapped smoothly onto official MCX Gold Mini & Silver Mini INR prices.
   */
  async pollSwissquoteAndParity() {
    if (this.sqInFlight) return;
    const settings = this.getSettings();
    if (settings.execution.feedMode === "ACTIVE_SIMULATOR") return;
    const goldCfg = settings.scripts.find((s) => s.id === "GOLDM");
    const silverCfg = settings.scripts.find((s) => s.id === "SILVERM");
    const xauCfg = settings.scripts.find((s) => s.id === "XAUUSD");
    const xagCfg = settings.scripts.find((s) => s.id === "XAGUSD");
    const nowMs = Date.now();
    const mcxOpen = (goldCfg ? this.isMarketOpen(goldCfg, nowMs) : false) || (silverCfg ? this.isMarketOpen(silverCfg, nowMs) : false);
    const comexOpen = (xauCfg ? this.isMarketOpen(xauCfg, nowMs) : false) || (xagCfg ? this.isMarketOpen(xagCfg, nowMs) : false);
    if (!mcxOpen && !comexOpen) {
      return;
    }
    this.sqInFlight = true;
    try {
      const fetchSq = async (metal) => {
        try {
          const r = await fetch(
            `https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${metal}/USD`,
            { signal: AbortSignal.timeout(900) }
          );
          if (!r.ok) return null;
          const j = await r.json();
          const p = j?.[0]?.spreadProfilePrices?.[0];
          if (p && p.bid && p.ask) return (p.bid + p.ask) / 2;
        } catch {
        }
        return null;
      };
      const [xauMid, xagMid] = await Promise.all([fetchSq("XAU"), fetchSq("XAG")]);
      if (xauMid && xauMid > 0) {
        this.isSwissquoteOnline = true;
        this.swissquoteSpotUsd.set("GOLDM", xauMid);
        const xauSt = this.states.get("XAUUSD");
        if (xauSt && comexOpen) {
          const roundedUsd = this.roundPrice(xauMid, xauSt.script.decimals);
          xauSt.price = roundedUsd;
          xauSt.anchorPrice = roundedUsd;
          const pct = this.yahooDailyChangePct.get("XAUUSD");
          if (pct !== void 0 && Math.abs(pct) < 0.25 && (!xauSt.prevClose || xauSt.prevClose <= 0)) {
            xauSt.prevClose = this.roundPrice(roundedUsd / (1 + pct), xauSt.script.decimals);
          }
          if (roundedUsd > xauSt.dayHigh) xauSt.dayHigh = roundedUsd;
          if (roundedUsd < xauSt.dayLow) xauSt.dayLow = roundedUsd;
          xauSt.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(xauSt, roundedUsd, nowMs);
        }
        const st = this.states.get("GOLDM");
        if (st && mcxOpen) {
          const ratio = this.swissquoteRatio.get("GOLDM") ?? (st.anchorPrice > 0 ? st.anchorPrice / xauMid : 10 / 31.1034768 * this.usdInr * 1.07);
          const liveInr = Math.round(xauMid * ratio);
          st.price = liveInr;
          if (liveInr > st.dayHigh) st.dayHigh = liveInr;
          if (liveInr < st.dayLow) st.dayLow = liveInr;
          st.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(st, liveInr, nowMs);
        }
      }
      if (xagMid && xagMid > 0) {
        this.isSwissquoteOnline = true;
        this.swissquoteSpotUsd.set("SILVERM", xagMid);
        const xagSt = this.states.get("XAGUSD");
        if (xagSt && comexOpen) {
          const roundedUsd = this.roundPrice(xagMid, xagSt.script.decimals);
          xagSt.price = roundedUsd;
          xagSt.anchorPrice = roundedUsd;
          const pct = this.yahooDailyChangePct.get("XAGUSD");
          if (pct !== void 0 && Math.abs(pct) < 0.25 && (!xagSt.prevClose || xagSt.prevClose <= 0)) {
            xagSt.prevClose = this.roundPrice(roundedUsd / (1 + pct), xagSt.script.decimals);
          }
          if (roundedUsd > xagSt.dayHigh) xagSt.dayHigh = roundedUsd;
          if (roundedUsd < xagSt.dayLow) xagSt.dayLow = roundedUsd;
          xagSt.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(xagSt, roundedUsd, nowMs);
        }
        const st = this.states.get("SILVERM");
        if (st && mcxOpen) {
          const ratio = this.swissquoteRatio.get("SILVERM") ?? (st.anchorPrice > 0 ? st.anchorPrice / xagMid : 1e3 / 31.1034768 * this.usdInr * 1.085);
          const liveInr = Math.round(xagMid * ratio);
          st.price = liveInr;
          if (liveInr > st.dayHigh) st.dayHigh = liveInr;
          if (liveInr < st.dayLow) st.dayLow = liveInr;
          st.lastExchangeSyncMs = nowMs;
          this.applyLivePriceToBar(st, liveInr, nowMs);
        }
      }
    } finally {
      this.sqInFlight = false;
    }
  }
  async syncOfficialExchangeQuotes(forceAll) {
    if (this.exchangeInFlight) return;
    const settings = this.getSettings();
    if (settings.execution.feedMode === "ACTIVE_SIMULATOR") return;
    this.exchangeInFlight = true;
    const nowMs = Date.now();
    try {
      const nseOpen = forceAll || !this.hasSensexOfficialSync || this.isMarketOpen(settings.scripts[1], nowMs);
      const mcxOpen = forceAll || this.isMarketOpen(settings.scripts[3], nowMs);
      const tasks = [];
      if (mcxOpen) tasks.push(this.syncMcxAndComexQuotes(nowMs));
      if (nseOpen) tasks.push(this.syncGrowwNseBseTradingView(nowMs));
      await Promise.all(tasks);
    } finally {
      this.exchangeInFlight = false;
    }
  }
  async syncMcxAndComexQuotes(nowMs) {
    const mcSynced = /* @__PURE__ */ new Set();
    await Promise.all(
      ["GOLDM", "SILVERM"].map(async (sym) => {
        try {
          const expIso = this.mcxFutExpiryIso.get(sym) ?? (sym === "GOLDM" ? "2027-01-05" : "2027-02-26");
          const rMc = await fetch(
            `https://priceapi.moneycontrol.com/pricefeed/mcx/commodityfutures/${sym}?expiry=${expIso}`,
            { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3e3) }
          );
          if (!rMc.ok) return;
          const mc = await rMc.json();
          const ltp = Number((mc?.data?.lastPrice || "").replace(/,/g, "")) || 0;
          const prev = Number((mc?.data?.prevClose || "").replace(/,/g, "")) || 0;
          const high = Number((mc?.data?.highPrice || "").replace(/,/g, "")) || 0;
          const low = Number((mc?.data?.lowPrice || "").replace(/,/g, "")) || 0;
          const st = this.states.get(sym);
          if (ltp > 0 && st) {
            this.isMoneycontrolOnline = true;
            mcSynced.add(sym);
            const lastBar = st.bars[st.bars.length - 1];
            if (lastBar && lastBar.close > 0 && !this.mcxScaleFactor.has(sym)) {
              const ratio = ltp / lastBar.close;
              if (ratio > 0.5 && ratio < 2) {
                for (const b of st.bars) {
                  b.open = this.roundPrice(b.open * ratio, st.script.decimals);
                  b.high = this.roundPrice(b.high * ratio, st.script.decimals);
                  b.low = this.roundPrice(b.low * ratio, st.script.decimals);
                  b.close = this.roundPrice(b.close * ratio, st.script.decimals);
                }
              }
            }
            const comexBase = this.yahooRawSpotCache.get(sym);
            if (comexBase && comexBase > 0) this.mcxScaleFactor.set(sym, ltp / comexBase);
            const sqUsd = this.swissquoteSpotUsd.get(sym);
            if (sqUsd && sqUsd > 0) this.swissquoteRatio.set(sym, ltp / sqUsd);
            st.anchorPrice = ltp;
            if (!this.isSwissquoteOnline) st.price = ltp;
            if (prev > 0) st.prevClose = prev;
            if (high > 0) st.dayHigh = high;
            if (low > 0) st.dayLow = low;
            st.lastExchangeSyncMs = nowMs;
          }
        } catch {
        }
      })
    );
    try {
      const [tvFut, tvFx] = await Promise.all([
        fetch("https://scanner.tradingview.com/futures/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
          body: JSON.stringify({
            symbols: { tickers: ["COMEX:GC1!", "COMEX:SI1!"] },
            columns: ["close", "change", "change_abs", "high", "low"]
          }),
          signal: AbortSignal.timeout(3e3)
        }),
        fetch("https://scanner.tradingview.com/forex/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
          body: JSON.stringify({
            symbols: { tickers: ["FX_IDC:USDINR"] },
            columns: ["close"]
          }),
          signal: AbortSignal.timeout(3e3)
        })
      ]);
      if (tvFx.ok) {
        const fxJson = await tvFx.json();
        const rate = fxJson?.data?.[0]?.d?.[0];
        if (rate && rate > 0) this.usdInr = rate;
      }
      if (tvFut.ok) {
        const fJson = await tvFut.json();
        for (const item of fJson.data || []) {
          const sym = item.s === "COMEX:GC1!" ? "GOLDM" : item.s === "COMEX:SI1!" ? "SILVERM" : null;
          if (sym && item.d?.[0]) {
            this.yahooRawSpotCache.set(sym, item.d[0]);
          }
        }
      }
    } catch {
    }
    try {
      const res = await fetch(
        "https://www.mcxindia.com/market-data/market-watch/GetMarketWatch?culture=en",
        {
          headers: {
            "User-Agent": BROWSER_UA,
            Referer: "https://www.mcxindia.com/market-data/market-watch",
            "X-Requested-With": "XMLHttpRequest"
          },
          signal: AbortSignal.timeout(5e3)
        }
      );
      if (!res.ok) return;
      const json = await res.json();
      const rows = json?.data?.Data;
      if (!Array.isArray(rows) || rows.length === 0) return;
      this.isMcxOnline = true;
      this.mcxCatalogRows = rows;
      for (const sym of ["GOLDM", "SILVERM"]) {
        const futRows = rows.filter((r) => r.Symbol === sym && r.InstrumentName === "FUTCOM" && r.LTP > 0).sort((a, b) => (b.Volume || 0) - (a.Volume || 0));
        const activeFut = futRows[0];
        const st = this.states.get(sym);
        if (activeFut && st) {
          const activeIso = ddMmmYyyyToIso(activeFut.ExpiryDate);
          if (activeIso) this.mcxFutExpiryIso.set(sym, activeIso);
          if (!mcSynced.has(sym)) {
            const lastBar = st.bars[st.bars.length - 1];
            if (lastBar && lastBar.close > 0 && !this.mcxScaleFactor.has(sym)) {
              const ratio = activeFut.LTP / lastBar.close;
              if (ratio > 0.5 && ratio < 2) {
                for (const b of st.bars) {
                  b.open = this.roundPrice(b.open * ratio, st.script.decimals);
                  b.high = this.roundPrice(b.high * ratio, st.script.decimals);
                  b.low = this.roundPrice(b.low * ratio, st.script.decimals);
                  b.close = this.roundPrice(b.close * ratio, st.script.decimals);
                }
              }
            }
            const comexBase = this.yahooRawSpotCache.get(sym);
            if (comexBase && comexBase > 0) {
              this.mcxScaleFactor.set(sym, activeFut.LTP / comexBase);
            }
            const sqUsd = this.swissquoteSpotUsd.get(sym);
            if (sqUsd && sqUsd > 0) {
              this.swissquoteRatio.set(sym, activeFut.LTP / sqUsd);
            }
            st.anchorPrice = activeFut.LTP;
            if (!this.isSwissquoteOnline) {
              st.price = activeFut.LTP;
            }
            st.prevClose = activeFut.PreviousClose || st.prevClose;
            st.dayHigh = activeFut.High || Math.max(st.dayHigh, activeFut.LTP);
            st.dayLow = activeFut.Low || Math.min(st.dayLow, activeFut.LTP);
            st.lastExchangeSyncMs = nowMs;
          }
        }
        const optRows = rows.filter(
          (r) => r.Symbol === sym && r.InstrumentName === "OPTFUT" && (r.OptionType === "CE" || r.OptionType === "PE") && r.LTP > 0
        );
        if (optRows.length > 0) {
          const expVol = /* @__PURE__ */ new Map();
          for (const o of optRows) {
            expVol.set(o.ExpiryDate, (expVol.get(o.ExpiryDate) || 0) + (o.Volume || 0));
          }
          const topExpiry = Array.from(expVol.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
          if (topExpiry) {
            this.officialExpiryMap.set(sym, topExpiry);
            if (st) st.officialOptionExpiry = topExpiry;
            for (const o of optRows) {
              if (o.ExpiryDate === topExpiry) {
                this.liveOptionLtpMap.set(`${sym}_${o.StrikePrice}_${o.OptionType}`, o.LTP);
                let byStrike = this.liveOptionStatsMap.get(sym);
                if (!byStrike) {
                  byStrike = /* @__PURE__ */ new Map();
                  this.liveOptionStatsMap.set(sym, byStrike);
                }
                const cur = byStrike.get(o.StrikePrice) ?? { ceVol: 0, ceOi: 0, peVol: 0, peOi: 0 };
                if (o.OptionType === "CE") {
                  cur.ceVol = Number(o.Volume) || 0;
                  cur.ceOi = Number(o.OpenInterest) || 0;
                } else {
                  cur.peVol = Number(o.Volume) || 0;
                  cur.peOi = Number(o.OpenInterest) || 0;
                }
                byStrike.set(o.StrikePrice, cur);
              }
            }
          }
        }
      }
    } catch {
    }
  }
  yahooRawSpotCache = /* @__PURE__ */ new Map();
  async syncGrowwNseBseTradingView(nowMs) {
    const settings = this.getSettings();
    const shouldSyncStockOc = nowMs - this.lastStockOcSyncMs >= 3e3;
    if (shouldSyncStockOc) this.lastStockOcSyncMs = nowMs;
    await Promise.all([
      (async () => {
        try {
          const [rN, rB, rS] = await Promise.all([
            fetch(
              "https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/NIFTY",
              { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            ),
            fetch(
              "https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_indices_ohlc/BANKNIFTY",
              { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            ),
            fetch(
              "https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/BSE/segment/CASH/latest_indices_ohlc/SENSEX",
              { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            )
          ]);
          for (const [id, r] of [
            ["NIFTY50", rN],
            ["BANKNIFTY", rB],
            ["SENSEX", rS]
          ]) {
            if (!r.ok) continue;
            const g = await r.json();
            const ltp = g.value || g.indexIndicativePrice;
            const st = this.states.get(id);
            if (st && ltp && ltp > 0) {
              this.isGrowwOnline = true;
              if (id === "SENSEX") this.hasSensexOfficialSync = true;
              this.growwLastSyncByScript.set(id, nowMs);
              st.price = ltp;
              st.anchorPrice = ltp;
              if (g.close && g.close > 0) st.prevClose = g.close;
              if (g.high && g.high > 0) st.dayHigh = g.high;
              if (g.low && g.low > 0) st.dayLow = g.low;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, ltp, nowMs);
            }
          }
        } catch {
        }
      })(),
      // Groww Live Option Chain for NIFTY, BANKNIFTY, and SENSEX (strict primary)
      this.syncGrowwOptionChain("NIFTY50", GROWW_OC_SLUGS.NIFTY50),
      this.syncGrowwOptionChain("BANKNIFTY", GROWW_OC_SLUGS.BANKNIFTY),
      this.syncGrowwOptionChain("SENSEX", GROWW_OC_SLUGS.SENSEX),
      // Groww Live Option Chains for ALL NSE Stocks (throttled every 3s)
      ...shouldSyncStockOc ? settings.scripts.filter((s) => s.enabled && s.segment === "STOCK" && GROWW_OC_SLUGS[s.id]).map((sc) => this.syncGrowwOptionChain(sc.id, GROWW_OC_SLUGS[sc.id])) : [],
      // Groww Live NSE Equity OHLC (STRICT PRIMARY)
      ...settings.scripts.filter((s) => s.enabled && s.segment === "STOCK").map(async (sc) => {
        try {
          const rG = await fetch(
            `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_prices_ohlc/${encodeURIComponent(
              sc.id
            )}`,
            { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
          );
          if (!rG.ok) return;
          const g = await rG.json();
          const st = this.states.get(sc.id);
          if (st && g.ltp && g.ltp > 0) {
            this.isGrowwOnline = true;
            this.growwLastSyncByScript.set(sc.id, nowMs);
            st.price = g.ltp;
            st.anchorPrice = g.ltp;
            if (g.close && g.close > 0) st.prevClose = g.close;
            if (g.high && g.high > 0) st.dayHigh = g.high;
            if (g.low && g.low > 0) st.dayLow = g.low;
            st.lastExchangeSyncMs = nowMs;
            this.applyLivePriceToBar(st, g.ltp, nowMs);
          }
        } catch {
        }
      })
    ]);
    const isGrowwFresh = (id) => nowMs - (this.growwLastSyncByScript.get(id) ?? 0) <= 5e3;
    const staleSymbols = ["SENSEX", "NIFTY50", "BANKNIFTY", ...settings.scripts.filter((s) => s.enabled && s.segment === "STOCK").map((s) => s.id)].filter(
      (id) => !isGrowwFresh(id)
    );
    if (staleSymbols.length === 0) return;
    await Promise.all([
      (async () => {
        try {
          const rTv = await fetch("https://scanner.tradingview.com/india/scan", {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": BROWSER_UA },
            body: JSON.stringify({
              symbols: {
                tickers: [
                  "BSE:SENSEX",
                  "NSE:NIFTY",
                  "NSE:BANKNIFTY",
                  "NSE:RELIANCE",
                  "NSE:HDFCBANK",
                  "NSE:ICICIBANK",
                  "NSE:INFY",
                  "NSE:SBIN",
                  "NSE:KOTAKBANK",
                  "NSE:LT",
                  "NSE:TRENT",
                  "NSE:HCLTECH"
                ]
              },
              columns: ["close", "change", "change_abs", "high", "low"]
            }),
            signal: AbortSignal.timeout(6500)
          });
          if (!rTv.ok) return;
          const j = await rTv.json();
          for (const item of j.data || []) {
            const sym = item.s.replace("BSE:", "").replace("NSE:", "").replace("NIFTY", "NIFTY50").replace("BANKNIFTY50", "BANKNIFTY");
            if (isGrowwFresh(sym)) continue;
            const st = this.states.get(sym);
            const close = item.d?.[0];
            const chgAbs = item.d?.[2];
            const high = item.d?.[3];
            const low = item.d?.[4];
            if (st && close && close > 0) {
              if (sym === "SENSEX") this.hasSensexOfficialSync = true;
              st.price = close;
              st.anchorPrice = close;
              if (Number.isFinite(chgAbs)) st.prevClose = this.roundPrice(close - chgAbs, st.script.decimals);
              if (high && high > 0) st.dayHigh = high;
              if (low && low > 0) st.dayLow = low;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, close, nowMs);
            }
          }
        } catch {
        }
      })(),
      !isGrowwFresh("SENSEX") ? (async () => {
        try {
          const rBse = await fetch(
            "https://api.bseindia.com/BseIndiaAPI/api/GetLinknew/w?code=16",
            {
              headers: { "User-Agent": BROWSER_UA, Referer: "https://www.bseindia.com/" },
              signal: AbortSignal.timeout(6500)
            }
          );
          if (rBse.ok) {
            const bse = await rBse.json();
            const parseN = (s) => Number((s || "").replace(/,/g, "")) || 0;
            const curr = parseN(bse.CurrValue);
            const prev = parseN(bse.Prev_Close);
            const st = this.states.get("SENSEX");
            if (curr > 0 && st && !isGrowwFresh("SENSEX")) {
              this.hasSensexOfficialSync = true;
              st.price = curr;
              st.anchorPrice = curr;
              if (prev > 0) st.prevClose = prev;
              const h = parseN(bse.High);
              const l = parseN(bse.Low);
              if (h > 0) st.dayHigh = h;
              if (l > 0) st.dayLow = l;
              st.lastExchangeSyncMs = nowMs;
              this.applyLivePriceToBar(st, curr, nowMs);
            }
          }
        } catch {
          try {
            const rMc = await fetch(
              "https://priceapi.moneycontrol.com/pricefeed/notapplicable/inidicesindia/in%3BSEN",
              { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
            );
            if (rMc.ok) {
              const mc = await rMc.json();
              const curr = Number((mc?.data?.pricecurrent || "").replace(/,/g, "")) || 0;
              const prev = Number((mc?.data?.priceprevclose || "").replace(/,/g, "")) || 0;
              const st = this.states.get("SENSEX");
              if (curr > 0 && st && !isGrowwFresh("SENSEX")) {
                st.price = curr;
                st.anchorPrice = curr;
                if (prev > 0) st.prevClose = prev;
              }
            }
          } catch {
          }
        }
      })() : Promise.resolve()
    ]);
  }
  async syncGrowwOptionChain(scriptId, slug) {
    try {
      const r = await fetch(
        `https://groww.in/v1/api/option_chain_service/v1/option_chain/derivatives/${slug}`,
        { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(4500) }
      );
      if (!r.ok) return;
      const j = await r.json();
      const oc = j?.optionChain;
      if (!oc) return;
      if (oc.expiryDetailsDto?.currentExpiry) {
        const exp = isoToDdMmmYyyy(oc.expiryDetailsDto.currentExpiry);
        if (exp) this.officialExpiryMap.set(scriptId, exp);
      }
      const liveLot = oc.expiryDetailsDto?.expiryLotSize;
      const stForLot = this.states.get(scriptId);
      if (stForLot && liveLot && liveLot > 0) {
        stForLot.script.lotSize = liveLot;
      }
      let byStrike = this.liveOptionStatsMap.get(scriptId);
      if (!byStrike) {
        byStrike = /* @__PURE__ */ new Map();
        this.liveOptionStatsMap.set(scriptId, byStrike);
      }
      for (const row of oc.optionChains || []) {
        const rawStrike = row.strikePrice ?? row.callOption?.strikePrice ?? row.putOption?.strikePrice;
        if (!rawStrike) continue;
        const strike = Math.round(rawStrike / 100);
        if (row.callOption?.ltp && row.callOption.ltp > 0) {
          this.liveOptionLtpMap.set(`${scriptId}_${strike}_CE`, row.callOption.ltp);
        }
        if (row.putOption?.ltp && row.putOption.ltp > 0) {
          this.liveOptionLtpMap.set(`${scriptId}_${strike}_PE`, row.putOption.ltp);
        }
        const cur = byStrike.get(strike) ?? { ceVol: 0, ceOi: 0, peVol: 0, peOi: 0 };
        if (row.callOption) {
          cur.ceVol = Number(row.callOption.volume) || 0;
          cur.ceOi = Number(row.callOption.openInterest) || 0;
        }
        if (row.putOption) {
          cur.peVol = Number(row.putOption.volume) || 0;
          cur.peOi = Number(row.putOption.openInterest) || 0;
        }
        byStrike.set(strike, cur);
      }
    } catch {
    }
  }
  applyLivePriceToBar(st, price, nowMs) {
    if (st.bars.length === 0) return;
    const lastBar = st.bars[st.bars.length - 1];
    const bucketSec = Math.floor(nowMs / 1e3 / 300) * 300;
    if (this.isMarketOpen(st.script, nowMs) && bucketSec > lastBar.time) {
      st.bars.push({
        time: bucketSec,
        open: lastBar.close,
        high: Math.max(lastBar.close, price),
        low: Math.min(lastBar.close, price),
        close: price,
        volume: st.script.id === "SENSEX" && st.script.use20SmaFallback ? 0 : 250
      });
      if (st.bars.length > 420) st.bars.shift();
    } else {
      lastBar.close = price;
      if (price > lastBar.high) lastBar.high = price;
      if (price < lastBar.low) lastBar.low = price;
    }
  }
  initFallbackState(script) {
    const basePrices = {
      SENSEX: 83654.4,
      NIFTY50: 25728.55,
      BANKNIFTY: 63909.6,
      GOLDM: 124551,
      SILVERM: 152003,
      XAUUSD: 3649.3,
      XAGUSD: 42.77,
      RELIANCE: 1246,
      HDFCBANK: 876.45,
      ICICIBANK: 1636.3,
      INFY: 1098.9,
      SBIN: 1112,
      KOTAKBANK: 520.85,
      LT: 4324.8,
      TRENT: 3195.9,
      HCLTECH: 1446.1
    };
    const base = basePrices[script.id] ?? 1500;
    const nowSec = Math.floor(Date.now() / 1e3);
    const startSec = nowSec - 120 * 300;
    const bars = [];
    let p = base * 0.994;
    for (let i = 0; i < 120; i++) {
      const t = startSec + i * 300;
      const move = (Math.sin(i / 7) * 1e-3 + (Math.random() - 0.48) * 12e-4) * p;
      const o = p;
      const c = this.roundPrice(p + move, script.decimals);
      const h = this.roundPrice(Math.max(o, c) * (1 + Math.random() * 6e-4), script.decimals);
      const l = this.roundPrice(Math.min(o, c) * (1 - Math.random() * 6e-4), script.decimals);
      bars.push({
        time: t,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: script.id === "SENSEX" ? 0 : Math.round(5e3 + Math.random() * 15e3)
      });
      p = c;
    }
    this.states.set(script.id, {
      script,
      bars,
      price: base,
      anchorPrice: base,
      prevClose: this.roundPrice(base * 0.996, script.decimals),
      dayHigh: Math.max(...bars.slice(-40).map((b) => b.high)),
      dayLow: Math.min(...bars.slice(-40).map((b) => b.low)),
      lastExchangeSyncMs: Date.now(),
      trendBias: 1,
      simBarStartMs: Date.now()
    });
  }
  tickAll(nowMs) {
    const settings = this.getSettings();
    const isSim = settings.execution.feedMode === "ACTIVE_SIMULATOR";
    const newBarScripts = [];
    if (!isSim) {
      for (const state of this.states.values()) {
        if (!this.isMarketOpen(state.script, nowMs)) continue;
        const prevBarsLen = state.bars.length;
        this.applyLivePriceToBar(state, state.price, nowMs);
        if (state.bars.length > prevBarsLen) {
          newBarScripts.push(state.script.id);
        }
      }
      return { newBarScripts };
    }
    for (const state of this.states.values()) {
      const { script, bars } = state;
      if (bars.length === 0) continue;
      const lastBar = bars[bars.length - 1];
      if (Math.random() < 0.015) {
        state.trendBias = Math.random() > 0.45 ? 1 : -1;
      }
      const volFactor = script.segment === "MCX" ? 45e-5 : script.segment === "INDEX" ? 32e-5 : 5e-4;
      const drift = state.trendBias * volFactor * 0.28 * state.price;
      const noise = (Math.random() - 0.5) * volFactor * state.price;
      const nextPrice = this.roundPrice(Math.max(10, state.price + drift + noise), script.decimals);
      state.price = nextPrice;
      if (nowMs - state.simBarStartMs >= 1e4) {
        const nextBarTime = lastBar.time + 300;
        const isSurge = Math.random() < 0.22;
        const baseVol = Math.max(
          1200,
          bars.slice(-20).reduce((s, b) => s + b.volume, 0) / 20 || 8e3
        );
        const barVol = script.id === "SENSEX" && script.use20SmaFallback ? 0 : Math.round(baseVol * (isSurge ? 2.25 + Math.random() * 0.8 : 0.7 + Math.random() * 0.7));
        bars.push({
          time: nextBarTime,
          open: lastBar.close,
          high: Math.max(lastBar.close, nextPrice),
          low: Math.min(lastBar.close, nextPrice),
          close: nextPrice,
          volume: barVol
        });
        if (bars.length > 420) bars.shift();
        state.simBarStartMs = nowMs;
        newBarScripts.push(script.id);
      } else {
        lastBar.close = nextPrice;
        if (nextPrice > lastBar.high) lastBar.high = nextPrice;
        if (nextPrice < lastBar.low) lastBar.low = nextPrice;
      }
      if (state.price > state.dayHigh) state.dayHigh = state.price;
      if (state.price < state.dayLow) state.dayLow = state.price;
    }
    return { newBarScripts };
  }
  getAtmStrike(spot, script, side, strikeSelection = "ATM") {
    const step = script.id === "GOLDM" ? 500 : script.id === "SILVERM" ? 1e3 : script.strikeStep || 50;
    const atm = Math.round(spot / step) * step;
    if (strikeSelection === "ITM_1" && side) {
      return side === "CE" ? atm - step : atm + step;
    }
    return atm;
  }
  computeOptionPrice(spot, strike, side, script, nowMs = Date.now(), ivBoost = 0) {
    const st = this.states.get(script.id);
    if (this.getSettings().execution.feedMode === "LIVE_HYBRID" && ivBoost === 0 && st) {
      const officialLtp = this.liveOptionLtpMap.get(`${script.id}_${strike}_${side}`);
      if (officialLtp && officialLtp > 0) {
        const spotDelta = spot - st.anchorPrice;
        const deltaAdj = side === "CE" ? spotDelta * 0.52 : -spotDelta * 0.52;
        return this.roundPrice(
          Math.max(1, officialLtp + deltaAdj),
          script.segment === "MCX" ? 1 : 2
        );
      }
    }
    const { daysToExpiry } = computeExpiryForScript(
      script,
      nowMs,
      this.getSettings().stocks.expiryRollDaysBefore,
      { overrideExpDate: this.officialExpiryMap.get(script.id) }
    );
    const tDays = Math.max(0.35, daysToExpiry + 0.45);
    const intrinsic = side === "CE" ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    let annualIv = 0.145 + ivBoost;
    if (script.id === "BANKNIFTY") annualIv = 0.165 + ivBoost;
    else if (script.id === "SENSEX") annualIv = 0.15 + ivBoost;
    else if (script.id === "GOLDM") annualIv = 0.19 + ivBoost;
    else if (script.id === "SILVERM") annualIv = 0.27 + ivBoost;
    else if (script.segment === "STOCK") annualIv = 0.28 + ivBoost;
    const sqrtT = Math.sqrt(tDays / 365);
    const atmTimeVal = spot * annualIv * sqrtT * 0.4;
    const moneynessDist = Math.abs(spot - strike) / Math.max(1, spot * annualIv * sqrtT);
    const decayFactor = Math.exp(-0.5 * moneynessDist * moneynessDist * 0.9);
    const timeValue = Math.max(2, atmTimeVal * decayFactor);
    const raw = intrinsic + timeValue;
    return this.roundPrice(raw, script.segment === "MCX" ? 1 : 2);
  }
  synthesizeOptionBars(bars, strike, side, script) {
    const n = bars.length;
    const raw = bars.map((b, idx) => {
      const rangePct = b.open > 0 ? (b.high - b.low) / b.open : 0;
      const ivBoost = Math.min(0.06, rangePct * 3.5);
      const o = this.computeOptionPrice(b.open, strike, side, script, b.time * 1e3, Math.max(1e-4, ivBoost * 0.5));
      const c = this.computeOptionPrice(b.close, strike, side, script, b.time * 1e3, Math.max(1e-4, ivBoost));
      const pHigh = this.computeOptionPrice(
        side === "CE" ? b.high : b.low,
        strike,
        side,
        script,
        b.time * 1e3,
        Math.max(1e-4, ivBoost * 1.1)
      );
      const pLow = this.computeOptionPrice(
        side === "CE" ? b.low : b.high,
        strike,
        side,
        script,
        b.time * 1e3,
        Math.max(1e-4, ivBoost * 0.3)
      );
      const high = Math.max(o, c, pHigh);
      const low = Math.min(o, c, pLow);
      const baseOptVol = Math.max(500, Math.round((b.volume || 2e3) * (0.4 + idx / Math.max(1, n) * 0.6)));
      return {
        time: b.time,
        open: o,
        high,
        low,
        close: c,
        volume: baseOptVol
      };
    });
    const officialLtp = this.getSettings().execution.feedMode === "LIVE_HYBRID" ? this.liveOptionLtpMap.get(`${script.id}_${strike}_${side}`) : void 0;
    const dec = script.segment === "MCX" ? 1 : 2;
    if (officialLtp && officialLtp > 0 && raw.length > 0 && raw[raw.length - 1].close > 0) {
      const ratio = Math.min(4, Math.max(0.25, officialLtp / raw[raw.length - 1].close));
      return raw.map((bar) => ({
        ...bar,
        open: this.roundPrice(Math.max(0.5, bar.open * ratio), dec),
        high: this.roundPrice(Math.max(0.5, bar.high * ratio), dec),
        low: this.roundPrice(Math.max(0.5, bar.low * ratio), dec),
        close: this.roundPrice(Math.max(0.5, bar.close * ratio), dec)
      }));
    }
    return raw;
  }
  async searchUniversal(query) {
    const q = query.trim();
    if (!q) {
      return Array.from(this.states.values()).filter((s) => s.script.enabled).slice(0, 12).map((st) => ({
        id: `LOCAL-${st.script.id}`,
        title: st.script.displayName,
        subtitle: `${st.script.segment} \u2022 ${st.script.currency === "USD" ? "$" : "\u20B9"}${st.price}`,
        exchange: st.script.segment === "MCX" ? "MCX" : st.script.segment === "COMEX" ? "GLOBAL" : st.script.id === "SENSEX" ? "BSE" : "NSE",
        entityType: st.script.segment === "MCX" ? "MCX_FUT" : st.script.segment === "INDEX" || st.script.segment === "COMEX" ? "INDEX" : "STOCK",
        symbol: st.script.id,
        yahooSymbol: st.script.yahooSymbol,
        ltp: st.price,
        changePct: st.prevClose > 0 ? Math.round((st.price - st.prevClose) / st.prevClose * 1e4) / 100 : 0,
        builtInScriptId: st.script.id,
        source: "LOCAL"
      }));
    }
    const qUpper = q.toUpperCase();
    const tokens = qUpper.split(/\s+/).filter(Boolean);
    const matchesAll = (haystack) => tokens.every((tk) => haystack.includes(tk));
    const results = [];
    const seen = /* @__PURE__ */ new Set();
    const pushItem = (it) => {
      if (seen.has(it.id)) return;
      seen.add(it.id);
      results.push(it);
    };
    for (const st of this.states.values()) {
      const hay = `${st.script.id} ${st.script.displayName} ${st.script.segment}`.toUpperCase();
      if (matchesAll(hay)) {
        pushItem({
          id: `LOCAL-${st.script.id}`,
          title: st.script.displayName,
          subtitle: `${st.script.segment} \u2022 ${st.script.currency === "USD" ? "$" : "\u20B9"}${st.price}`,
          exchange: st.script.segment === "MCX" ? "MCX" : st.script.segment === "COMEX" ? "GLOBAL" : st.script.id === "SENSEX" ? "BSE" : "NSE",
          entityType: st.script.segment === "MCX" ? "MCX_FUT" : st.script.segment === "INDEX" || st.script.segment === "COMEX" ? "INDEX" : "STOCK",
          symbol: st.script.id,
          yahooSymbol: st.script.yahooSymbol,
          ltp: st.price,
          changePct: st.prevClose > 0 ? Math.round((st.price - st.prevClose) / st.prevClose * 1e4) / 100 : 0,
          builtInScriptId: st.script.id,
          source: "LOCAL"
        });
      }
    }
    const mcxFutMatches = [];
    const mcxOptMatches = [];
    for (const r of this.mcxCatalogRows) {
      if (r.LTP <= 0) continue;
      if (r.InstrumentName === "FUTCOM") {
        const hay = `${r.Symbol} ${r.ExpiryDate} FUT FUTURE MCX`.toUpperCase();
        if (matchesAll(hay) && mcxFutMatches.length < 10) {
          mcxFutMatches.push({
            id: `MCX-FUT-${r.Symbol}-${r.ExpiryDate}`,
            title: `${r.Symbol} ${r.ExpiryDate} FUT`,
            subtitle: `MCX Future \u2022 LTP \u20B9${r.LTP.toLocaleString("en-IN")}`,
            exchange: "MCX",
            entityType: "MCX_FUT",
            symbol: r.Symbol,
            yahooSymbol: MCX_YAHOO_PROXY[r.Symbol] ?? "GC=F",
            expDate: r.ExpiryDate,
            ltp: r.LTP,
            changePct: r.PreviousClose > 0 ? Math.round((r.LTP - r.PreviousClose) / r.PreviousClose * 1e4) / 100 : 0,
            source: "MCX"
          });
        }
      } else if (r.InstrumentName === "OPTFUT" && (r.OptionType === "CE" || r.OptionType === "PE")) {
        const hay = `${r.Symbol} ${r.StrikePrice} ${r.OptionType} ${r.OptionType === "CE" ? "CALL" : "PUT"} ${r.ExpiryDate} MCX`.toUpperCase();
        if (matchesAll(hay) && mcxOptMatches.length < 10) {
          mcxOptMatches.push({
            id: `MCX-OPT-${r.Symbol}-${r.ExpiryDate}-${r.StrikePrice}-${r.OptionType}`,
            title: `${r.Symbol} ${r.StrikePrice} ${r.OptionType}`,
            subtitle: `MCX Option \u2022 ${r.ExpiryDate} \u2022 \u20B9${r.LTP.toLocaleString("en-IN")}`,
            exchange: "MCX",
            entityType: "MCX_OPT",
            symbol: r.Symbol,
            yahooSymbol: MCX_YAHOO_PROXY[r.Symbol] ?? "GC=F",
            expDate: r.ExpiryDate,
            strikePrice: r.StrikePrice,
            optionSide: r.OptionType,
            ltp: r.LTP,
            changePct: r.PreviousClose > 0 ? Math.round((r.LTP - r.PreviousClose) / r.PreviousClose * 1e4) / 100 : 0,
            source: "MCX"
          });
        }
      }
    }
    for (const m of mcxFutMatches) pushItem(m);
    for (const m of mcxOptMatches) pushItem(m);
    try {
      const rG = await fetch(
        `https://groww.in/v1/api/search/v3/query/global/st_p_query?page=0&query=${encodeURIComponent(q)}&size=20`,
        { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3500) }
      );
      if (rG.ok) {
        const j = await rG.json();
        for (const item of j?.data?.content || []) {
          const title = (item.title || "").trim();
          const eType = (item.entity_type || "").toUpperCase();
          if (!title || eType === "OPTION_CHAIN" || eType === "MUTUAL_FUND" || eType === "ETF") {
            if (eType !== "STOCKS" && eType !== "OPTION" && eType !== "FUTURE" && eType !== "INDEX") {
              continue;
            }
          }
          if (eType === "STOCKS" && item.nse_scrip_code) {
            const nseSym = item.nse_scrip_code.toUpperCase();
            pushItem({
              id: `GROWW-STK-${nseSym}`,
              title: `${nseSym} \u2014 ${title}`,
              subtitle: `NSE Listed Equity \u2022 ${nseSym}`,
              exchange: "NSE",
              entityType: "STOCK",
              symbol: nseSym,
              yahooSymbol: `${nseSym}.NS`,
              builtInScriptId: this.states.has(nseSym) ? nseSym : void 0,
              source: "GROWW"
            });
          } else if (eType === "INDEX") {
            const rawSym = (item.nse_scrip_code || item.title || "").toUpperCase();
            pushItem({
              id: `GROWW-IDX-${item.id || rawSym}`,
              title,
              subtitle: `${item.exchange || "NSE/BSE"} Index`,
              exchange: item.exchange === "BSE" ? "BSE" : "NSE",
              entityType: "INDEX",
              symbol: rawSym,
              yahooSymbol: rawSym.includes("SENSEX") ? "^BSESN" : rawSym.includes("BANK") ? "^NSEBANK" : "^NSEI",
              builtInScriptId: rawSym.includes("SENSEX") ? "SENSEX" : rawSym.includes("BANKNIFTY") ? "BANKNIFTY" : rawSym.includes("NIFTY 50") ? "NIFTY50" : void 0,
              source: "GROWW"
            });
          } else if (eType === "OPTION" || eType === "FUTURE") {
            const ex = item.exchange === "MCX" ? "MCX" : item.exchange === "BSE" ? "BSE" : "NSE";
            const expFmt = item.expiry ? isoToDdMmmYyyy(item.expiry) : void 0;
            const sideMatch = /\b(Call|Put|CE|PE)\b/i.exec(title);
            const optSide = sideMatch ? /Put|PE/i.test(sideMatch[1]) ? "PE" : "CE" : void 0;
            const strikeMatch = /(\d+(?:\.\d+)?)\s*(?:Call|Put|CE|PE)/i.exec(title);
            const strikeVal = strikeMatch ? Number(strikeMatch[1]) : void 0;
            const symMatch = /^([A-Z0-9&_-]+)/i.exec(title);
            const baseSym = (item.id?.startsWith("MCX_") ? item.id.replace(/^MCX_/, "").split(/\d/)[0] : symMatch?.[1] || "").toUpperCase();
            const isMcx = ex === "MCX";
            pushItem({
              id: `GROWW-${eType}-${item.id || title}`,
              title,
              subtitle: `${ex} ${eType === "OPTION" ? "Option" : "Future"}${expFmt ? ` \u2022 ${expFmt}` : ""}`,
              exchange: ex,
              entityType: isMcx ? eType === "OPTION" ? "MCX_OPT" : "MCX_FUT" : eType === "OPTION" ? "OPTION" : "FUTURE",
              symbol: baseSym || title,
              yahooSymbol: isMcx ? MCX_YAHOO_PROXY[baseSym] ?? "GC=F" : baseSym.includes("SENSEX") ? "^BSESN" : baseSym.includes("BANKNIFTY") ? "^NSEBANK" : baseSym === "NIFTY" ? "^NSEI" : `${baseSym}.NS`,
              expDate: expFmt,
              strikePrice: strikeVal,
              optionSide: optSide,
              source: "GROWW"
            });
          }
        }
      }
    } catch {
    }
    return results.slice(0, 32);
  }
  async fetchUniversalChartInput(params) {
    const sym = params.symbol.toUpperCase();
    const isMcx = params.exchange === "MCX" || params.entityType.startsWith("MCX");
    const isOpt = params.entityType === "OPTION" || params.entityType === "MCX_OPT";
    const yahooSym = params.yahooSymbol || (isMcx ? MCX_YAHOO_PROXY[sym] ?? "GC=F" : sym === "SENSEX" ? "^BSESN" : sym === "BANKNIFTY" ? "^NSEBANK" : sym === "NIFTY" || sym === "NIFTY50" ? "^NSEI" : `${sym}.NS`);
    const yData = await this.fetchYahooChart(yahooSym, "5d", "5m");
    if (!yData || yData.bars.length === 0) return null;
    let bars = yData.bars;
    let price = yData.meta.regularMarketPrice ?? bars[bars.length - 1].close;
    let prevClose = yData.meta.previousClose ?? yData.meta.chartPreviousClose ?? price;
    if (!isMcx && !isOpt && params.exchange === "NSE" && params.entityType === "STOCK") {
      try {
        const rG = await fetch(
          `https://groww.in/v1/api/stocks_data/v1/accord_points/exchange/NSE/segment/CASH/latest_prices_ohlc/${encodeURIComponent(sym)}`,
          { headers: { "User-Agent": BROWSER_UA }, signal: AbortSignal.timeout(3e3) }
        );
        if (rG.ok) {
          const g = await rG.json();
          if (g.ltp && g.ltp > 0) price = g.ltp;
          if (g.close && g.close > 0) prevClose = g.close;
        }
      } catch {
      }
    }
    let targetLtp = params.ltp && params.ltp > 0 ? params.ltp : 0;
    if (isMcx && !targetLtp) {
      const mRow = this.mcxCatalogRows.find(
        (r) => r.Symbol === sym && (!params.expDate || r.ExpiryDate === params.expDate) && (isOpt ? r.InstrumentName === "OPTFUT" && r.StrikePrice === params.strikePrice && r.OptionType === params.optionSide : r.InstrumentName === "FUTCOM") && r.LTP > 0
      );
      if (mRow) {
        targetLtp = mRow.LTP;
        if (mRow.PreviousClose > 0) prevClose = mRow.PreviousClose;
      }
    }
    const lookupSym = sym === "NIFTY" ? "NIFTY50" : sym;
    if (isOpt && !targetLtp && params.strikePrice && params.optionSide) {
      const cached = this.liveOptionLtpMap.get(`${lookupSym}_${params.strikePrice}_${params.optionSide}`) ?? this.liveOptionLtpMap.get(`${sym}_${params.strikePrice}_${params.optionSide}`);
      if (cached && cached > 0) targetLtp = cached;
    }
    if (isMcx && !isOpt && targetLtp > 0 && bars[bars.length - 1].close > 0) {
      const ratio = targetLtp / bars[bars.length - 1].close;
      bars = bars.map((b) => ({
        ...b,
        open: this.roundPrice(b.open * ratio, 1),
        high: this.roundPrice(b.high * ratio, 1),
        low: this.roundPrice(b.low * ratio, 1),
        close: this.roundPrice(b.close * ratio, 1)
      }));
      price = targetLtp;
      if (prevClose === (yData.meta.previousClose ?? yData.meta.chartPreviousClose)) {
        prevClose = this.roundPrice(prevClose * ratio, 1);
      }
    }
    const script = {
      id: lookupSym,
      displayName: sym,
      yahooSymbol: yahooSym,
      segment: isMcx ? "MCX" : params.entityType === "INDEX" || lookupSym === "NIFTY50" || lookupSym === "BANKNIFTY" || lookupSym === "SENSEX" ? "INDEX" : "STOCK",
      lotSize: 1,
      strikeStep: 50,
      expiryType: lookupSym === "NIFTY50" || lookupSym === "SENSEX" ? "WEEKLY" : "MONTHLY",
      expiryWeekday: 2,
      enabled: true,
      decimals: isMcx && !isOpt ? 0 : 2
    };
    if (isOpt && params.strikePrice && params.optionSide) {
      const optSeed = targetLtp > 0 ? targetLtp : void 0;
      if (optSeed) {
        this.liveOptionLtpMap.set(`${lookupSym}_${params.strikePrice}_${params.optionSide}`, optSeed);
      }
      bars = this.synthesizeOptionBars(bars, params.strikePrice, params.optionSide, script);
      price = bars[bars.length - 1].close;
      const lastDay = getIstParts(bars[bars.length - 1].time * 1e3).dateKey;
      const prevDayBars = bars.filter((b) => getIstParts(b.time * 1e3).dateKey < lastDay);
      if (prevDayBars.length > 0) prevClose = prevDayBars[prevDayBars.length - 1].close;
    }
    const lastDayKey = getIstParts(bars[bars.length - 1].time * 1e3).dateKey;
    const todayBars = bars.filter((b) => getIstParts(b.time * 1e3).dateKey === lastDayKey);
    const dayHigh = todayBars.length > 0 ? Math.max(...todayBars.map((b) => b.high)) : price;
    const dayLow = todayBars.length > 0 ? Math.min(...todayBars.map((b) => b.low)) : price;
    const change = Math.round((price - prevClose) * 100) / 100;
    const changePct = prevClose > 0 ? Math.round(change / prevClose * 1e4) / 100 : 0;
    return {
      bars,
      price,
      prevClose,
      change,
      changePct,
      dayHigh,
      dayLow,
      isMarketOpen: this.isMarketOpen(script),
      currency: "INR",
      script
    };
  }
  getOptionDepth5Summary(scriptId, nowMs = Date.now()) {
    const st = this.states.get(scriptId);
    if (!st || st.script.isReferenceOnly || st.script.segment === "COMEX") return null;
    const byStrike = this.liveOptionStatsMap.get(scriptId);
    const atmStrike = this.getAtmStrike(st.price, st.script);
    const step = st.script.id === "GOLDM" ? 500 : st.script.id === "SILVERM" ? 1e3 : st.script.strikeStep || 50;
    const allStrikes = byStrike ? Array.from(byStrike.keys()).sort((a, b) => a - b) : [];
    const belowRaw = allStrikes.filter((k) => k < atmStrike);
    const aboveRaw = allStrikes.filter((k) => k > atmStrike);
    const below5 = belowRaw.length > 0 ? belowRaw.slice(-5) : [5, 4, 3, 2, 1].map((i) => atmStrike - i * step);
    const above5 = aboveRaw.length > 0 ? aboveRaw.slice(0, 5) : [1, 2, 3, 4, 5].map((i) => atmStrike + i * step);
    const makeBucket = (strikes, side) => {
      let volume = 0;
      let oi = 0;
      if (byStrike) {
        for (const k of strikes) {
          const rec = byStrike.get(k);
          if (!rec) continue;
          volume += side === "CE" ? rec.ceVol : rec.peVol;
          oi += side === "CE" ? rec.ceOi : rec.peOi;
        }
      }
      return {
        volume,
        oi,
        strikeMin: strikes[0] ?? 0,
        strikeMax: strikes[strikes.length - 1] ?? 0,
        count: strikes.length
      };
    };
    return {
      scriptId,
      displayName: st.script.displayName,
      atmStrike,
      expDate: this.officialExpiryMap.get(scriptId),
      callItm5: makeBucket(below5, "CE"),
      callOtm5: makeBucket(above5, "CE"),
      putItm5: makeBucket(above5, "PE"),
      putOtm5: makeBucket(below5, "PE"),
      updatedAtMs: nowMs
    };
  }
  getAllOptionDepth5(nowMs = Date.now()) {
    const out = {};
    for (const st of this.states.values()) {
      if (!st.script.enabled || st.script.isReferenceOnly || st.script.segment === "COMEX") continue;
      const summary = this.getOptionDepth5Summary(st.script.id, nowMs);
      if (summary) out[st.script.id] = summary;
    }
    return out;
  }
  roundPrice(val, decimals) {
    const factor = Math.pow(10, decimals);
    return Math.round(val * factor) / factor;
  }
};

// server/pushService.ts
import crypto2 from "node:crypto";
import fs3 from "node:fs";
import path3 from "node:path";
import * as webpush from "web-push";
var DEFAULT_PUBLIC_VAPID_KEY = "BA8JuuW1HTJ38kNtC3ke1ne8wkbFEVnusYwyKMxYxehq2LcdWARrtm-QRjShIQ1qgelERt3z0VefF3QnIvJLf4o";
var DATA_DIR3 = process.env.DATA_DIR || (process.env.VERCEL ? path3.join("/tmp", "callput-data") : path3.resolve(process.cwd(), "data"));
var SUBS_PATH = path3.join(DATA_DIR3, "push_subscriptions.json");
var FIRESTORE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "rahulcallput";
var FIRESTORE_DATABASE_ID = process.env.FIREBASE_DATABASE_ID || "call-put";
var subscriptions = {};
var loaded = false;
var vapidConfigured = false;
var cachedAccessToken = null;
var pendingPushPromises = /* @__PURE__ */ new Set();
function ensureDataDir3() {
  try {
    if (!fs3.existsSync(DATA_DIR3)) {
      fs3.mkdirSync(DATA_DIR3, { recursive: true });
    }
  } catch {
  }
}
function loadSubscriptionsLocal() {
  if (loaded) return;
  loaded = true;
  ensureDataDir3();
  if (!fs3.existsSync(SUBS_PATH)) return;
  try {
    const parsed = JSON.parse(fs3.readFileSync(SUBS_PATH, "utf-8"));
    if (parsed && typeof parsed === "object") {
      subscriptions = parsed;
    }
  } catch {
    subscriptions = {};
  }
}
function saveSubscriptionsLocal() {
  try {
    ensureDataDir3();
    const tmp = `${SUBS_PATH}.tmp`;
    fs3.writeFileSync(tmp, JSON.stringify(subscriptions, null, 2), "utf-8");
    fs3.renameSync(tmp, SUBS_PATH);
  } catch {
  }
}
function getPublicVapidKey() {
  return (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || DEFAULT_PUBLIC_VAPID_KEY).trim();
}
function getPrivateVapidKey() {
  return (process.env.VAPID_PRIVATE_KEY || "").trim();
}
function getVapidSubject() {
  const s = (process.env.VAPID_SUBJECT || "mailto:rahuljcombank@gmail.com").trim();
  return s.startsWith("mailto:") || s.startsWith("https://") ? s : `mailto:${s}`;
}
function isPushConfigured() {
  return Boolean(getPublicVapidKey() && getPrivateVapidKey());
}
function getMissingPushEnv() {
  const missing = [];
  if (!getPrivateVapidKey()) missing.push("VAPID_PRIVATE_KEY");
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    missing.push("FIREBASE_SERVICE_ACCOUNT_JSON");
  }
  return missing;
}
function ensureVapidReady() {
  if (vapidConfigured) return true;
  const pub = getPublicVapidKey();
  const priv = getPrivateVapidKey();
  if (!pub || !priv) return false;
  try {
    webpush.setVapidDetails(getVapidSubject(), pub, priv);
    vapidConfigured = true;
    return true;
  } catch (err) {
    console.warn(
      "[Push] Invalid VAPID configuration:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}
function subscriptionIdFromEndpoint(endpoint) {
  return crypto2.createHash("sha256").update(endpoint).digest("hex").slice(0, 32);
}
async function getGoogleServiceAccountAccessToken() {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) return null;
  if (cachedAccessToken && Date.now() < cachedAccessToken.expMs - 6e4) {
    return cachedAccessToken.token;
  }
  try {
    const sa = JSON.parse(rawJson);
    if (!sa.client_email || !sa.private_key) return null;
    const nowSec = Math.floor(Date.now() / 1e3);
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString(
      "base64url"
    );
    const claim = Buffer.from(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/datastore",
        aud: sa.token_uri || "https://oauth2.googleapis.com/token",
        exp: nowSec + 3600,
        iat: nowSec
      })
    ).toString("base64url");
    const unsigned = `${header}.${claim}`;
    const signer = crypto2.createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const signature = signer.sign(sa.private_key.replace(/\\n/g, "\n")).toString("base64url");
    const res = await fetch(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion: `${unsigned}.${signature}`
      }),
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json.access_token) return null;
    cachedAccessToken = {
      token: json.access_token,
      expMs: Date.now() + (json.expires_in ?? 3600) * 1e3
    };
    return json.access_token;
  } catch {
    return null;
  }
}
function firestoreDocUrl(id) {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIRESTORE_PROJECT_ID
  )}/databases/${encodeURIComponent(
    FIRESTORE_DATABASE_ID
  )}/documents/push_subscriptions/${encodeURIComponent(id)}`;
}
async function fetchSubscriptionsFromFirestore() {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIRESTORE_PROJECT_ID
    )}/databases/${encodeURIComponent(
      FIRESTORE_DATABASE_ID
    )}/documents/push_subscriptions?pageSize=200`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5e3)
    });
    if (!res.ok) return [];
    const json = await res.json();
    const out = [];
    for (const doc of json.documents ?? []) {
      const f = doc.fields;
      if (!f?.endpoint?.stringValue) continue;
      const p256dh = f.keys?.mapValue?.fields?.p256dh?.stringValue;
      const auth = f.keys?.mapValue?.fields?.auth?.stringValue;
      if (!p256dh || !auth) continue;
      out.push({
        id: f.id?.stringValue || subscriptionIdFromEndpoint(f.endpoint.stringValue),
        endpoint: f.endpoint.stringValue,
        expirationTime: null,
        keys: { p256dh, auth },
        userEmail: f.userEmail?.stringValue,
        loginId: f.loginId?.stringValue,
        userAgent: f.userAgent?.stringValue,
        createdAt: Number(f.createdAt?.integerValue ?? Date.now()),
        updatedAt: Number(f.updatedAt?.integerValue ?? Date.now())
      });
    }
    return out;
  } catch {
    return [];
  }
}
async function writeSubscriptionToFirestore(rec) {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return false;
  try {
    const fields = {
      id: { stringValue: rec.id },
      endpoint: { stringValue: rec.endpoint },
      keys: {
        mapValue: {
          fields: {
            p256dh: { stringValue: rec.keys.p256dh },
            auth: { stringValue: rec.keys.auth }
          }
        }
      },
      createdAt: { integerValue: String(Math.round(rec.createdAt)) },
      updatedAt: { integerValue: String(Math.round(rec.updatedAt)) }
    };
    if (rec.userEmail) fields.userEmail = { stringValue: rec.userEmail };
    if (rec.loginId) fields.loginId = { stringValue: rec.loginId };
    if (rec.userAgent) fields.userAgent = { stringValue: rec.userAgent.slice(0, 240) };
    const res = await fetch(firestoreDocUrl(rec.id), {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ fields }),
      signal: AbortSignal.timeout(5e3)
    });
    return res.ok;
  } catch {
    return false;
  }
}
async function deleteSubscriptionFromFirestore(id) {
  const token = await getGoogleServiceAccountAccessToken();
  if (!token) return;
  try {
    await fetch(firestoreDocUrl(id), {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4500)
    });
  } catch {
  }
}
function savePushSubscription(input) {
  loadSubscriptionsLocal();
  const id = subscriptionIdFromEndpoint(input.endpoint);
  const now = Date.now();
  const existing = subscriptions[id];
  const record = {
    id,
    endpoint: input.endpoint,
    expirationTime: input.expirationTime ?? null,
    keys: {
      p256dh: input.keys.p256dh,
      auth: input.keys.auth
    },
    userEmail: input.userEmail || existing?.userEmail,
    loginId: input.loginId || existing?.loginId,
    userAgent: input.userAgent || existing?.userAgent,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  subscriptions[id] = record;
  saveSubscriptionsLocal();
  return record;
}
async function savePushSubscriptionAsync(input) {
  const record = savePushSubscription(input);
  const firestoreSaved = process.env.FIREBASE_SERVICE_ACCOUNT_JSON ? await writeSubscriptionToFirestore(record) : false;
  return { record, firestoreSaved };
}
function removePushSubscription(endpoint) {
  loadSubscriptionsLocal();
  const id = subscriptionIdFromEndpoint(endpoint);
  if (!subscriptions[id]) return false;
  delete subscriptions[id];
  saveSubscriptionsLocal();
  return true;
}
async function removePushSubscriptionAsync(endpoint) {
  const localRemoved = removePushSubscription(endpoint);
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    await deleteSubscriptionFromFirestore(subscriptionIdFromEndpoint(endpoint));
  }
  return localRemoved;
}
async function replacePushSubscriptionEndpointAsync(oldEndpoint, newSub) {
  loadSubscriptionsLocal();
  const oldId = subscriptionIdFromEndpoint(oldEndpoint);
  let oldRec = subscriptions[oldId];
  if (!oldRec && process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const remote = await fetchSubscriptionsFromFirestore();
    oldRec = remote.find((r) => r.endpoint === oldEndpoint || r.id === oldId);
  }
  if (!oldRec) return false;
  await savePushSubscriptionAsync({
    endpoint: newSub.endpoint,
    expirationTime: newSub.expirationTime ?? null,
    keys: newSub.keys,
    userEmail: oldRec.userEmail,
    loginId: oldRec.loginId,
    userAgent: newSub.userAgent || oldRec.userAgent
  });
  await removePushSubscriptionAsync(oldEndpoint);
  return true;
}
async function getPushStatusAsync() {
  loadSubscriptionsLocal();
  const map = /* @__PURE__ */ new Map();
  for (const r of Object.values(subscriptions)) {
    map.set(r.endpoint, r);
  }
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    const remote = await fetchSubscriptionsFromFirestore();
    for (const r of remote) {
      map.set(r.endpoint, r);
    }
  }
  return {
    configured: isPushConfigured(),
    publicKey: getPublicVapidKey(),
    subscriptionCount: map.size,
    firestoreSyncEnabled: Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON),
    missingEnv: getMissingPushEnv()
  };
}
async function deliverSingleNotification(sub, jsonBody) {
  const sendOnce = () => webpush.sendNotification(
    {
      endpoint: sub.endpoint,
      expirationTime: sub.expirationTime,
      keys: sub.keys
    },
    jsonBody,
    // 24h TTL + high urgency so sleeping/closed/offline devices receive alerts immediately when awake
    { TTL: 86400, urgency: "high" }
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await sendOnce();
      return "SENT";
    } catch (err) {
      const statusCode = err && typeof err === "object" && "statusCode" in err ? Number(err.statusCode) : 0;
      if (statusCode === 404 || statusCode === 410) {
        return "REMOVED";
      }
      if (attempt === 0 && (statusCode === 429 || statusCode >= 500 || statusCode === 0)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      console.warn(
        `[Push] Delivery failed (HTTP ${statusCode || "ERR"}) for ${sub.id.slice(0, 8)}`
      );
      return "FAILED";
    }
  }
  return "FAILED";
}
async function sendPushToAll(payload) {
  loadSubscriptionsLocal();
  const firestoreSyncEnabled = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  const missingEnv = getMissingPushEnv();
  if (!ensureVapidReady()) {
    return {
      sent: 0,
      failed: 0,
      removed: 0,
      subscriptionCount: Object.keys(subscriptions).length,
      configured: false,
      firestoreSyncEnabled,
      missingEnv
    };
  }
  const targetsMap = /* @__PURE__ */ new Map();
  for (const rec of Object.values(subscriptions)) {
    targetsMap.set(rec.endpoint, rec);
  }
  if (firestoreSyncEnabled) {
    const remote = await fetchSubscriptionsFromFirestore();
    for (const rec of remote) {
      targetsMap.set(rec.endpoint, rec);
      subscriptions[rec.id] = rec;
    }
  }
  const targets = Array.from(targetsMap.values());
  if (targets.length === 0) {
    return {
      sent: 0,
      failed: 0,
      removed: 0,
      subscriptionCount: 0,
      configured: true,
      firestoreSyncEnabled,
      missingEnv
    };
  }
  const jsonBody = JSON.stringify({
    title: payload.title,
    body: payload.body,
    tag: payload.tag || `callput-${Date.now()}`,
    url: payload.url || "/tips",
    icon: "/logo.jpg",
    badge: "/logo.jpg",
    timestamp: Date.now(),
    data: payload.data || {}
  });
  let sent = 0;
  let failed = 0;
  let removed = 0;
  const removedIds = [];
  await Promise.allSettled(
    targets.map(async (sub) => {
      const outcome = await deliverSingleNotification(sub, jsonBody);
      if (outcome === "SENT") {
        sent += 1;
      } else if (outcome === "REMOVED") {
        delete subscriptions[sub.id];
        removedIds.push(sub.id);
        removed += 1;
      } else {
        failed += 1;
      }
    })
  );
  if (removed > 0) {
    saveSubscriptionsLocal();
    if (firestoreSyncEnabled) {
      await Promise.allSettled(removedIds.map((id) => deleteSubscriptionFromFirestore(id)));
    }
  }
  return {
    sent,
    failed,
    removed,
    subscriptionCount: targets.length - removed,
    configured: true,
    firestoreSyncEnabled,
    missingEnv
  };
}
function queuePushToAll(payload) {
  const p = sendPushToAll(payload).catch((err) => {
    console.warn("[Push] Queue error:", err instanceof Error ? err.message : err);
  }).finally(() => {
    pendingPushPromises.delete(p);
  });
  pendingPushPromises.add(p);
}
async function flushPendingPushes(timeoutMs = 8e3) {
  if (pendingPushPromises.size === 0) return;
  const pending = Array.from(pendingPushPromises);
  await Promise.race([
    Promise.allSettled(pending),
    new Promise((resolve) => setTimeout(resolve, timeoutMs))
  ]);
}

// server/signalEngine.ts
import crypto3 from "node:crypto";

// shared/tgtPoints.ts
var MIN_IND2_TGT_POINTS = 30;
function roundPts(val, segment) {
  if (!Number.isFinite(val)) return 0;
  return segment === "MCX" ? Math.round(val) : Math.round(val * 10) / 10;
}
function formatPts(val, segment) {
  const rounded = roundPts(val, segment);
  const abs = segment === "MCX" ? String(Math.round(Math.abs(rounded))) : Math.abs(rounded).toFixed(1).replace(/\.0$/, "");
  if (rounded > 0) return `+${abs}`;
  if (rounded < 0) return `-${abs}`;
  return "0";
}
function estimateTgtPoints(sig) {
  const segment = sig.segment;
  const entry = Number(sig.entry) || 0;
  const live = Number(sig.liveRate) || entry;
  const t1Pts = roundPts(Math.max(0, (Number(sig.target1) || entry) - entry), segment);
  const t2Pts = roundPts(Math.max(t1Pts, (Number(sig.target2) || entry) - entry), segment);
  const riskPts = roundPts(
    Math.max(segment === "MCX" ? 1 : 0.5, entry - (Number(sig.sl) || entry)),
    segment
  );
  const rrRatio = riskPts > 0 ? Math.round(t2Pts / riskPts * 10) / 10 : 0;
  const rrLabel = `1:${rrRatio.toFixed(1)}`;
  const atr = Math.max(0, Number(sig.optionAtr) || 0);
  const chance = Math.min(100, Math.max(0, Number(sig.chancePct) || 50));
  const currentMove = live - entry;
  const suggestionText = (sig.suggestion || "").toLowerCase();
  const checklist = Array.isArray(sig.checklist) ? sig.checklist : [];
  const passRatio = checklist.length > 0 ? checklist.filter((c) => c.passed).length / checklist.length : chance / 100;
  let expectedRaw;
  let driver;
  let confidence;
  const isExit = suggestionText.includes("exit") || suggestionText.includes("reversed");
  const isStrongMom = suggestionText.includes("strong momentum") || suggestionText.includes("increase target");
  const isNearRound = suggestionText.includes("round level") || suggestionText.includes("decrease target");
  const isPullback = suggestionText.includes("pullback") || suggestionText.includes("tighten");
  const isSlHit = sig.result === "SL Hit";
  const isT2Hit = sig.result === "Tgt -2 Achieve";
  if (isSlHit) {
    expectedRaw = 0;
    confidence = "Exit";
    driver = "SL Hit";
  } else if (isT2Hit) {
    expectedRaw = t2Pts;
    confidence = "High";
    driver = "T2 Done";
  } else if (isExit && !sig.t1Hit) {
    expectedRaw = Math.max(0, currentMove);
    confidence = "Exit";
    driver = "Reversal Exit";
  } else if (sig.t1Hit) {
    const t1ToT2 = Math.max(0, t2Pts - t1Pts);
    const weight = Math.min(1, Math.max(0.45, 0.4 + chance / 100 * 0.45 + passRatio * 0.15));
    expectedRaw = t1Pts + t1ToT2 * weight;
    if (isStrongMom) {
      expectedRaw += atr > 0 ? atr * 0.4 : t1ToT2 * 0.2;
      driver = "T1+Mom";
    } else if (isNearRound) {
      expectedRaw = Math.max(t1Pts, expectedRaw * 0.9);
      driver = "T1+Res";
    } else {
      driver = "T1\u2192T2";
    }
    confidence = chance >= 75 ? "High" : "Mod";
  } else {
    const blend = Math.min(1, Math.max(0, (chance - 52) / 48 * 0.72 + passRatio * 0.28));
    expectedRaw = t1Pts * 0.65 + (t2Pts - t1Pts * 0.65) * blend;
    if (isStrongMom) {
      const m = suggestionText.match(/\+(\d+(?:\.\d+)?)\s*pts/);
      const extra = m ? Number(m[1]) * 0.5 : atr * 0.35;
      expectedRaw = Math.min(t2Pts + extra, Math.max(expectedRaw, t1Pts) + extra);
      driver = "Momentum";
    } else if (isNearRound) {
      expectedRaw = Math.min(expectedRaw, t1Pts * 0.88);
      driver = "Round Res";
    } else if (isPullback) {
      expectedRaw = Math.min(expectedRaw, t1Pts * 0.72);
      driver = "Pullback";
    } else if (sig.signalType === "Rahul's Ind 1") {
      driver = "Squeeze";
    } else {
      driver = "Trend RR";
    }
    if (sig.isTodayExpiry) {
      if (currentMove > 0 && chance >= 78) {
        expectedRaw *= 1.08;
        driver = `${driver}\u2022Exp`;
      } else if (currentMove <= 0) {
        expectedRaw *= 0.86;
        driver = `${driver}\u2022\u03B8`;
      }
    }
    if (chance >= 78 && !isPullback && !isNearRound) {
      confidence = "High";
    } else if (chance >= 62 && !isPullback) {
      confidence = "Mod";
    } else {
      confidence = "Low";
    }
  }
  const expectedPts = roundPts(Math.max(0, expectedRaw), segment);
  const remainingPts = roundPts(entry + expectedPts - live, segment);
  const atrText = atr > 0 ? ` \u2022 ATR ${roundPts(atr, segment)}` : "";
  const logicSummary = `Est. ${formatPts(expectedPts, segment)} pts (${driver}) | T1 ${formatPts(t1Pts, segment)} / T2 ${formatPts(t2Pts, segment)} | Risk ${roundPts(riskPts, segment)} | R:R ${rrLabel} | Conv ${chance}% (${Math.round(passRatio * 100)}% checks)${atrText}`;
  return {
    expectedPts,
    t1Pts,
    t2Pts,
    riskPts,
    remainingPts,
    rrRatio,
    rrLabel,
    confidence,
    driver,
    logicSummary
  };
}
function meetsMinProfitPotential(sig, minPts = MIN_IND2_TGT_POINTS) {
  const est = estimateTgtPoints(sig);
  return est.expectedPts >= minPts && est.t2Pts >= minPts;
}

// server/aiDigitalEngine.ts
function precomputeAiDigital(bars, settings) {
  const cfg = settings.aiDigital;
  const closes = bars.map((b) => b.close);
  const vwap = computeUtcVwapSeries(bars);
  const ema9 = computeSmaSeededEmaSeries(closes, cfg.emaFast);
  const ema21 = computeSmaSeededEmaSeries(closes, cfg.emaSlow);
  const bbKc = computeBollingerAndKeltner(
    bars,
    cfg.bbPeriod,
    cfg.bbStdDev,
    cfg.kcPeriod,
    cfg.kcAtrPeriod,
    cfg.kcMultiplier,
    cfg.ttmLength
  );
  const adxRes = computeAdxWithDiSeries(bars, cfg.adxLength);
  const rsi = computeRsiSeries(closes, cfg.rsiLength);
  const atr14 = computeWilderRma(computeTrueRange(bars), 14);
  const atrBaseline = computeSmaSeries(atr14, 20);
  return {
    vwap,
    ema9,
    ema21,
    bbUpper: bbKc.bbUpper,
    bbMid: bbKc.bbMid,
    bbLower: bbKc.bbLower,
    bbWidth: bbKc.bbWidth,
    kcUpper: bbKc.kcUpper,
    kcMid: bbKc.kcMid,
    kcLower: bbKc.kcLower,
    squeezeOn: bbKc.squeezeOn,
    ttmMomentum: bbKc.ttmMomentum,
    adx: adxRes.adx,
    plusDi: adxRes.plusDi,
    minusDi: adxRes.minusDi,
    rsi,
    atr14,
    atrBaseline
  };
}
function getAiDigitalCooldownBars(script) {
  if (script.segment === "MCX") return 10;
  if (script.segment === "INDEX") return 7;
  return 6;
}
function evaluateAiDigitalAtClosedBar(script, bars, pre, i, settings, market2, isHistoricalScan) {
  const cfg = settings.aiDigital;
  if (!cfg.enabled) return null;
  if (i < 24 || i > bars.length - 2) return null;
  const bar = bars[i];
  const barRange = bar.high - bar.low;
  if (barRange <= 0) return null;
  const atr = pre.atr14[i];
  const atrBase = pre.atrBaseline[i];
  if (!atr || atr <= 0) return null;
  if (atr < atrBase * 0.72) return null;
  const atrFloor = script.segment === "MCX" ? 130 : script.id === "SENSEX" ? 55 : script.segment === "INDEX" ? 12 : 0.5;
  if (atr < atrFloor) return null;
  const barMs = bar.time * 1e3;
  const ist = getIstParts(barMs);
  const mins = ist.minutesOfDay;
  if (script.segment === "STOCK") {
    if (mins < 9 * 60 + 30 || mins > 15 * 60 + 30) return null;
  } else {
    if (mins < 9 * 60 + 30 || mins > 23 * 60 + 30) return null;
  }
  if (cfg.middayChopBlock && script.segment === "INDEX" && mins >= 690 && mins <= 809) {
    return null;
  }
  const adx = pre.adx[i];
  const prevAdx = pre.adx[i - 1];
  if (!(adx > cfg.adxThreshold && adx > prevAdx)) return null;
  if (barRange > atr * 2.45) return null;
  const bodyRatio = Math.abs(bar.close - bar.open) / barRange;
  const closePos = (bar.close - bar.low) / barRange;
  const upperWickRatio = (bar.high - Math.max(bar.open, bar.close)) / barRange;
  const lowerWickRatio = (Math.min(bar.open, bar.close) - bar.low) / barRange;
  let posVolBars = 0;
  let volSum = 0;
  for (let k = i - cfg.volLookback; k < i; k++) {
    const v = bars[k].volume || 0;
    if (v > 0) posVolBars += 1;
    volSum += v;
  }
  const avgPrev10 = volSum / cfg.volLookback;
  const curVol = bar.volume || 0;
  const hasRealVol = posVolBars >= 5 && avgPrev10 > 0 && curVol > 0;
  const volRatio = hasRealVol ? curVol / avgPrev10 : 1;
  if (script.segment === "MCX") {
    if (!hasRealVol || volRatio < cfg.mcxVolMult) return null;
  } else if (hasRealVol) {
    if (volRatio < cfg.indexStockVolMult) return null;
  } else {
    if (!(bodyRatio >= 0.45 && barRange >= atr * 0.8)) return null;
  }
  let hadRecentSqueeze = false;
  for (let k = Math.max(0, i - cfg.squeezeLookback); k < i; k++) {
    if (pre.squeezeOn[k]) {
      hadRecentSqueeze = true;
      break;
    }
  }
  if (!hadRecentSqueeze) return null;
  const squeezeReleased = !pre.squeezeOn[i] && pre.squeezeOn[i - 1] || !pre.squeezeOn[i] && (pre.bbUpper[i] > pre.kcUpper[i] || pre.bbLower[i] < pre.kcLower[i]) || pre.bbWidth[i] > pre.bbWidth[i - 1] * 1.015 || bar.close > pre.bbUpper[i] || bar.close < pre.bbLower[i] || bar.close > pre.kcUpper[i] || bar.close < pre.kcLower[i];
  if (!squeezeReleased) return null;
  let maxPrev5Close = -Infinity;
  let minPrev5Close = Infinity;
  let swing5Low = Infinity;
  let swing5High = -Infinity;
  for (let k = i - 5; k < i; k++) {
    if (bars[k].close > maxPrev5Close) maxPrev5Close = bars[k].close;
    if (bars[k].close < minPrev5Close) minPrev5Close = bars[k].close;
    if (bars[k].low < swing5Low) swing5Low = bars[k].low;
    if (bars[k].high > swing5High) swing5High = bars[k].high;
  }
  const rsi = pre.rsi[i];
  const mom = pre.ttmMomentum[i];
  const prevMom = pre.ttmMomentum[i - 1];
  const isCall = bar.close > pre.vwap[i] && bar.close > pre.ema21[i] && pre.ema9[i] > pre.ema21[i] && pre.ema9[i] >= pre.ema9[i - 1] && mom > 0 && mom >= prevMom && (bar.close > pre.kcMid[i] || bar.close > pre.bbMid[i]) && pre.plusDi[i] >= pre.minusDi[i] && rsi > cfg.rsiCeMin && rsi < cfg.rsiCeMax && bar.close > maxPrev5Close && bar.close > bar.open && closePos >= 0.56 && upperWickRatio <= 0.38;
  const isPut = bar.close < pre.vwap[i] && bar.close < pre.ema21[i] && pre.ema9[i] < pre.ema21[i] && pre.ema9[i] <= pre.ema9[i - 1] && mom < 0 && mom <= prevMom && (bar.close < pre.kcMid[i] || bar.close < pre.bbMid[i]) && pre.minusDi[i] >= pre.plusDi[i] && rsi > cfg.rsiPeMin && rsi < cfg.rsiPeMax && bar.close < minPrev5Close && bar.close < bar.open && closePos <= 0.44 && lowerWickRatio <= 0.38;
  if (!isCall && !isPut) return null;
  const side = isCall ? "CE" : "PE";
  const minP = Math.max(10, cfg.minProfitPts);
  const maxP = Math.max(minP + 10, cfg.maxProfitPts);
  const adxNorm = Math.min(1, Math.max(0, (adx - cfg.adxThreshold) / 22));
  const rsiRoom = isCall ? Math.min(1, Math.max(0, (cfg.rsiCeMax - rsi) / 20)) : Math.min(1, Math.max(0, (rsi - cfg.rsiPeMin) / 20));
  const volNorm = Math.min(1, Math.max(0, (volRatio - 1) / 1.5));
  const candleNorm = Math.min(1, (bodyRatio + (isCall ? closePos : 1 - closePos)) * 0.5);
  const bbDistNorm = Math.min(
    1,
    Math.abs((isCall ? pre.bbUpper[i] : pre.bbLower[i]) - bar.close) / Math.max(1, atr * 2)
  );
  const strengthBlend = 0.3 * adxNorm + 0.2 * rsiRoom + 0.2 * volNorm + 0.15 * candleNorm + 0.15 * bbDistNorm;
  const tgt1UnderlyingPts = minP + (maxP - minP) * Math.min(0.65, 0.2 + strengthBlend * 0.45);
  const tgt2UnderlyingPts = Math.min(
    maxP,
    Math.max(tgt1UnderlyingPts + 15, minP + (maxP - minP) * Math.min(1, 0.55 + strengthBlend * 0.45))
  );
  const structDist = isCall ? Math.max(
    Math.max(0, bar.close - swing5Low),
    Math.max(0, bar.close - pre.vwap[i]),
    Math.max(0, bar.close - pre.ema21[i])
  ) : Math.max(
    Math.max(0, swing5High - bar.close),
    Math.max(0, pre.vwap[i] - bar.close),
    Math.max(0, pre.ema21[i] - bar.close)
  );
  const isIndex = script.segment === "INDEX";
  const mult1 = isIndex ? 1.55 : 1.35;
  const mult2 = isIndex ? 2.35 : 2.1;
  const minStep = script.segment === "MCX" ? 20 : script.segment === "INDEX" ? 8 : 2;
  const sl1UnderlyingPts = Math.max(1.15 * atr, (atr * mult1 + structDist) * 0.5);
  const sl2UnderlyingPts = Math.max(
    sl1UnderlyingPts + Math.max(0.72 * atr, minStep),
    (atr * mult2 + structDist) * 0.55
  );
  const adxBonus = Math.min(10, Math.max(0, (adx - cfg.adxThreshold) * 0.55));
  const rsiBonus = isCall ? Math.min(8, Math.max(0, (rsi - cfg.rsiCeMin) * 0.45)) : Math.min(8, Math.max(0, (cfg.rsiPeMax - rsi) * 0.45));
  const volBonus = Math.min(7, Math.max(0, (volRatio - 1) * 5));
  const convictionScore = Math.min(99, Math.round(74 + adxBonus + rsiBonus + volBonus));
  const strike = market2.getAtmStrike(
    bar.close,
    script,
    side,
    script.segment === "STOCK" ? settings.stocks.strikeSelection : "ATM"
  );
  const signalRefMs = isHistoricalScan ? barMs : Date.now();
  const rawOptPrice = market2.computeOptionPrice(bar.close, strike, side, script, signalRefMs, 0);
  const roundOpt = (v) => script.segment === "MCX" ? Math.round(v) : Math.round(v * 20) / 20;
  const entry = roundOpt(rawOptPrice);
  const atmDelta = 0.52;
  const optT1 = roundOpt(
    entry + (script.segment === "STOCK" ? Math.max(entry * 0.08, atr * 0.85) : Math.max(18, tgt1UnderlyingPts * atmDelta * 0.55))
  );
  const optT2 = roundOpt(
    entry + (script.segment === "STOCK" ? Math.max(entry * 0.14, atr * 1.45) : Math.max(32, tgt2UnderlyingPts * atmDelta * 0.65))
  );
  const optSl = roundOpt(
    Math.max(
      1,
      entry - (script.segment === "STOCK" ? Math.max(entry * 0.06, atr * 0.7) : Math.max(12, Math.min(entry * 0.35, sl2UnderlyingPts * atmDelta * 0.35)))
    )
  );
  const officialOptExp = market2.getOfficialOptionExpiry(script.id);
  const expiryInfo = computeExpiryForScript(
    script,
    signalRefMs,
    settings.stocks.expiryRollDaysBefore,
    { overrideExpDate: officialOptExp }
  );
  const istNow = getIstParts(signalRefMs);
  const expLabel = expiryInfo.expiryKind === "NEXT MONTH" ? `${expiryInfo.expDate} (Next-Month Roll)` : expiryInfo.expDate;
  const checklist = [
    {
      label: `Session VWAP (${side === "CE" ? "Close > VWAP" : "Close < VWAP"})`,
      labelGu: `\u0AB8\u0AC7\u0AB6\u0AA8 VWAP (${side === "CE" ? "\u0A89\u0AAA\u0AB0" : "\u0AA8\u0AC0\u0A9A\u0AC7"})`,
      passed: true,
      detail: `Close ${bar.close.toFixed(1)} vs VWAP ${pre.vwap[i].toFixed(1)}`
    },
    {
      label: `EMA 9/21 Slope (${side === "CE" ? "9 > 21 Rising" : "9 < 21 Falling"})`,
      labelGu: "EMA 9/21 \u0A95\u0ACD\u0AB0\u0ACB\u0AB8 \u0A85\u0AA8\u0AC7 \u0AB8\u0ACD\u0AB2\u0ACB\u0AAA",
      passed: true,
      detail: `EMA9 ${pre.ema9[i].toFixed(1)} | EMA21 ${pre.ema21[i].toFixed(1)}`
    },
    {
      label: "TTM Squeeze Release + LinReg Momentum",
      labelGu: "TTM Squeeze \u0AAC\u0ACD\u0AB0\u0AC7\u0A95\u0A86\u0A89\u0A9F \u0AB0\u0ABF\u0AB2\u0AC0\u0A9D",
      passed: true,
      detail: `Mom ${mom.toFixed(2)} (prev ${prevMom.toFixed(2)})`
    },
    {
      label: `ADX(14)>${cfg.adxThreshold} Rising + DI & RSI(14)`,
      labelGu: `ADX ${adx.toFixed(1)} + DI & RSI ${rsi.toFixed(1)}`,
      passed: true,
      detail: `ADX ${adx.toFixed(1)} | +DI ${pre.plusDi[i].toFixed(1)} / -DI ${pre.minusDi[i].toFixed(1)} | RSI ${rsi.toFixed(1)}`
    },
    {
      label: `Vol Spike (${volRatio.toFixed(2)}x) + 5-Bar Breakout + Candle Quality`,
      labelGu: "\u0AB5\u0ACB\u0AB2\u0ACD\u0AAF\u0AC1\u0AAE \u0AB8\u0ACD\u0AAA\u0ABE\u0A87\u0A95 + 5-\u0A95\u0AC7\u0AA8\u0ACD\u0AA1\u0AB2 \u0AAC\u0ACD\u0AB0\u0AC7\u0A95\u0A86\u0A89\u0A9F",
      passed: true,
      detail: `Vol ${volRatio.toFixed(2)}x | ClosePos ${(closePos * 100).toFixed(0)}% | SL1/SL2 ${Math.round(sl1UnderlyingPts)}/${Math.round(sl2UnderlyingPts)}`
    }
  ];
  return {
    id: `IND1-${script.id}-${side}-${bar.time}`,
    date: istNow.ddMmYyyy,
    time: istNow.time12,
    signalType: "Rahul's Ind 1",
    createdAt: signalRefMs,
    segment: script.segment,
    callPut: side,
    scriptId: script.id,
    scriptName: script.displayName,
    expDate: expiryInfo.expDate,
    expiryKind: expiryInfo.expiryKind,
    isTodayExpiry: expiryInfo.isTodayExpiry,
    isNextMonthRoll: expiryInfo.isNextMonthRoll,
    suggestion: `${expLabel} \u2022 AI DIGITAL Squeeze Release`,
    suggestionDetailGu: `${expLabel} \u2014 AI DIGITAL \u0AA4\u0AAE\u0ABE\u0AAE 5 \u0A97\u0AC7\u0A9F \u0AAA\u0ABE\u0AB8`,
    strikePrice: strike,
    strikeLabel: `${strike} ${side}`,
    lotSize: script.lotSize,
    pinned: false,
    entry,
    liveRate: entry,
    pnl: 0,
    target1: optT1,
    target2: optT2,
    sl: optSl,
    initialSl: optSl,
    t1Hit: false,
    result: "OPEN",
    chancePct: convictionScore,
    underlyingEntryPrice: bar.close,
    underlyingLivePrice: bar.close,
    entryCandleTime: bar.time,
    entryCandlePrice: bar.close,
    optionAtr: Math.round(atr * 10) / 10,
    optionVwapAtEntry: Math.round(pre.vwap[i] * 10) / 10,
    checklist,
    reasons: [
      `AI DIGITAL Strategy (Closed Bar Zero-Repaint)`,
      `SL1: ${Math.round(sl1UnderlyingPts)} pts | SL2: ${Math.round(sl2UnderlyingPts)} pts | T1/T2: ${Math.round(tgt1UnderlyingPts)}/${Math.round(tgt2UnderlyingPts)} pts`
    ]
  };
}

// server/signalEngine.ts
var SignalEngine = class {
  constructor(market2, store2, getSettings, emitEvent) {
    this.market = market2;
    this.store = store2;
    this.getSettings = getSettings;
    this.emitEvent = emitEvent;
  }
  market;
  store;
  getSettings;
  emitEvent;
  lastSignalBarByScript = /* @__PURE__ */ new Map();
  lastInd1BarIndexByScript = /* @__PURE__ */ new Map();
  lastInd1BarTimeByScript = /* @__PURE__ */ new Map();
  hasExactDuplicateSignal(candidate) {
    const key = normalizeSignalDedupKey(candidate);
    for (const s of this.store.openSignals) {
      if (normalizeSignalDedupKey(s) === key) return true;
    }
    for (const s of this.store.contractOverSignals) {
      if (normalizeSignalDedupKey(s) === key) return true;
    }
    return false;
  }
  bootstrapFromRealSessionIfEmpty() {
    if (this.store.openSignals.length > 0 || this.store.contractOverSignals.length > 0) {
      return;
    }
    const settings = this.getSettings();
    const states = this.market.getAllStates();
    if (states.length === 0) return;
    for (const state of states) {
      const { script, bars } = state;
      if (script.isReferenceOnly || script.segment === "COMEX") continue;
      if (bars.length < 35) continue;
      const scanStart = Math.max(25, bars.length - 48);
      let activeSimTrade = null;
      for (let i = scanStart; i < bars.length; i++) {
        const subBars = bars.slice(0, i + 1);
        const curBar = subBars[subBars.length - 1];
        if (activeSimTrade) {
          const optHigh = this.market.computeOptionPrice(
            activeSimTrade.callPut === "CE" ? curBar.high : curBar.low,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1e3,
            0.015
          );
          const optLow = this.market.computeOptionPrice(
            activeSimTrade.callPut === "CE" ? curBar.low : curBar.high,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1e3,
            0
          );
          const optClose = this.market.computeOptionPrice(
            curBar.close,
            activeSimTrade.strikePrice,
            activeSimTrade.callPut,
            script,
            curBar.time * 1e3,
            5e-3
          );
          activeSimTrade.liveRate = optClose;
          activeSimTrade.underlyingLivePrice = curBar.close;
          if (!activeSimTrade.t1Hit && optLow <= activeSimTrade.sl) {
            activeSimTrade.result = "SL Hit";
            activeSimTrade.liveRate = activeSimTrade.sl;
            activeSimTrade.pnl = Math.round(
              (activeSimTrade.sl - activeSimTrade.entry) * activeSimTrade.lotSize
            );
            activeSimTrade.closedAt = curBar.time * 1e3;
            activeSimTrade.slHitCandleTime = curBar.time;
            activeSimTrade.slHitCandlePrice = curBar.close;
            activeSimTrade.exitCandleTime = curBar.time;
            activeSimTrade.exitCandlePrice = curBar.close;
            activeSimTrade.suggestion = "SL Hit \u2022 Closed";
            this.store.contractOverSignals.unshift(activeSimTrade);
            this.recordMassageFromSignal("SL_HIT", activeSimTrade, curBar.time * 1e3, false);
            activeSimTrade = null;
          } else if (!activeSimTrade.t1Hit && optHigh >= activeSimTrade.target1) {
            activeSimTrade.t1Hit = true;
            activeSimTrade.t1HitAt = curBar.time * 1e3;
            activeSimTrade.t1HitCandleTime = curBar.time;
            activeSimTrade.t1HitCandlePrice = curBar.close;
            activeSimTrade.trailingSl = activeSimTrade.entry;
            activeSimTrade.suggestion = `Tgt-1 Hit \u2022 Hold for Target-2 (\u20B9${activeSimTrade.target2})`;
            if (optHigh >= activeSimTrade.target2) {
              activeSimTrade.result = "Tgt -2 Achieve";
              activeSimTrade.liveRate = activeSimTrade.target2;
              activeSimTrade.pnl = Math.round(
                (activeSimTrade.target2 - activeSimTrade.entry) * activeSimTrade.lotSize
              );
              activeSimTrade.closedAt = curBar.time * 1e3;
              activeSimTrade.t2HitCandleTime = curBar.time;
              activeSimTrade.t2HitCandlePrice = curBar.close;
              activeSimTrade.exitCandleTime = curBar.time;
              activeSimTrade.exitCandlePrice = curBar.close;
              activeSimTrade.suggestion = "Tgt-2 Achieved \u2022 Full Profit Booked";
              this.store.contractOverSignals.unshift(activeSimTrade);
              this.recordMassageFromSignal("TARGET_HIT", activeSimTrade, curBar.time * 1e3, false);
              activeSimTrade = null;
            }
          } else if (activeSimTrade.t1Hit) {
            if (optHigh >= activeSimTrade.target2) {
              activeSimTrade.result = "Tgt -2 Achieve";
              activeSimTrade.liveRate = activeSimTrade.target2;
              activeSimTrade.pnl = Math.round(
                (activeSimTrade.target2 - activeSimTrade.entry) * activeSimTrade.lotSize
              );
              activeSimTrade.closedAt = curBar.time * 1e3;
              activeSimTrade.t2HitCandleTime = curBar.time;
              activeSimTrade.t2HitCandlePrice = curBar.close;
              activeSimTrade.exitCandleTime = curBar.time;
              activeSimTrade.exitCandlePrice = curBar.close;
              activeSimTrade.suggestion = "Tgt-2 Achieved \u2022 Full Profit Booked";
              this.store.contractOverSignals.unshift(activeSimTrade);
              this.recordMassageFromSignal("TARGET_HIT", activeSimTrade, curBar.time * 1e3, false);
              activeSimTrade = null;
            } else if (optLow <= activeSimTrade.sl) {
              activeSimTrade.result = "SL Hit";
              activeSimTrade.liveRate = activeSimTrade.sl;
              activeSimTrade.pnl = Math.round(
                (activeSimTrade.sl - activeSimTrade.entry) * activeSimTrade.lotSize
              );
              activeSimTrade.closedAt = curBar.time * 1e3;
              activeSimTrade.slHitCandleTime = curBar.time;
              activeSimTrade.slHitCandlePrice = curBar.close;
              activeSimTrade.exitCandleTime = curBar.time;
              activeSimTrade.exitCandlePrice = curBar.close;
              activeSimTrade.suggestion = "SL Hit \u2022 Closed";
              this.store.contractOverSignals.unshift(activeSimTrade);
              this.recordMassageFromSignal("SL_HIT", activeSimTrade, curBar.time * 1e3, false);
              activeSimTrade = null;
            }
          }
          continue;
        }
        const existingCountForScript = this.store.openSignals.filter((s) => s.scriptId === script.id).length + this.store.contractOverSignals.filter((s) => s.scriptId === script.id).length;
        if (existingCountForScript >= 2) continue;
        if (settings.execution.feedMode !== "ACTIVE_SIMULATOR" && !isAllSignalsWindowOpen(curBar.time * 1e3).allowed) {
          continue;
        }
        const sig = this.evaluateBarsForSignal(script, subBars, settings, curBar.time * 1e3, true);
        if (sig && !this.hasExactDuplicateSignal(sig)) {
          activeSimTrade = sig;
          this.lastSignalBarByScript.set(script.id, curBar.time);
          this.recordMassageFromSignal("NEW_SIGNAL", sig, curBar.time * 1e3, false);
        }
      }
      if (activeSimTrade) {
        const curRate = this.market.computeOptionPrice(
          state.price,
          activeSimTrade.strikePrice,
          activeSimTrade.callPut,
          script,
          Date.now()
        );
        activeSimTrade.liveRate = curRate;
        activeSimTrade.underlyingLivePrice = state.price;
        activeSimTrade.pnl = Math.round(
          (curRate - activeSimTrade.entry) * activeSimTrade.lotSize
        );
        this.store.openSignals.unshift(activeSimTrade);
      }
      if (settings.aiDigital.enabled && bars.length >= 30) {
        const pre = precomputeAiDigital(bars, settings);
        const cooldown = getAiDigitalCooldownBars(script);
        let lastFiredIdx = -999;
        let activeInd1Trade = null;
        const ind1Start = Math.max(24, bars.length - 75);
        for (let i = ind1Start; i <= bars.length - 2; i++) {
          const curBar = bars[i];
          if (activeInd1Trade) {
            const optHigh = this.market.computeOptionPrice(
              activeInd1Trade.callPut === "CE" ? curBar.high : curBar.low,
              activeInd1Trade.strikePrice,
              activeInd1Trade.callPut,
              script,
              curBar.time * 1e3,
              0.015
            );
            const optLow = this.market.computeOptionPrice(
              activeInd1Trade.callPut === "CE" ? curBar.low : curBar.high,
              activeInd1Trade.strikePrice,
              activeInd1Trade.callPut,
              script,
              curBar.time * 1e3,
              0
            );
            if (!activeInd1Trade.t1Hit && optLow <= activeInd1Trade.sl) {
              activeInd1Trade.result = "SL Hit";
              activeInd1Trade.liveRate = activeInd1Trade.sl;
              activeInd1Trade.pnl = Math.round(
                (activeInd1Trade.sl - activeInd1Trade.entry) * activeInd1Trade.lotSize
              );
              activeInd1Trade.closedAt = curBar.time * 1e3;
              activeInd1Trade.slHitCandleTime = curBar.time;
              activeInd1Trade.slHitCandlePrice = curBar.close;
              activeInd1Trade.exitCandleTime = curBar.time;
              activeInd1Trade.exitCandlePrice = curBar.close;
              activeInd1Trade.suggestion = "SL Hit \u2022 Closed";
              this.store.contractOverSignals.unshift(activeInd1Trade);
              this.recordMassageFromSignal("SL_HIT", activeInd1Trade, curBar.time * 1e3, false);
              activeInd1Trade = null;
            } else if (!activeInd1Trade.t1Hit && optHigh >= activeInd1Trade.target1) {
              activeInd1Trade.t1Hit = true;
              activeInd1Trade.t1HitAt = curBar.time * 1e3;
              activeInd1Trade.t1HitCandleTime = curBar.time;
              activeInd1Trade.t1HitCandlePrice = curBar.close;
              activeInd1Trade.trailingSl = activeInd1Trade.entry;
              activeInd1Trade.suggestion = `Tgt-1 Hit \u2022 Hold for Target-2 (\u20B9${activeInd1Trade.target2})`;
              if (optHigh >= activeInd1Trade.target2) {
                activeInd1Trade.result = "Tgt -2 Achieve";
                activeInd1Trade.liveRate = activeInd1Trade.target2;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.target2 - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1e3;
                activeInd1Trade.t2HitCandleTime = curBar.time;
                activeInd1Trade.t2HitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = "Tgt-2 Achieved \u2022 Full Profit Booked";
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal("TARGET_HIT", activeInd1Trade, curBar.time * 1e3, false);
                activeInd1Trade = null;
              }
            } else if (activeInd1Trade.t1Hit) {
              if (optHigh >= activeInd1Trade.target2) {
                activeInd1Trade.result = "Tgt -2 Achieve";
                activeInd1Trade.liveRate = activeInd1Trade.target2;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.target2 - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1e3;
                activeInd1Trade.t2HitCandleTime = curBar.time;
                activeInd1Trade.t2HitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = "Tgt-2 Achieved \u2022 Full Profit Booked";
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal("TARGET_HIT", activeInd1Trade, curBar.time * 1e3, false);
                activeInd1Trade = null;
              } else if (optLow <= activeInd1Trade.sl) {
                activeInd1Trade.result = "SL Hit";
                activeInd1Trade.liveRate = activeInd1Trade.sl;
                activeInd1Trade.pnl = Math.round(
                  (activeInd1Trade.sl - activeInd1Trade.entry) * activeInd1Trade.lotSize
                );
                activeInd1Trade.closedAt = curBar.time * 1e3;
                activeInd1Trade.slHitCandleTime = curBar.time;
                activeInd1Trade.slHitCandlePrice = curBar.close;
                activeInd1Trade.exitCandleTime = curBar.time;
                activeInd1Trade.exitCandlePrice = curBar.close;
                activeInd1Trade.suggestion = "SL Hit \u2022 Closed";
                this.store.contractOverSignals.unshift(activeInd1Trade);
                this.recordMassageFromSignal("SL_HIT", activeInd1Trade, curBar.time * 1e3, false);
                activeInd1Trade = null;
              }
            }
            continue;
          }
          if (i - lastFiredIdx < cooldown) continue;
          if (settings.execution.feedMode !== "ACTIVE_SIMULATOR" && !isAllSignalsWindowOpen(curBar.time * 1e3).allowed) {
            continue;
          }
          const sig1 = evaluateAiDigitalAtClosedBar(
            script,
            bars,
            pre,
            i,
            settings,
            this.market,
            true
          );
          if (sig1 && !this.hasExactDuplicateSignal(sig1)) {
            lastFiredIdx = i;
            activeInd1Trade = sig1;
            this.lastInd1BarTimeByScript.set(script.id, curBar.time);
            this.recordMassageFromSignal("NEW_SIGNAL", sig1, curBar.time * 1e3, false);
          }
        }
        if (activeInd1Trade) {
          const curRate = this.market.computeOptionPrice(
            state.price,
            activeInd1Trade.strikePrice,
            activeInd1Trade.callPut,
            script,
            Date.now()
          );
          activeInd1Trade.liveRate = curRate;
          activeInd1Trade.underlyingLivePrice = state.price;
          activeInd1Trade.pnl = Math.round(
            (curRate - activeInd1Trade.entry) * activeInd1Trade.lotSize
          );
          this.store.openSignals.unshift(activeInd1Trade);
        }
      }
    }
    this.store.openSignals = this.store.openSignals.slice(0, 14);
    this.store.contractOverSignals = this.store.contractOverSignals.slice(0, 30);
    deduplicateStoreSignals(this.store);
    syncAllClosedToLifetime(this.store);
    saveStore(this.store);
  }
  evaluateScriptForNewSignal(scriptId, nowMs = Date.now(), allowClosedScan = false) {
    const state = this.market.getState(scriptId);
    if (!state || state.bars.length < 25) return null;
    if (state.script.isReferenceOnly || state.script.segment === "COMEX") return null;
    if (!allowClosedScan && !this.market.isMarketOpen(state.script, nowMs)) {
      return null;
    }
    const settings = this.getSettings();
    if (state.script.segment === "MCX") {
      const mcxStatus = this.computeMcxStatus(nowMs);
      if (mcxStatus.isUsDataAlertActive) return null;
    }
    let firstCreated = null;
    const allSignalsAllowed = settings.execution.feedMode === "ACTIVE_SIMULATOR" || isAllSignalsWindowOpen(nowMs).allowed;
    if (!allSignalsAllowed) {
      return null;
    }
    if (settings.aiDigital.enabled && state.bars.length >= 26) {
      const closedIdx = state.bars.length - 2;
      const closedBar = state.bars[closedIdx];
      const cooldownSec = getAiDigitalCooldownBars(state.script) * 300;
      const prevInd1Time = this.lastInd1BarTimeByScript.get(scriptId) ?? 0;
      if (closedBar.time !== prevInd1Time && closedBar.time - prevInd1Time >= cooldownSec) {
        const pre = precomputeAiDigital(state.bars, settings);
        const sig1 = evaluateAiDigitalAtClosedBar(
          state.script,
          state.bars,
          pre,
          closedIdx,
          settings,
          this.market,
          false
        );
        if (sig1) {
          const dup1 = this.store.openSignals.find(
            (s) => s.scriptId === sig1.scriptId && s.callPut === sig1.callPut && s.signalType === "Rahul's Ind 1" && !s.t1Hit
          );
          if (!dup1 && !this.hasExactDuplicateSignal(sig1)) {
            this.lastInd1BarTimeByScript.set(scriptId, closedBar.time);
            this.store.openSignals.unshift(sig1);
            this.recordMassageFromSignal("NEW_SIGNAL", sig1, nowMs, true);
            saveStore(this.store);
            this.emitEvent({
              type: "NEW_SIGNAL",
              signal: sig1,
              alertTitle: `[Rahul's Ind 1] ${sig1.callPut} \u2022 ${sig1.scriptName} (${sig1.strikeLabel})`,
              alertMessage: `Entry \u20B9${sig1.entry} | T1 \u20B9${sig1.target1} | T2 \u20B9${sig1.target2} | SL \u20B9${sig1.sl} | Chance ${sig1.chancePct}%`
            });
            firstCreated = sig1;
          } else if (!dup1) {
            this.lastInd1BarTimeByScript.set(scriptId, closedBar.time);
            console.log(`[DEDUP] Blocked duplicate Rahul's Ind 1 signal: ${normalizeSignalDedupKey(sig1)}`);
          }
        }
      }
    }
    const lastBar = state.bars[state.bars.length - 1];
    if (this.lastSignalBarByScript.get(scriptId) !== lastBar.time) {
      const sig2 = this.evaluateBarsForSignal(state.script, state.bars, settings, nowMs, false);
      if (sig2) {
        const dup2 = this.store.openSignals.find(
          (s) => s.scriptId === sig2.scriptId && s.callPut === sig2.callPut && s.signalType === "Rahul's Ind 2"
        );
        if (!dup2 && !this.hasExactDuplicateSignal(sig2)) {
          this.lastSignalBarByScript.set(scriptId, lastBar.time);
          this.store.openSignals.unshift(sig2);
          this.recordMassageFromSignal("NEW_SIGNAL", sig2, nowMs, true);
          saveStore(this.store);
          const sig2Est = estimateTgtPoints(sig2);
          this.emitEvent({
            type: "NEW_SIGNAL",
            signal: sig2,
            alertTitle: `[Rahul's Ind 2] ${sig2.callPut} \u2022 ${sig2.scriptName} (${sig2.strikeLabel})`,
            alertMessage: `Entry \u20B9${sig2.entry} | TGT Pts +${sig2Est.expectedPts} | T1 \u20B9${sig2.target1} | T2 \u20B9${sig2.target2} | SL \u20B9${sig2.sl} | Chance ${sig2.chancePct}%`
          });
          if (!firstCreated) firstCreated = sig2;
        } else if (!dup2) {
          this.lastSignalBarByScript.set(scriptId, lastBar.time);
          console.log(`[DEDUP] Blocked duplicate Rahul's Ind 2 signal: ${normalizeSignalDedupKey(sig2)}`);
        }
      }
    }
    return firstCreated;
  }
  evaluateBarsForSignal(script, bars, settings, nowMs, isHistoricalScan) {
    if (bars.length < 25) return null;
    const curBar = bars[bars.length - 1];
    const prevBar = bars[bars.length - 2];
    const atmStrike = this.market.getAtmStrike(
      curBar.close,
      script,
      void 0,
      script.segment === "STOCK" ? settings.stocks.strikeSelection : "ATM"
    );
    const optBarsCe = this.market.synthesizeOptionBars(bars, atmStrike, "CE", script);
    const ceAnalysis = analyzeScriptIndicators(script, bars, optBarsCe, settings);
    const snap = ceAnalysis.snapshot;
    let side = null;
    if (snap.superTrendDir === 1 && snap.ema9 > snap.ema21) {
      side = "CE";
    } else if (snap.superTrendDir === -1 && snap.ema9 < snap.ema21) {
      side = "PE";
    }
    if (!side) return null;
    const strike = script.segment === "STOCK" ? this.market.getAtmStrike(curBar.close, script, side, settings.stocks.strikeSelection) : atmStrike;
    const optBars = side === "CE" && strike === atmStrike ? optBarsCe : this.market.synthesizeOptionBars(bars, strike, side, script);
    const { snapshot, series } = analyzeScriptIndicators(script, bars, optBars, settings);
    const curOptBar = optBars[optBars.length - 1];
    const curOptVwap = series.optionVwap[series.optionVwap.length - 1]?.value ?? curOptBar.close;
    const optTr = optBars.map(
      (b, i) => i === 0 ? b.high - b.low : Math.max(
        b.high - b.low,
        Math.abs(b.high - optBars[i - 1].close),
        Math.abs(b.low - optBars[i - 1].close)
      )
    );
    const atrPeriod = script.segment === "INDEX" ? settings.indices.atrLength : script.segment === "MCX" ? settings.mcx.atrLength : settings.stocks.atrLength;
    let optAtr = optTr[0] || 5;
    for (let i = 1; i < optTr.length; i++) {
      if (i < atrPeriod) {
        optAtr = (optAtr * i + optTr[i]) / (i + 1);
      } else {
        optAtr = (optAtr * (atrPeriod - 1) + optTr[i]) / atrPeriod;
      }
    }
    optAtr = Math.max(script.segment === "MCX" ? 22 : script.id === "NIFTY50" ? 10 : 5, optAtr);
    const checklist = [];
    const reasons = [];
    let score = 0;
    if (script.segment === "INDEX") {
      const cfg = settings.indices;
      const trendOk = side === "CE" ? curBar.close > snapshot.vwap && curBar.close > snapshot.pivots.tc : curBar.close < snapshot.vwap && curBar.close < snapshot.pivots.bc;
      checklist.push({
        label: `Trend (${snapshot.vwapLabel} + CPR ${side === "CE" ? "TC" : "BC"})`,
        labelGu: `\u0A9F\u0ACD\u0AB0\u0AC7\u0AA8\u0ACD\u0AA1 (${snapshot.vwapLabel} \u0A85\u0AA8\u0AC7 CPR ${side === "CE" ? "TC \u0A89\u0AAA\u0AB0" : "BC \u0AA8\u0AC0\u0A9A\u0AC7"})`,
        passed: trendOk,
        detail: `${curBar.close.toFixed(1)} vs ${snapshot.vwapLabel} ${snapshot.vwap.toFixed(1)} / CPR ${side === "CE" ? snapshot.pivots.tc.toFixed(1) : snapshot.pivots.bc.toFixed(1)}`
      });
      if (!trendOk) return null;
      score += 24;
      const stEmaOk = side === "CE" ? snapshot.superTrendDir === 1 && snapshot.ema9 > snapshot.ema21 : snapshot.superTrendDir === -1 && snapshot.ema9 < snapshot.ema21;
      const triggerOk = side === "CE" ? curBar.close > prevBar.high || curBar.high > prevBar.high : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!stEmaOk || !triggerOk) return null;
      if (cfg.enableFirst3CandleRetestGuard && snapshot.first3LargeCandleWait) return null;
      score += 20;
      const adxOk = snapshot.adx > cfg.adxThreshold && (!cfg.adxMustRise || snapshot.adxRising || isHistoricalScan);
      const rsiOk = side === "CE" ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (ADX>${cfg.adxThreshold} & RSI ${side === "CE" ? `>${cfg.rsiCeMin}` : `<${cfg.rsiPeMax}`})`,
        labelGu: `\u0AAE\u0ACB\u0AAE\u0AC7\u0AA8\u0ACD\u0A9F\u0AAE (ADX ${snapshot.adx.toFixed(1)} & RSI ${snapshot.rsi.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += rsiOk ? 20 : 10;
      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: "Option Chart > Option VWAP",
        labelGu: "\u0A93\u0AAA\u0ACD\u0AB6\u0AA8 \u0AAA\u0ACD\u0AB0\u0AC0\u0AAE\u0ABF\u0AAF\u0AAE \u0AA4\u0AC7\u0AA8\u0ABE VWAP \u0AA8\u0AC0 \u0A89\u0AAA\u0AB0",
        passed: optVwapOk,
        detail: `Opt \u20B9${curOptBar.close.toFixed(1)} vs VWAP \u20B9${curOptVwap.toFixed(1)}`
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 16;
      const roundStep = script.roundNumberStep ?? cfg.roundNumberStep;
      const nextRound = side === "CE" ? Math.ceil(curBar.close / roundStep) * roundStep : Math.floor(curBar.close / roundStep) * roundStep;
      const distToRound = Math.abs(nextRound - curBar.close);
      const hasRoom = !cfg.enableRoundNumberCheck || distToRound > 0.35 * snapshot.atr;
      checklist.push({
        label: "Room to Move (CPR / PDH-PDL / Round Level)",
        labelGu: "\u0A9C\u0A97\u0ACD\u0AAF\u0ABE (CPR / PDH-PDL / 500 \u0AB0\u0ABE\u0A89\u0AA8\u0ACD\u0AA1 \u0AB2\u0AC7\u0AB5\u0AB2)",
        passed: hasRoom,
        detail: `Next Round ${nextRound} (${distToRound.toFixed(0)} pts away)`
      });
      if (hasRoom) score += 10;
      if (script.id === "NIFTY50" || script.id === "BANKNIFTY") {
        const b = this.computeBreadth().find((x) => x.indexId === script.id);
        const aligned = !b || side === "CE" && b.bias !== "BEARISH" || side === "PE" && b.bias !== "BULLISH";
        if (cfg.enableHeavyweightBreadthFilter && !aligned && !isHistoricalScan) return null;
        if (aligned) score += 10;
        reasons.push(
          `Breadth: ${b ? `${b.bullishCount}/${b.total} Bullish` : "Synced"}`
        );
      } else {
        score += 10;
      }
      checklist.push({
        label: `Risk-Reward \u2265 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `\u0AB0\u0ABF\u0AB8\u0ACD\u0A95-\u0AB0\u0ABF\u0AB5\u0ACB\u0AB0\u0ACD\u0AA1 \u2265 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`
      });
    } else if (script.segment === "MCX") {
      const cfg = settings.mcx;
      const trendOk = side === "CE" ? curBar.close > snapshot.vwap && curBar.close > snapshot.pivots.tc : curBar.close < snapshot.vwap && curBar.close < snapshot.pivots.bc;
      checklist.push({
        label: `Trend (Session VWAP + CPR ${side === "CE" ? "TC" : "BC"})`,
        labelGu: `\u0A9F\u0ACD\u0AB0\u0AC7\u0AA8\u0ACD\u0AA1 (VWAP \u0A85\u0AA8\u0AC7 CPR ${side === "CE" ? "TC \u0A89\u0AAA\u0AB0" : "BC \u0AA8\u0AC0\u0A9A\u0AC7"})`,
        passed: trendOk,
        detail: `${curBar.close.toFixed(0)} vs VWAP ${snapshot.vwap.toFixed(0)}`
      });
      if (!trendOk) return null;
      score += 25;
      const triggerOk = side === "CE" ? curBar.close > prevBar.high || curBar.high > prevBar.high : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!triggerOk) return null;
      score += 20;
      const adxOk = snapshot.adx > cfg.adxThreshold;
      const rsiOk = side === "CE" ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (ADX>${cfg.adxThreshold} & RSI ${side === "CE" ? `>${cfg.rsiCeMin}` : `<${cfg.rsiPeMax}`})`,
        labelGu: `\u0AAE\u0ACB\u0AAE\u0AC7\u0AA8\u0ACD\u0A9F\u0AAE (ADX ${snapshot.adx.toFixed(1)} & RSI ${snapshot.rsi.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += rsiOk ? 20 : 12;
      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: "Option Chart > Option VWAP",
        labelGu: "\u0A93\u0AAA\u0ACD\u0AB6\u0AA8 \u0AAA\u0ACD\u0AB0\u0AC0\u0AAE\u0ABF\u0AAF\u0AAE \u0AA4\u0AC7\u0AA8\u0ABE VWAP \u0AA8\u0AC0 \u0A89\u0AAA\u0AB0",
        passed: optVwapOk,
        detail: `Opt \u20B9${curOptBar.close.toFixed(1)} vs VWAP \u20B9${curOptVwap.toFixed(1)}`
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 15;
      const mcxSess = this.computeMcxStatus(nowMs);
      const roomOk = !mcxSess.isUsDataAlertActive;
      checklist.push({
        label: mcxSess.isPrimeHours ? "MCX Prime Session (5:30\u201310:30 PM)" : "Session & US Data Safe Window",
        labelGu: mcxSess.isPrimeHours ? "MCX \u0AAA\u0ACD\u0AB0\u0ABE\u0A87\u0AAE \u0AB8\u0AC7\u0AB6\u0AA8 (5:30\u201310:30 PM)" : "US \u0AA1\u0AC7\u0A9F\u0ABE \u0A8F\u0AB2\u0AB0\u0ACD\u0A9F \u0AB8\u0AC7\u0AAB \u0AB5\u0ABF\u0AA8\u0ACD\u0AA1\u0ACB",
        passed: roomOk,
        detail: mcxSess.isPrimeHours ? "High COMEX Momentum" : "Standard Session"
      });
      score += mcxSess.isPrimeHours ? 20 : 12;
      checklist.push({
        label: `Risk-Reward \u2265 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `\u0AB0\u0ABF\u0AB8\u0ACD\u0A95-\u0AB0\u0ABF\u0AB5\u0ACB\u0AB0\u0ACD\u0AA1 \u2265 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`
      });
    } else {
      const cfg = settings.stocks;
      const orbPass = snapshot.orbHigh !== null && snapshot.orbLow !== null ? side === "CE" ? curBar.close > snapshot.orbHigh : curBar.close < snapshot.orbLow : true;
      const vwapPass = side === "CE" ? curBar.close > snapshot.vwap : curBar.close < snapshot.vwap;
      const pdPass = !cfg.requirePdhPdlBreakout || (side === "CE" ? curBar.close > snapshot.pivots.pdh : curBar.close < snapshot.pivots.pdl);
      checklist.push({
        label: "Trend (15m ORB + VWAP + PDH/PDL)",
        labelGu: "\u0A9F\u0ACD\u0AB0\u0AC7\u0AA8\u0ACD\u0AA1 (15m ORB + VWAP + PDH/PDL)",
        passed: orbPass && vwapPass && pdPass,
        detail: `Close ${curBar.close.toFixed(1)} | ORB ${snapshot.orbHigh?.toFixed(1) ?? "-"}/${snapshot.orbLow?.toFixed(1) ?? "-"}`
      });
      if (!orbPass || !vwapPass || !pdPass) return null;
      score += 24;
      const rvolOk = snapshot.rvol >= cfg.minRvol;
      const triggerOk = side === "CE" ? curBar.close > prevBar.high || curBar.high > prevBar.high : curBar.close < prevBar.low || curBar.low < prevBar.low;
      if (!rvolOk && !isHistoricalScan) return null;
      if (!triggerOk) return null;
      score += rvolOk ? 20 : 10;
      const adxOk = snapshot.adx > cfg.adxThreshold;
      const rsiOk = side === "CE" ? snapshot.rsi >= cfg.rsiCeMin : snapshot.rsi <= cfg.rsiPeMax;
      checklist.push({
        label: `Momentum (RVOL ${snapshot.rvol.toFixed(1)}x, ADX>${cfg.adxThreshold}, RSI)`,
        labelGu: `\u0AAE\u0ACB\u0AAE\u0AC7\u0AA8\u0ACD\u0A9F\u0AAE (RVOL ${snapshot.rvol.toFixed(1)}x, ADX ${snapshot.adx.toFixed(1)})`,
        passed: adxOk && rsiOk,
        detail: `RVOL ${snapshot.rvol.toFixed(2)}x | ADX ${snapshot.adx.toFixed(1)} | RSI ${snapshot.rsi.toFixed(1)}`
      });
      if (!adxOk) return null;
      if (!rsiOk && !isHistoricalScan) return null;
      score += 20;
      const optVwapOk = curOptBar.close >= curOptVwap;
      checklist.push({
        label: "Option Chart > Option VWAP",
        labelGu: "\u0A93\u0AAA\u0ACD\u0AB6\u0AA8 \u0AAA\u0ACD\u0AB0\u0AC0\u0AAE\u0ABF\u0AAF\u0AAE \u0AA4\u0AC7\u0AA8\u0ABE VWAP \u0AA8\u0AC0 \u0A89\u0AAA\u0AB0",
        passed: optVwapOk,
        detail: `Opt \u20B9${curOptBar.close.toFixed(1)} vs VWAP \u20B9${curOptVwap.toFixed(1)}`
      });
      if (cfg.enableOptionVwapFilter && !optVwapOk) return null;
      if (optVwapOk) score += 16;
      checklist.push({
        label: "Room to Move (No Immediate Pivot Block)",
        labelGu: "\u0A9C\u0A97\u0ACD\u0AAF\u0ABE (Pivot / PDH-PDL \u0AAC\u0ACD\u0AB0\u0AC7\u0A95\u0A86\u0A89\u0A9F)",
        passed: true,
        detail: `R1 ${snapshot.pivots.r1.toFixed(1)} / S1 ${snapshot.pivots.s1.toFixed(1)}`
      });
      score += 10;
      checklist.push({
        label: `Risk-Reward \u2265 1:${cfg.tgt1AtrMultiplier} (ATR ${optAtr.toFixed(1)})`,
        labelGu: `\u0AB0\u0ABF\u0AB8\u0ACD\u0A95-\u0AB0\u0ABF\u0AB5\u0ACB\u0AB0\u0ACD\u0AA1 \u2265 1:${cfg.tgt1AtrMultiplier}`,
        passed: true,
        detail: `SL 1x ATR | T1 ${cfg.tgt1AtrMultiplier}x | T2 ${cfg.tgt2AtrMultiplier}x`
      });
      score += 10;
    }
    const chancePct = Math.min(97, Math.max(60, Math.round(score)));
    if (chancePct < settings.execution.minChanceThreshold) return null;
    const mults = script.segment === "INDEX" ? {
      sl: settings.indices.slAtrMultiplier,
      t1: settings.indices.tgt1AtrMultiplier,
      t2: settings.indices.tgt2AtrMultiplier
    } : script.segment === "MCX" ? {
      sl: settings.mcx.slAtrMultiplier,
      t1: settings.mcx.tgt1AtrMultiplier,
      t2: settings.mcx.tgt2AtrMultiplier
    } : {
      sl: settings.stocks.slAtrMultiplier,
      t1: settings.stocks.tgt1AtrMultiplier,
      t2: settings.stocks.tgt2AtrMultiplier
    };
    const entry = this.roundOpt(curOptBar.close, script);
    const sl = this.roundOpt(Math.max(1, entry - mults.sl * optAtr), script);
    const target1 = this.roundOpt(entry + mults.t1 * optAtr, script);
    const target2 = this.roundOpt(entry + mults.t2 * optAtr, script);
    const ist = getIstParts(nowMs);
    const officialOptExp = this.market.getOfficialOptionExpiry(script.id);
    const expiryInfo = computeExpiryForScript(
      script,
      nowMs,
      settings.stocks.expiryRollDaysBefore,
      {
        overrideExpDate: officialOptExp,
        forceMonthly: script.segment === "INDEX" && script.expiryType === "WEEKLY" && ist.minutesOfDay >= 14 * 60 + 45 && snapshot.adx >= 28
      }
    );
    const expLabelText = expiryInfo.expiryKind === "NEXT MONTH" ? `${expiryInfo.expDate} (Next-Month Roll)` : expiryInfo.expDate;
    const sig = {
      id: `SIG-${script.id}-${side}-${curBar.time}`,
      date: ist.ddMmYyyy,
      time: ist.time12,
      signalType: "Rahul's Ind 2",
      createdAt: nowMs,
      segment: script.segment,
      callPut: side,
      scriptId: script.id,
      scriptName: script.displayName,
      expDate: expiryInfo.expDate,
      expiryKind: expiryInfo.expiryKind,
      isTodayExpiry: expiryInfo.isTodayExpiry,
      isNextMonthRoll: expiryInfo.isNextMonthRoll,
      suggestion: `${expLabelText} \u2022 Indicators 100% Aligned`,
      suggestionDetailGu: `${expLabelText} \u2014 \u0AA4\u0AAE\u0ABE\u0AAE \u0A87\u0AA8\u0ACD\u0AA1\u0AC0\u0A95\u0AC7\u0A9F\u0AB0\u0ACD\u0AB8 100% \u0AB8\u0A82\u0AAE\u0AA4 \u0A9B\u0AC7`,
      strikePrice: strike,
      strikeLabel: `${strike} ${side}`,
      lotSize: script.lotSize,
      pinned: false,
      entry,
      liveRate: entry,
      pnl: 0,
      target1,
      target2,
      sl,
      initialSl: sl,
      t1Hit: false,
      result: "OPEN",
      chancePct,
      underlyingEntryPrice: curBar.close,
      underlyingLivePrice: curBar.close,
      entryCandleTime: curBar.time,
      entryCandlePrice: curBar.close,
      optionAtr: Math.round(optAtr * 10) / 10,
      optionVwapAtEntry: Math.round(curOptVwap * 10) / 10,
      checklist,
      reasons
    };
    const tgtEst = estimateTgtPoints(sig);
    const hasMinProfit = meetsMinProfitPotential(sig, MIN_IND2_TGT_POINTS);
    checklist.push({
      label: `Min Profit Potential \u2265 ${MIN_IND2_TGT_POINTS} pts (Est. +${tgtEst.expectedPts})`,
      labelGu: `\u0A93\u0A9B\u0ABE\u0AAE\u0ABE\u0A82 \u0A93\u0A9B\u0ACB ${MIN_IND2_TGT_POINTS} \u0AAA\u0ACB\u0A87\u0AA8\u0ACD\u0A9F \u0AAA\u0ACD\u0AB0\u0ACB\u0AAB\u0ABF\u0A9F (\u0A85\u0A82\u0AA6\u0ABE\u0A9C +${tgtEst.expectedPts})`,
      passed: hasMinProfit,
      detail: `TGT Pts +${tgtEst.expectedPts} | T1 +${tgtEst.t1Pts} | T2 +${tgtEst.t2Pts}`
    });
    if (!hasMinProfit) {
      return null;
    }
    return sig;
  }
  tickOpenSignals(nowMs = Date.now()) {
    const settings = this.getSettings();
    const stillOpen = [];
    const newlyClosed = [];
    for (const sig of this.store.openSignals) {
      const state = this.market.getState(sig.scriptId);
      if (!state || !this.market.isMarketOpen(state.script, nowMs)) {
        stillOpen.push(sig);
        continue;
      }
      const liveRate = this.market.computeOptionPrice(
        state.price,
        sig.strikePrice,
        sig.callPut,
        state.script,
        nowMs
      );
      sig.liveRate = liveRate;
      sig.underlyingLivePrice = state.price;
      const latestBar = state.bars[state.bars.length - 1];
      sig.pnl = Math.round((liveRate - sig.entry) * sig.lotSize);
      const prevSuggestion = sig.suggestion;
      this.updateDynamicSuggestion(sig, state.bars, settings, nowMs);
      if (sig.suggestion !== prevSuggestion && (sig.suggestion.includes("Exit") || sig.suggestion.includes("Hold ") || sig.suggestion.includes("Increase") || sig.suggestion.includes("Decrease"))) {
        this.recordMassageFromSignal("SUGGESTION_UPDATE", sig, nowMs, true);
      }
      if (liveRate <= sig.sl) {
        sig.result = "SL Hit";
        sig.liveRate = sig.sl;
        sig.pnl = Math.round((sig.sl - sig.entry) * sig.lotSize);
        sig.closedAt = nowMs;
        sig.slHitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1e3);
        sig.slHitCandlePrice = state.price;
        sig.exitCandleTime = sig.slHitCandleTime;
        sig.exitCandlePrice = state.price;
        sig.suggestion = "SL Hit \u2022 Moved to Contract Over";
        newlyClosed.push(sig);
        continue;
      }
      if (!sig.t1Hit && liveRate >= sig.target1) {
        sig.t1Hit = true;
        sig.t1HitAt = nowMs;
        sig.t1HitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1e3);
        sig.t1HitCandlePrice = state.price;
        sig.trailingSl = sig.entry;
        sig.suggestion = `Tgt-1 Hit \u2022 Hold for Target-2 (\u20B9${sig.target2})`;
        this.recordMassageFromSignal("TARGET_HIT", sig, nowMs, true);
        saveStore(this.store);
        this.emitEvent({
          type: "SIGNAL_UPDATED",
          signal: sig,
          alertTitle: `Target 1 Achieved \u2022 ${sig.scriptName} ${sig.strikeLabel}`,
          alertMessage: `T1 \u20B9${sig.target1} hit! Hold for Target-2 \u20B9${sig.target2}`
        });
      }
      if (liveRate >= sig.target2) {
        sig.result = "Tgt -2 Achieve";
        sig.liveRate = sig.target2;
        sig.pnl = Math.round((sig.target2 - sig.entry) * sig.lotSize);
        sig.closedAt = nowMs;
        sig.t2HitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1e3);
        sig.t2HitCandlePrice = state.price;
        sig.exitCandleTime = sig.t2HitCandleTime;
        sig.exitCandlePrice = state.price;
        sig.suggestion = "Tgt-2 Achieved \u2022 Full Trend Captured";
        newlyClosed.push(sig);
        continue;
      }
      stillOpen.push(sig);
    }
    if (newlyClosed.length > 0) {
      this.store.openSignals = stillOpen;
      for (const closed of newlyClosed) {
        this.store.contractOverSignals.unshift(closed);
        recordClosedSignalInLifetime(closed);
        this.recordMassageFromSignal(
          closed.result === "SL Hit" ? "SL_HIT" : "TARGET_HIT",
          closed,
          nowMs,
          true
        );
        this.emitEvent({
          type: "SIGNAL_CLOSED",
          signal: closed,
          alertTitle: `${closed.result} \u2022 ${closed.scriptName} ${closed.strikeLabel}`,
          alertMessage: `P/L: ${closed.pnl >= 0 ? "+" : ""}\u20B9${closed.pnl.toLocaleString(
            "en-IN"
          )} | Moved to CONTRACT OVER`
        });
      }
      deduplicateStoreSignals(this.store);
      saveStore(this.store);
    }
  }
  updateDynamicSuggestion(sig, bars, settings, nowMs) {
    const state = this.market.getState(sig.scriptId);
    if (!state || bars.length < 25) return;
    const optBars = this.market.synthesizeOptionBars(
      bars,
      sig.strikePrice,
      sig.callPut,
      state.script
    );
    const { snapshot } = analyzeScriptIndicators(state.script, bars, optBars, settings);
    const curPrice = state.price;
    const ist = getIstParts(nowMs);
    const isBull = sig.callPut === "CE";
    const reversed = isBull ? snapshot.superTrendDir === -1 && curPrice < snapshot.vwap && snapshot.ema9 < snapshot.ema21 : snapshot.superTrendDir === 1 && curPrice > snapshot.vwap && snapshot.ema9 > snapshot.ema21;
    if (reversed && !sig.t1Hit) {
      sig.suggestion = "Exit (VWAP & SuperTrend Reversed)";
      sig.chancePct = Math.max(22, sig.chancePct - 18);
      return;
    }
    if (sig.t1Hit) {
      const curTrail = sig.trailingSl ?? sig.entry;
      const midTrail = this.roundOpt((sig.entry + sig.liveRate) * 0.5, state.script);
      if (sig.liveRate > sig.entry + sig.optionAtr * 1.9 && midTrail > curTrail) {
        sig.trailingSl = midTrail;
      }
      sig.suggestion = `Tgt-1 Hit \u2022 Hold for Target-2 (\u20B9${sig.target2})`;
      return;
    }
    const gainPct = (sig.liveRate - sig.entry) / Math.max(1, sig.entry) * 100;
    if (snapshot.adx > 34 && gainPct > 12) {
      const extraPts = Math.round(sig.optionAtr * 0.75);
      sig.suggestion = `Strong Momentum \u2022 Increase Target (+${extraPts} pts)`;
      sig.chancePct = Math.min(96, Math.max(sig.chancePct, 86));
      return;
    }
    if (sig.segment === "INDEX") {
      const step = state.script.roundNumberStep ?? settings.indices.roundNumberStep;
      const nearestRound = Math.round(curPrice / step) * step;
      if (Math.abs(curPrice - nearestRound) < 0.35 * snapshot.atr) {
        const trimPts = Math.max(5, Math.round(sig.optionAtr * 0.35));
        sig.suggestion = `Near ${nearestRound} Round Level \u2022 Decrease Target (-${trimPts} pts)`;
        return;
      }
    }
    const mildPullback = isBull ? curPrice < snapshot.ema9 && curPrice > snapshot.vwap : curPrice > snapshot.ema9 && curPrice < snapshot.vwap;
    if (mildPullback && sig.liveRate < sig.entry * 0.96) {
      const tightenPts = Math.max(3, Math.round(sig.optionAtr * 0.25));
      sig.suggestion = `Pullback Watch \u2022 Decrease Stop Loss (-${tightenPts} pts Tighten)`;
      return;
    }
    const expiry = computeExpiryForScript(
      state.script,
      nowMs,
      settings.stocks.expiryRollDaysBefore,
      { overrideExpDate: this.market.getOfficialOptionExpiry(state.script.id) }
    );
    const lateSession = sig.segment === "MCX" ? ist.minutesOfDay >= 21 * 60 + 45 : ist.minutesOfDay >= 14 * 60 + 50;
    if (lateSession && expiry.daysToExpiry >= 3 && gainPct > 5 && snapshot.adx >= 25) {
      const holdDays = expiry.daysToExpiry >= 7 ? 3 : expiry.daysToExpiry >= 5 ? 2 : 1;
      sig.holdingDaysSuggested = holdDays;
      sig.suggestion = `${sig.expDate} \u2022 Strong Trend Hold ${holdDays} Day`;
      return;
    }
    const expTag = sig.expiryKind === "NEXT MONTH" ? `${sig.expDate} (Next-Month Roll)` : sig.expDate;
    sig.suggestion = sig.signalType === "Rahul's Ind 1" ? `${expTag} \u2022 AI DIGITAL Squeeze Release` : `${expTag} \u2022 Indicators 100% Aligned`;
  }
  recordMassageFromSignal(kind, sig, nowMs, broadcast) {
    const ist = getIstParts(nowMs);
    const todayKey = getIstParts(Date.now()).dateKey;
    if (ist.dateKey !== todayKey) return;
    const settings = this.getSettings();
    if (settings.execution.feedMode !== "ACTIVE_SIMULATOR" && kind === "NEW_SIGNAL" && !isAllSignalsWindowOpen(nowMs).allowed) {
      return;
    }
    if (kind === "NEW_SIGNAL") {
      const sigKey = normalizeSignalDedupKey(sig);
      const dupMsg = this.store.massages.some(
        (m) => m.kind === "NEW_SIGNAL" && m.signalSnapshot && normalizeSignalDedupKey(m.signalSnapshot) === sigKey
      );
      if (dupMsg) return;
    }
    const expTag = sig.expiryKind === "NEXT MONTH" ? `${sig.expDate} (Next-Month)` : sig.expDate;
    const title = kind === "NEW_SIGNAL" ? `[${sig.signalType}] NEW ${sig.callPut} \u2022 ${sig.scriptName} (${sig.strikeLabel})` : kind === "TARGET_HIT" ? `[${sig.signalType}] ${sig.result.toUpperCase()} \u2022 ${sig.scriptName} (${sig.strikeLabel})` : kind === "SL_HIT" ? `[${sig.signalType}] SL HIT \u2022 ${sig.scriptName} (${sig.strikeLabel})` : `[${sig.signalType}] UPDATE \u2022 ${sig.scriptName} (${sig.strikeLabel})`;
    const fullMessage = `[${sig.signalType}] ${sig.callPut} ${sig.scriptName} | ${expTag} | Strike: ${sig.strikeLabel} | Lot: ${sig.lotSize} | Entry: \u20B9${sig.entry} | Target-1: \u20B9${sig.target1} | Target-2: \u20B9${sig.target2} | SL: \u20B9${sig.sl} | Chance: ${sig.chancePct}% | Suggestion: ${sig.suggestion}`;
    const entry = {
      id: `MSG-${crypto3.randomUUID().slice(0, 8)}`,
      istDateKey: ist.dateKey,
      date: ist.ddMmYyyy,
      time: ist.time12,
      signalType: sig.signalType,
      createdAt: nowMs,
      kind,
      scriptId: sig.scriptId,
      scriptName: sig.scriptName,
      segment: sig.segment,
      callPut: sig.callPut,
      expDate: sig.expDate,
      expiryKind: sig.expiryKind,
      strikeLabel: sig.strikeLabel,
      title,
      fullMessage,
      signalSnapshot: structuredClone(sig)
    };
    this.store.massages.unshift(entry);
    this.store.massages = this.store.massages.slice(0, 200);
    if (broadcast) {
      saveStore(this.store);
      this.emitEvent({ type: "NEW_MASSAGE", massage: entry });
    }
  }
  togglePin(signalId) {
    const found = this.store.openSignals.find((s) => s.id === signalId);
    if (!found) return null;
    found.pinned = !found.pinned;
    saveStore(this.store);
    this.emitEvent({ type: "SIGNAL_UPDATED", signal: found });
    return found;
  }
  manualCloseSignal(signalId, _outcome) {
    const found = this.store.openSignals.find((s) => s.id === signalId);
    if (!found) return null;
    if (found.liveRate < found.target2 && found.liveRate > found.sl) {
      return null;
    }
    const idx = this.store.openSignals.findIndex((s) => s.id === signalId);
    if (idx === -1) return null;
    const sig = this.store.openSignals[idx];
    const nowMs = Date.now();
    const state = this.market.getState(sig.scriptId);
    const latestBar = state?.bars[state.bars.length - 1];
    sig.closedAt = nowMs;
    sig.exitCandleTime = latestBar?.time ?? Math.floor(nowMs / 1e3);
    sig.exitCandlePrice = state?.price ?? sig.underlyingLivePrice;
    if (sig.liveRate >= sig.target2) {
      sig.result = "Tgt -2 Achieve";
      sig.liveRate = sig.target2;
      sig.pnl = Math.round((sig.target2 - sig.entry) * sig.lotSize);
      sig.t2HitCandleTime = sig.exitCandleTime;
      sig.t2HitCandlePrice = sig.exitCandlePrice;
      sig.suggestion = "Tgt-2 Achieved \u2022 Full Trend Captured";
    } else {
      sig.result = "SL Hit";
      sig.liveRate = sig.sl;
      sig.pnl = Math.round((sig.sl - sig.entry) * sig.lotSize);
      sig.slHitCandleTime = sig.exitCandleTime;
      sig.slHitCandlePrice = sig.exitCandlePrice;
      sig.suggestion = "SL Hit \u2022 Closed";
    }
    this.store.openSignals.splice(idx, 1);
    this.store.contractOverSignals.unshift(sig);
    recordClosedSignalInLifetime(sig);
    this.recordMassageFromSignal(
      sig.result === "SL Hit" ? "SL_HIT" : "TARGET_HIT",
      sig,
      nowMs,
      true
    );
    saveStore(this.store);
    this.emitEvent({
      type: "SIGNAL_CLOSED",
      signal: sig,
      alertTitle: `${sig.result} \u2022 ${sig.scriptName}`,
      alertMessage: `Closed at \u20B9${sig.liveRate} (P/L \u20B9${sig.pnl})`
    });
    return sig;
  }
  getSortedOpenSignals() {
    return sortTipsSignals(this.store.openSignals.filter(isOpenForTipsTab));
  }
  computeBreadth() {
    const settings = this.getSettings();
    const groups = ["NIFTY50", "BANKNIFTY"];
    return groups.map((indexId) => {
      const members = settings.scripts.filter(
        (s) => s.isHeavyweightFor?.includes(indexId)
      );
      let bullishCount = 0;
      let bearishCount = 0;
      const stocks = members.map((m) => {
        const st = this.market.getState(m.id);
        if (!st || st.bars.length === 0) {
          return { id: m.id, price: 0, changePct: 0, aboveVwap: true };
        }
        const optBars = this.market.synthesizeOptionBars(st.bars, st.price, "CE", m);
        const { snapshot } = analyzeScriptIndicators(m, st.bars, optBars, settings);
        const changePct = st.prevClose > 0 ? (st.price - st.prevClose) / st.prevClose * 100 : 0;
        const aboveVwap = st.price >= snapshot.vwap;
        if (changePct >= 0 && aboveVwap) bullishCount += 1;
        else if (changePct < 0 && !aboveVwap) bearishCount += 1;
        return {
          id: m.id,
          price: st.price,
          changePct: Math.round(changePct * 100) / 100,
          aboveVwap
        };
      });
      const bias = bullishCount >= Math.ceil(members.length * 0.65) ? "BULLISH" : bearishCount >= Math.ceil(members.length * 0.65) ? "BEARISH" : "MIXED";
      return {
        indexId,
        bullishCount,
        bearishCount,
        total: members.length,
        bias,
        stocks
      };
    });
  }
  computeMcxStatus(nowMs = Date.now()) {
    const cfg = this.getSettings().mcx;
    const ist = getIstParts(nowMs);
    const parseHHMM = (s) => {
      const [h, m] = s.split(":").map(Number);
      return (h || 0) * 60 + (m || 0);
    };
    const startMin = parseHHMM(cfg.primeHoursStart);
    const endMin = parseHHMM(cfg.primeHoursEnd);
    const isPrimeHours = ist.minutesOfDay >= startMin && ist.minutesOfDay <= endMin;
    const isLowVolumeHours = ist.minutesOfDay >= 9 * 60 && ist.minutesOfDay < 16 * 60 + 30;
    let isUsDataAlertActive = false;
    let usDataAlertMessage = null;
    let nextUsDataTime = null;
    for (const tStr of cfg.usDataAlertTimes) {
      const targetMin = parseHHMM(tStr);
      const diff = targetMin - ist.minutesOfDay;
      if (diff >= -2 && diff <= cfg.usDataBlockMinutesBefore) {
        isUsDataAlertActive = true;
        usDataAlertMessage = `US Data Alert (${tStr} IST): Avoid new MCX trades ${cfg.usDataBlockMinutesBefore}m prior to CPI/NFP/Fed volatility spike`;
      }
      if (diff > 0 && (!nextUsDataTime || diff < parseHHMM(nextUsDataTime) - ist.minutesOfDay)) {
        nextUsDataTime = tStr;
      }
    }
    return {
      isPrimeHours,
      isLowVolumeHours,
      isUsDataAlertActive,
      usDataAlertMessage,
      nextUsDataTime
    };
  }
  getTickerQuotes(nowMs = Date.now()) {
    const settings = this.getSettings();
    const quotes = [];
    for (const script of settings.scripts) {
      if (!script.enabled) continue;
      const st = this.market.getState(script.id);
      if (!st || st.bars.length === 0) continue;
      const atmStrike = this.market.getAtmStrike(st.price, script);
      const atmCePrice = this.market.computeOptionPrice(st.price, atmStrike, "CE", script, nowMs);
      const atmPePrice = this.market.computeOptionPrice(st.price, atmStrike, "PE", script, nowMs);
      const optBars = this.market.synthesizeOptionBars(st.bars, atmStrike, "CE", script);
      const { snapshot } = analyzeScriptIndicators(script, st.bars, optBars, settings);
      const exp = computeExpiryForScript(
        script,
        nowMs,
        settings.stocks.expiryRollDaysBefore,
        { overrideExpDate: this.market.getOfficialOptionExpiry(script.id) }
      );
      const change = st.price - st.prevClose;
      const changePct = st.prevClose > 0 ? change / st.prevClose * 100 : 0;
      quotes.push({
        id: script.id,
        displayName: script.displayName,
        segment: script.segment,
        isTopIndex: Boolean(script.isTopIndex),
        price: st.price,
        prevClose: st.prevClose,
        change: Math.round(change * 100) / 100,
        changePct: Math.round(changePct * 100) / 100,
        atmStrike,
        atmCePrice,
        atmPePrice,
        superTrendDir: snapshot.superTrendDir,
        adx: Math.round(snapshot.adx * 10) / 10,
        rsi: Math.round(snapshot.rsi * 10) / 10,
        vwap: Math.round(snapshot.vwap * 100) / 100,
        vwapLabel: snapshot.vwapLabel,
        dayHigh: st.dayHigh,
        dayLow: st.dayLow,
        isTodayExpiry: exp.isTodayExpiry,
        expDate: exp.expDate,
        expiryKind: exp.expiryKind,
        isMarketOpen: this.market.isMarketOpen(script, nowMs),
        lastUpdateMs: nowMs,
        currency: script.currency ?? "INR",
        isReferenceOnly: Boolean(script.isReferenceOnly),
        quoteUnit: script.quoteUnit,
        usdInr: script.segment === "COMEX" ? Math.round(this.market.getUsdInr() * 100) / 100 : void 0,
        sourceTag: this.market.getSourceTag(script)
      });
    }
    return quotes;
  }
  getChartSeriesForScript(scriptId, strike, side = "CE") {
    const st = this.market.getState(scriptId);
    if (!st) return null;
    const settings = this.getSettings();
    const chosenStrike = strike ?? this.market.getAtmStrike(st.price, st.script);
    const optBars = this.market.synthesizeOptionBars(st.bars, chosenStrike, side, st.script);
    const { series } = analyzeScriptIndicators(st.script, st.bars, optBars, settings);
    return series;
  }
  getAccuracy() {
    return computeAccuracyMetrics(this.store);
  }
  getAccuracyByType(signalType) {
    return computeAccuracyMetricsByType(this.store, signalType);
  }
  getDashboardSnapshot(nowMs = Date.now()) {
    deduplicateStoreSignals(this.store);
    purgeExpiredContractOver(
      this.store,
      this.getSettings().execution.contractOverRetentionDays,
      nowMs
    );
    purgeOldMassages(this.store, nowMs);
    syncAllClosedToLifetime(this.store);
    return {
      tickers: this.getTickerQuotes(nowMs),
      openSignals: this.getSortedOpenSignals(),
      contractOverSignals: [...this.store.contractOverSignals].filter((s) => isContractOverResult(s.result)).sort((a, b) => (b.closedAt ?? b.createdAt) - (a.closedAt ?? a.createdAt)),
      dailyPositions: buildDailyPositions(this.store),
      massages: [...this.store.massages].sort((a, b) => b.createdAt - a.createdAt),
      accuracy: this.getAccuracy(),
      accuracyInd1: this.getAccuracyByType("Rahul's Ind 1"),
      accuracyInd2: this.getAccuracyByType("Rahul's Ind 2"),
      breadth: this.computeBreadth(),
      mcxStatus: this.computeMcxStatus(nowMs),
      tradingStatus: getTradingSessionStatus(nowMs),
      optionDepth: this.market.getAllOptionDepth5(nowMs),
      lifetimeBest: getLifetimeBestSummary(),
      settings: this.getSettings(),
      feedMode: this.getSettings().execution.feedMode,
      serverTimeMs: nowMs,
      dataSourceLabel: this.market.getSourceStatusLabel(nowMs)
    };
  }
  roundOpt(v, script) {
    return script.segment === "MCX" ? Math.round(v) : Math.round(v * 20) / 20;
  }
};

// server/app.ts
var IS_SERVERLESS = Boolean(process.env.VERCEL);
initAuth();
var currentSettings = loadSettings();
var store = loadStore();
var broadcastFn = () => {
};
var tickLoopRestarter = () => {
};
var market = new MarketDataManager(() => currentSettings);
var engine = new SignalEngine(
  market,
  store,
  () => currentSettings,
  (pkt) => {
    broadcastFn(pkt);
    if ((pkt.type === "NEW_SIGNAL" || pkt.type === "SIGNAL_CLOSED" || pkt.type === "SIGNAL_UPDATED") && pkt.alertTitle && pkt.alertMessage) {
      const targetUrl = pkt.signal?.scriptId ? `/chart/${encodeURIComponent(pkt.signal.scriptId)}?signal=${encodeURIComponent(pkt.signal.id)}` : "/tips";
      queuePushToAll({
        title: pkt.alertTitle,
        body: pkt.alertMessage,
        tag: pkt.signal ? `sig-${pkt.signal.id}-${pkt.type}` : `callput-${Date.now()}`,
        url: targetUrl,
        data: {
          type: pkt.type,
          signalId: pkt.signal?.id,
          scriptId: pkt.signal?.scriptId
        }
      });
    }
  }
);
var initPromise = null;
var initialized = false;
var scanCounter = 0;
var lastIstDateKey = getIstParts(Date.now()).dateKey;
async function ensureMarketInitialized(startBackgroundTimers = !IS_SERVERLESS) {
  if (initialized) return;
  if (!initPromise) {
    initPromise = (async () => {
      purgeExpiredContractOver(
        store,
        currentSettings.execution.contractOverRetentionDays
      );
      purgeOldMassages(store);
      await market.init(startBackgroundTimers);
      engine.bootstrapFromRealSessionIfEmpty();
      initialized = true;
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}
function runTickCycle(emitBroadcast = true) {
  const nowMs = Date.now();
  const curIstKey = getIstParts(nowMs).dateKey;
  if (curIstKey !== lastIstDateKey) {
    lastIstDateKey = curIstKey;
    if (purgeOldMassages(store, nowMs) && emitBroadcast) {
      broadcastFn({
        type: "SNAPSHOT",
        snapshot: engine.getDashboardSnapshot(nowMs)
      });
    }
  }
  const { newBarScripts } = market.tickAll(nowMs);
  engine.tickOpenSignals(nowMs);
  scanCounter += 1;
  const scriptsToScan = new Set(newBarScripts);
  if (scanCounter % 20 === 0) {
    for (const s of currentSettings.scripts) {
      if (s.enabled) scriptsToScan.add(s.id);
    }
  }
  for (const id of scriptsToScan) {
    engine.evaluateScriptForNewSignal(id, nowMs);
  }
  const pkt = {
    type: "TICK_BATCH",
    serverTimeMs: nowMs,
    tickers: engine.getTickerQuotes(nowMs),
    signalUpdates: engine.getSortedOpenSignals().map((s) => ({
      id: s.id,
      liveRate: s.liveRate,
      pnl: s.pnl,
      underlyingLivePrice: s.underlyingLivePrice,
      suggestion: s.suggestion,
      trailingSl: s.trailingSl,
      t1Hit: s.t1Hit,
      chancePct: s.chancePct
    })),
    accuracy: engine.getAccuracy(),
    accuracyInd1: engine.getAccuracyByType("Rahul's Ind 1"),
    accuracyInd2: engine.getAccuracyByType("Rahul's Ind 2"),
    mcxStatus: engine.computeMcxStatus(nowMs),
    tradingStatus: getTradingSessionStatus(nowMs),
    breadth: engine.computeBreadth(),
    optionDepth: market.getAllOptionDepth5(nowMs)
  };
  if (emitBroadcast) {
    broadcastFn(pkt);
  }
  return pkt;
}
function extractBearerToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.startsWith("Bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  if (typeof req.query.token === "string" && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}
function getRequestSession(req) {
  return verifySessionDetails(extractBearerToken(req));
}
var requireAuth = (req, res, next) => {
  const session = getRequestSession(req);
  if (!session) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  req.sessionInfo = session;
  next();
};
var ensureMarketMiddleware = (_req, res, next) => {
  void ensureMarketInitialized(!IS_SERVERLESS).then(() => next()).catch((err) => {
    console.error("[Market Init Error]", err);
    res.status(503).json({ error: "Market feed initialization failed. Please retry." });
  });
};
var app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    mode: IS_SERVERLESS ? "serverless" : "realtime",
    time: Date.now()
  });
});
app.post("/api/auth/login", (req, res) => {
  const loginId = typeof req.body?.loginId === "string" ? req.body.loginId : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const result = verifyLogin(loginId, password);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, token: result.token, loginId: result.loginId });
});
app.post("/api/auth/google", async (req, res) => {
  const idToken = typeof req.body?.idToken === "string" ? req.body.idToken : "";
  const result = await verifyGoogleLogin(idToken);
  if (!result.ok) {
    res.status(result.status).json({ ok: false, error: result.error });
    return;
  }
  res.json({
    ok: true,
    token: result.token,
    loginId: result.loginId,
    email: result.email,
    provider: "google"
  });
});
app.get("/api/auth/me", (req, res) => {
  const session = getRequestSession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "Unauthorized" });
    return;
  }
  res.json({
    ok: true,
    loginId: session.loginId,
    email: session.email,
    provider: session.provider
  });
});
app.get("/api/push/config", async (_req, res) => {
  const status = await getPushStatusAsync();
  res.json({
    ok: true,
    publicKey: getPublicVapidKey(),
    configured: status.configured,
    subscriptionCount: status.subscriptionCount,
    firestoreSyncEnabled: status.firestoreSyncEnabled,
    missingEnv: status.missingEnv
  });
});
app.post("/api/push/subscribe", requireAuth, async (req, res) => {
  const session = req.sessionInfo;
  const sub = req.body?.subscription ?? req.body;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint.trim() : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh.trim() : "";
  const authKey = typeof sub?.keys?.auth === "string" ? sub.keys.auth.trim() : "";
  if (!endpoint || !p256dh || !authKey || !endpoint.startsWith("https://")) {
    res.status(400).json({ ok: false, error: "Invalid push subscription payload" });
    return;
  }
  const { record, firestoreSaved } = await savePushSubscriptionAsync({
    endpoint,
    expirationTime: typeof sub?.expirationTime === "number" ? sub.expirationTime : null,
    keys: { p256dh, auth: authKey },
    userEmail: session?.email,
    loginId: session?.loginId,
    userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : void 0
  });
  const status = await getPushStatusAsync();
  res.json({ ok: true, subscription: record, firestoreSaved, status });
});
app.post("/api/push/resubscribe", async (req, res) => {
  const oldEndpoint = typeof req.body?.oldEndpoint === "string" ? req.body.oldEndpoint.trim() : "";
  const sub = req.body?.subscription;
  const endpoint = typeof sub?.endpoint === "string" ? sub.endpoint.trim() : "";
  const p256dh = typeof sub?.keys?.p256dh === "string" ? sub.keys.p256dh.trim() : "";
  const authKey = typeof sub?.keys?.auth === "string" ? sub.keys.auth.trim() : "";
  if (!oldEndpoint.startsWith("https://") || !endpoint.startsWith("https://") || !p256dh || !authKey) {
    res.status(400).json({ ok: false, error: "Invalid resubscribe payload" });
    return;
  }
  const ok = await replacePushSubscriptionEndpointAsync(oldEndpoint, {
    endpoint,
    expirationTime: typeof sub?.expirationTime === "number" ? sub.expirationTime : null,
    keys: { p256dh, auth: authKey },
    userAgent: typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : void 0
  });
  if (!ok) {
    res.status(404).json({ ok: false, error: "Prior subscription not found" });
    return;
  }
  res.json({ ok: true });
});
app.post("/api/push/unsubscribe", requireAuth, async (req, res) => {
  const endpoint = typeof req.body?.endpoint === "string" ? req.body.endpoint.trim() : "";
  if (!endpoint) {
    res.status(400).json({ ok: false, error: "endpoint is required" });
    return;
  }
  const removed = await removePushSubscriptionAsync(endpoint);
  res.json({ ok: true, removed, status: await getPushStatusAsync() });
});
app.post("/api/push/test", requireAuth, async (_req, res) => {
  const result = await sendPushToAll({
    title: "Rahul's Call-Put \u2022 Push Alerts Active",
    body: "Closed-app trading notifications are active across all your signed-in devices.",
    tag: `callput-test-${Date.now()}`,
    url: "/tips"
  });
  res.json({ ok: true, ...result });
});
var handleCronScan = async (req, res, next) => {
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (cronSecret) {
    const authHeader = req.headers.authorization || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    const querySecret = typeof req.query.secret === "string" ? req.query.secret.trim() : "";
    const isVercelCron = req.headers["x-vercel-cron"] === "1";
    if (!isVercelCron && bearer !== cronSecret && querySecret !== cronSecret) {
      res.status(401).json({ ok: false, error: "Unauthorized cron request" });
      return;
    }
  }
  try {
    await ensureMarketInitialized(!IS_SERVERLESS);
    await market.refreshLiveOnDemand();
    const pkt = runTickCycle(true);
    const created = [];
    for (const script of currentSettings.scripts) {
      if (!script.enabled || script.isReferenceOnly || script.segment === "COMEX") continue;
      const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), false);
      if (sig) created.push(sig);
    }
    await flushPendingPushes();
    const status = await getPushStatusAsync();
    res.json({
      ok: true,
      scannedAt: Date.now(),
      openSignals: pkt.signalUpdates.length,
      createdCount: created.length,
      pushStatus: status
    });
  } catch (err) {
    next(err);
  }
};
app.get("/api/cron/scan", handleCronScan);
app.post("/api/cron/scan", handleCronScan);
app.post("/api/store/hydrate", requireAuth, ensureMarketMiddleware, (req, res) => {
  const body = req.body ?? {};
  let changed = false;
  if (body.settings && typeof body.settings === "object" && body.settings.indices && body.settings.mcx && body.settings.stocks) {
    const incoming = body.settings;
    currentSettings = {
      indices: { ...DEFAULT_SETTINGS.indices, ...incoming.indices },
      mcx: { ...DEFAULT_SETTINGS.mcx, ...incoming.mcx },
      stocks: { ...DEFAULT_SETTINGS.stocks, ...incoming.stocks },
      aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...incoming.aiDigital },
      execution: {
        ...DEFAULT_SETTINGS.execution,
        ...incoming.execution,
        onTarget1Behavior: "TRAIL_TO_TGT2",
        tickIntervalMs: Math.min(250, Math.max(200, incoming.execution?.tickIntervalMs ?? 200))
      },
      scripts: Array.isArray(incoming.scripts) && incoming.scripts.length > 0 ? incoming.scripts : currentSettings.scripts
    };
    saveSettings(currentSettings);
    changed = true;
  }
  if (Array.isArray(body.openSignals) && body.openSignals.length > 0 && store.openSignals.length === 0) {
    store.openSignals = body.openSignals.filter(
      (s) => s && typeof s === "object" && isOpenForTipsTab({ result: s.result ?? "OPEN" })
    );
    changed = true;
  }
  if (Array.isArray(body.contractOverSignals) && body.contractOverSignals.length > 0) {
    const existingOverIds = new Set(store.contractOverSignals.map((s) => s.id));
    const existingOpenIds = new Set(store.openSignals.map((s) => s.id));
    for (const s of body.contractOverSignals) {
      if (!s || !s.id) continue;
      if (isContractOverResult(s.result)) {
        if (!existingOverIds.has(s.id)) {
          store.contractOverSignals.push(s);
          existingOverIds.add(s.id);
          changed = true;
        }
      } else if (s.result === "Tgt -1 Achieve" && !existingOpenIds.has(s.id) && !existingOverIds.has(s.id)) {
        store.openSignals.push({
          ...s,
          t1Hit: true,
          result: "OPEN",
          closedAt: void 0,
          suggestion: s.suggestion || `Tgt-1 Hit \u2022 Hold for Target-2 (\u20B9${s.target2})`
        });
        existingOpenIds.add(s.id);
        changed = true;
      }
    }
  }
  if (body.dailyArchive && typeof body.dailyArchive === "object") {
    for (const [k, v] of Object.entries(body.dailyArchive)) {
      if (v && !store.dailyArchive[k]) {
        store.dailyArchive[k] = v;
        changed = true;
      }
    }
  }
  if (Array.isArray(body.massages) && body.massages.length > 0) {
    const existingIds = new Set(store.massages.map((m) => m.id));
    for (const m of body.massages) {
      if (m && m.id && !existingIds.has(m.id)) {
        store.massages.push(m);
        existingIds.add(m.id);
        changed = true;
      }
    }
  }
  if (body.lifetime && typeof body.lifetime === "object") {
    replaceLifetimeLedger(body.lifetime);
    changed = true;
  }
  if (changed) {
    deduplicateStoreSignals(store);
    purgeOldMassages(store);
    saveStore(store);
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json({ ok: true, hydrated: changed, snapshot });
});
app.post("/api/auth/change-password", (req, res) => {
  const loginId = typeof req.body?.loginId === "string" ? req.body.loginId : "";
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  const result = changePassword(loginId, currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ ok: false, error: result.error });
    return;
  }
  res.json({ ok: true, message: "Password updated successfully" });
});
app.post("/api/auth/logout", (req, res) => {
  logoutSession(extractBearerToken(req));
  res.json({ ok: true });
});
app.get("/api/snapshot", requireAuth, ensureMarketMiddleware, (_req, res) => {
  res.json(engine.getDashboardSnapshot());
});
app.get("/api/tick", requireAuth, ensureMarketMiddleware, async (_req, res, next) => {
  try {
    if (IS_SERVERLESS) {
      await market.refreshLiveOnDemand();
    }
    const pkt = runTickCycle(false);
    await flushPendingPushes(4500);
    res.json(pkt);
  } catch (err) {
    next(err);
  }
});
app.get("/api/search", requireAuth, ensureMarketMiddleware, async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q : "";
    const items = await market.searchUniversal(q);
    res.json({ query: q, items });
  } catch (err) {
    next(err);
  }
});
app.get("/api/chart-universal", requireAuth, ensureMarketMiddleware, async (req, res, next) => {
  try {
    const symbol = typeof req.query.symbol === "string" ? req.query.symbol.trim() : "";
    if (!symbol) {
      res.status(400).json({ error: "symbol is required" });
      return;
    }
    const builtInId = typeof req.query.builtInScriptId === "string" ? req.query.builtInScriptId : "";
    if (builtInId) {
      const series2 = engine.getChartSeriesForScript(builtInId);
      const st = market.getState(builtInId);
      if (series2 && st) {
        const change = Math.round((st.price - st.prevClose) * 100) / 100;
        const changePct = st.prevClose > 0 ? Math.round(change / st.prevClose * 1e4) / 100 : 0;
        res.json({
          meta: {
            title: st.script.displayName,
            symbol: st.script.id,
            exchange: st.script.segment === "MCX" ? "MCX" : st.script.id === "SENSEX" ? "BSE" : "NSE",
            price: st.price,
            prevClose: st.prevClose,
            change,
            changePct,
            dayHigh: st.dayHigh,
            dayLow: st.dayLow,
            isMarketOpen: market.isMarketOpen(st.script),
            currency: st.script.currency ?? "INR"
          },
          series: series2
        });
        return;
      }
    }
    const yahooSymbol = typeof req.query.yahooSymbol === "string" ? req.query.yahooSymbol : void 0;
    const entityType = typeof req.query.entityType === "string" ? req.query.entityType : "STOCK";
    const exchange = typeof req.query.exchange === "string" ? req.query.exchange : "NSE";
    const expDate = typeof req.query.expDate === "string" ? req.query.expDate : void 0;
    const strikePrice = req.query.strikePrice ? Number(req.query.strikePrice) : void 0;
    const optionSide = req.query.optionSide === "PE" ? "PE" : req.query.optionSide === "CE" ? "CE" : void 0;
    const ltp = req.query.ltp ? Number(req.query.ltp) : void 0;
    const title = typeof req.query.title === "string" && req.query.title ? req.query.title : symbol;
    const data = await market.fetchUniversalChartInput({
      symbol,
      yahooSymbol,
      entityType,
      exchange,
      expDate,
      strikePrice: Number.isFinite(strikePrice) ? strikePrice : void 0,
      optionSide,
      ltp: Number.isFinite(ltp) ? ltp : void 0
    });
    if (!data) {
      res.status(404).json({ error: `No chart data found for ${symbol}` });
      return;
    }
    const { series } = analyzeScriptIndicators(data.script, data.bars, data.bars, currentSettings);
    res.json({
      meta: {
        title,
        symbol,
        exchange,
        expDate,
        price: data.price,
        prevClose: data.prevClose,
        change: data.change,
        changePct: data.changePct,
        dayHigh: data.dayHigh,
        dayLow: data.dayLow,
        isMarketOpen: data.isMarketOpen,
        currency: data.currency
      },
      series
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/chart/:scriptId", requireAuth, ensureMarketMiddleware, (req, res) => {
  const scriptId = Array.isArray(req.params.scriptId) ? req.params.scriptId[0] : req.params.scriptId;
  const strikeParam = req.query.strike ? Number(req.query.strike) : void 0;
  const sideParam = req.query.side === "PE" ? "PE" : "CE";
  const series = engine.getChartSeriesForScript(scriptId, strikeParam, sideParam);
  if (!series) {
    res.status(404).json({ error: `Script ${scriptId} not found` });
    return;
  }
  res.json(series);
});
app.get("/api/settings", requireAuth, ensureMarketMiddleware, (_req, res) => {
  res.json(currentSettings);
});
app.put("/api/settings", requireAuth, ensureMarketMiddleware, (req, res) => {
  const incoming = req.body;
  if (!incoming || !incoming.indices || !incoming.mcx || !incoming.stocks) {
    res.status(400).json({ error: "Invalid settings payload" });
    return;
  }
  currentSettings = {
    indices: { ...DEFAULT_SETTINGS.indices, ...incoming.indices },
    mcx: { ...DEFAULT_SETTINGS.mcx, ...incoming.mcx },
    stocks: { ...DEFAULT_SETTINGS.stocks, ...incoming.stocks },
    aiDigital: { ...DEFAULT_SETTINGS.aiDigital, ...incoming.aiDigital },
    execution: {
      ...DEFAULT_SETTINGS.execution,
      ...incoming.execution,
      onTarget1Behavior: "TRAIL_TO_TGT2",
      tickIntervalMs: Math.min(250, Math.max(200, incoming.execution?.tickIntervalMs ?? 200))
    },
    scripts: Array.isArray(incoming.scripts) && incoming.scripts.length > 0 ? incoming.scripts : currentSettings.scripts
  };
  saveSettings(currentSettings);
  tickLoopRestarter();
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json(snapshot);
});
app.post("/api/settings/reset", requireAuth, ensureMarketMiddleware, (_req, res) => {
  currentSettings = structuredClone(DEFAULT_SETTINGS);
  saveSettings(currentSettings);
  tickLoopRestarter();
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json(snapshot);
});
app.post("/api/signals/:id/pin", requireAuth, ensureMarketMiddleware, (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const updated = engine.togglePin(sigId);
  if (!updated) {
    res.status(404).json({ error: "Signal not found" });
    return;
  }
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json(updated);
});
app.post("/api/signals/:id/close", requireAuth, ensureMarketMiddleware, async (req, res) => {
  const sigId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const outcome = req.body?.outcome === "TGT1" ? "TGT1" : "EXIT";
  const closed = engine.manualCloseSignal(sigId, outcome);
  if (!closed) {
    res.status(404).json({ error: "Signal not found" });
    return;
  }
  await flushPendingPushes(5e3);
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json(closed);
});
app.post("/api/scan", requireAuth, ensureMarketMiddleware, async (_req, res) => {
  const created = [];
  for (const script of currentSettings.scripts) {
    if (!script.enabled || script.isReferenceOnly || script.segment === "COMEX") continue;
    const sig = engine.evaluateScriptForNewSignal(script.id, Date.now(), true);
    if (sig) created.push(sig);
  }
  await flushPendingPushes(6e3);
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json({ createdCount: created.length, created, snapshot });
});
app.post("/api/feed-mode", requireAuth, ensureMarketMiddleware, (req, res) => {
  const mode = req.body?.feedMode === "ACTIVE_SIMULATOR" ? "ACTIVE_SIMULATOR" : "LIVE_HYBRID";
  currentSettings = {
    ...currentSettings,
    execution: {
      ...currentSettings.execution,
      feedMode: mode
    }
  };
  saveSettings(currentSettings);
  const snapshot = engine.getDashboardSnapshot();
  broadcastFn({ type: "SNAPSHOT", snapshot });
  res.json(snapshot);
});
app.use(
  "/api",
  (err, _req, res, _next) => {
    const rawStatus = err && typeof err === "object" ? Number(err.status ?? err.statusCode) : NaN;
    const status = Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus <= 599 ? rawStatus : 500;
    const message = err instanceof Error && err.message ? err.message : "Internal server error";
    if (status >= 500) {
      console.error("[API Error]", err);
    }
    if (!res.headersSent) {
      res.status(status).json({ ok: false, error: message });
    }
  }
);

// server/vercelHandler.ts
function handler(req, res) {
  try {
    app(req, res);
  } catch (err) {
    console.error("[Vercel Handler Error]", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : "Serverless handler error"
        })
      );
    }
  }
}
export {
  handler as default
};
