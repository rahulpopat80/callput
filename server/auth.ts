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
}

interface SessionEntry {
  loginId: string;
  createdAt: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const AUTH_PATH = path.join(DATA_DIR, 'auth.json');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let authStore: AuthStoreFile = { users: {} };
const sessions = new Map<string, SessionEntry>();

function normalizeLoginId(raw: string): string {
  return raw.trim().toUpperCase();
}

function getDefaultLoginId(): string {
  return normalizeLoginId(process.env.APP_LOGIN_ID || 'RAHUL') || 'RAHUL';
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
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
  ensureDataDir();
  const tmp = `${AUTH_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(authStore, null, 2), 'utf-8');
  fs.renameSync(tmp, AUTH_PATH);
}

export function initAuth(): void {
  ensureDataDir();
  if (fs.existsSync(AUTH_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(AUTH_PATH, 'utf-8')) as Partial<AuthStoreFile>;
      if (parsed.users && typeof parsed.users === 'object') {
        authStore = { users: parsed.users };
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
        (process.env.NODE_ENV === 'production'
          ? 'Set APP_PASSWORD to enable sign-in.'
          : 'First sign-in in development mode will initialize and hash the password.')
    );
  }
}

function issueSession(loginId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { loginId, createdAt: Date.now() });
  return token;
}

export function verifyLogin(
  loginId: string,
  password: string
): { token: string; loginId: string } | null {
  const id = normalizeLoginId(loginId);
  if (!id || !password) return null;

  const existing = authStore.users[id];
  if (!existing) {
    const defaultLoginId = getDefaultLoginId();
    const noUsersConfigured = Object.keys(authStore.users).length === 0;
    const isDevBootstrap =
      process.env.NODE_ENV !== 'production' &&
      !process.env.APP_PASSWORD &&
      noUsersConfigured &&
      id === defaultLoginId &&
      password.length >= 4;

    if (isDevBootstrap) {
      authStore.users[id] = createAuthRecord(id, password);
      saveAuthStore();
      return { token: issueSession(id), loginId: id };
    }
    return null;
  }

  if (!verifyPasswordHash(password, existing)) {
    return null;
  }

  return { token: issueSession(existing.loginId), loginId: existing.loginId };
}

export function verifySessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const entry = sessions.get(token);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  return entry.loginId;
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

  const existing = authStore.users[id];
  if (!existing) {
    return { ok: false, error: 'Invalid Login ID or Current Password' };
  }
  if (!verifyPasswordHash(currentPassword, existing)) {
    return { ok: false, error: 'Current password is incorrect' };
  }

  authStore.users[id] = createAuthRecord(id, newPassword);
  saveAuthStore();

  // Invalidate existing sessions for this user after password rotation
  for (const [token, entry] of sessions.entries()) {
    if (entry.loginId === id) sessions.delete(token);
  }
  return { ok: true };
}

export function logoutSession(token: string | null | undefined): void {
  if (!token) return;
  sessions.delete(token);
}
