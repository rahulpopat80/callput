import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface AuthRecord {
  loginId: string;
  passwordSalt: string;
  passwordHash: string;
  updatedAt: number;
}

interface AuthStoreFile {
  users: Record<string, AuthRecord>;
  tokenSecret?: string;
}

interface TokenPayload {
  sub: string;
  iat: number;
  exp: number;
}

export type VerifyLoginResult =
  | { ok: true; token: string; loginId: string }
  | { ok: false; error: string; status: number };

const DATA_DIR =
  process.env.DATA_DIR ||
  (process.env.VERCEL
    ? path.join('/tmp', 'callput-data')
    : path.resolve(process.cwd(), 'data'));
const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let authStore: AuthStoreFile = { users: {} };
let runtimeTokenSecret: string | null = null;
const revokedTokens = new Set<string>();

function normalizeLoginId(raw: string): string {
  return raw.trim().toUpperCase();
}

function getDefaultLoginId(): string {
  return normalizeLoginId(process.env.APP_LOGIN_ID || 'RAHUL') || 'RAHUL';
}

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

function ensureDataDir(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch {
    // ignore if filesystem is read-only
  }
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function createAuthRecord(loginId: string, password: string): AuthRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    loginId,
    passwordSalt: salt,
    passwordHash: hashPassword(password, salt),
    updatedAt: Date.now(),
  };
}

function verifyPasswordHash(password: string, record: AuthRecord): boolean {
  const candidate = Buffer.from(hashPassword(password, record.passwordSalt), 'hex');
  const expected = Buffer.from(record.passwordHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

function saveAuthStore(): void {
  try {
    ensureDataDir();
    const tmp = `${AUTH_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(authStore, null, 2), 'utf-8');
    fs.renameSync(tmp, AUTH_PATH);
  } catch {
    // ignore persistence errors on ephemeral/read-only environments
  }
}

/**
 * Resolves a stable HMAC secret for stateless bearer tokens across serverless invocations.
 */
function getTokenSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 8) {
    return process.env.AUTH_SECRET;
  }
  if (process.env.APP_PASSWORD && process.env.APP_PASSWORD.length >= 4) {
    return crypto
      .createHash('sha256')
      .update(`rcpm-token-v1:${getDefaultLoginId()}:${process.env.APP_PASSWORD}`)
      .digest('hex');
  }
  if (authStore.tokenSecret) {
    return authStore.tokenSecret;
  }
  if (!runtimeTokenSecret) {
    runtimeTokenSecret = crypto.randomBytes(32).toString('hex');
    authStore.tokenSecret = runtimeTokenSecret;
    saveAuthStore();
  }
  return runtimeTokenSecret;
}

function signToken(loginId: string): string {
  const now = Date.now();
  const payload: TokenPayload = {
    sub: loginId,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function initAuth(): void {
  ensureDataDir();
  if (fs.existsSync(AUTH_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf-8')) as Partial<AuthStoreFile>;
      if (parsed.users && typeof parsed.users === 'object') {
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
      `[Auth] No stored account or APP_PASSWORD env var found for ${defaultLoginId}. ` +
        (isProductionEnv()
          ? 'Set APP_PASSWORD in your environment variables to enable sign-in.'
          : 'First sign-in in development mode will initialize and hash the password.')
    );
  }
}

export function verifyLogin(loginId: string, password: string): VerifyLoginResult {
  const id = normalizeLoginId(loginId);
  if (!id || !password) {
    return { ok: false, error: 'Please enter Login ID and Password.', status: 400 };
  }

  const defaultLoginId = getDefaultLoginId();
  const envPassword = process.env.APP_PASSWORD;
  const existing = authStore.users[id];

  // Re-sync env password on cold serverless instances where /tmp is empty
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
        error:
          'Server login password is not configured yet. Set APP_PASSWORD in Vercel Environment Variables and redeploy.',
        status: 503,
      };
    }

    const isDevBootstrap =
      !isProductionEnv() &&
      !envPassword &&
      noUsersConfigured &&
      id === defaultLoginId &&
      password.length >= 4;

    if (isDevBootstrap) {
      authStore.users[id] = createAuthRecord(id, password);
      saveAuthStore();
      return { ok: true, token: signToken(id), loginId: id };
    }

    return { ok: false, error: 'Invalid Login ID or Password', status: 401 };
  }

  if (!verifyPasswordHash(password, record)) {
    return { ok: false, error: 'Invalid Login ID or Password', status: 401 };
  }

  return { ok: true, token: signToken(record.loginId), loginId: record.loginId };
}

export function verifySessionToken(token: string | null | undefined): string | null {
  if (!token || revokedTokens.has(token)) return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encodedPayload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as Partial<TokenPayload>;
    if (typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') return null;
    if (Date.now() > parsed.exp) return null;

    const existing = authStore.users[parsed.sub];
    if (existing && typeof parsed.iat === 'number' && parsed.iat < existing.updatedAt - 1000) {
      // Token issued before a password change on this instance
      return null;
    }
    return parsed.sub;
  } catch {
    return null;
  }
}

export function changePassword(
  loginId: string,
  currentPassword: string,
  newPassword: string
): { ok: true } | { ok: false; error: string } {
  const id = normalizeLoginId(loginId);
  if (!id || !currentPassword || !newPassword) {
    return { ok: false, error: 'All fields are required' };
  }
  if (newPassword.length < 4) {
    return { ok: false, error: 'New password must be at least 4 characters' };
  }

  const defaultLoginId = getDefaultLoginId();
  if (!authStore.users[id] && process.env.APP_PASSWORD && id === defaultLoginId) {
    authStore.users[id] = createAuthRecord(id, process.env.APP_PASSWORD);
  }

  const existing = authStore.users[id];
  if (!existing) {
    return { ok: false, error: 'Invalid Login ID or Current Password' };
  }
  if (!verifyPasswordHash(currentPassword, existing)) {
    return { ok: false, error: 'Current password is incorrect' };
  }

  authStore.users[id] = createAuthRecord(id, newPassword);
  saveAuthStore();
  return { ok: true };
}

export function logoutSession(token: string | null | undefined): void {
  if (!token) return;
  revokedTokens.add(token);
  if (revokedTokens.size > 500) {
    revokedTokens.clear();
  }
}
