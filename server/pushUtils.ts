import crypto from 'node:crypto';

export interface ParsedServiceAccount {
  client_email: string;
  private_key: string;
  project_id?: string;
  token_uri: string;
}

function stripWrappingQuotes(value: string): string {
  const s = value.trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length >= 2) ||
    (s.startsWith("'") && s.endsWith("'") && s.length >= 2)
  ) {
    return s.slice(1, -1).trim();
  }
  return s;
}

export function cleanEnvSecret(raw?: string): string {
  if (!raw) return '';
  return stripWrappingQuotes(raw).trim();
}

/**
 * Safely parses FIREBASE_SERVICE_ACCOUNT_JSON across common Vercel paste formats:
 * - Standard JSON string
 * - Wrapped in outer single/double quotes
 * - Base64-encoded JSON string
 * - Double-escaped \\n or raw newlines inside PEM private_key
 * Never includes secret material in returned error messages.
 */
export function parseServiceAccountJson(raw?: string): {
  ok: boolean;
  sa?: ParsedServiceAccount;
  error?: string;
} {
  if (!raw || !raw.trim()) {
    return { ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not set' };
  }

  let candidate = stripWrappingQuotes(raw);
  // Support base64-encoded service account JSON (common on Vercel)
  if (!candidate.startsWith('{')) {
    try {
      const decoded = Buffer.from(candidate, 'base64').toString('utf-8').trim();
      if (decoded.startsWith('{')) {
        candidate = decoded;
      }
    } catch {
      // fall through to JSON.parse error handling
    }
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    // Handle raw unescaped newlines pasted inside JSON string values
    try {
      const normalized = candidate.replace(/\r?\n/g, '\\n');
      parsed = JSON.parse(normalized) as Record<string, unknown>;
    } catch {
      return {
        ok: false,
        error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON (check quotes or paste raw JSON / base64)',
      };
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'FIREBASE_SERVICE_ACCOUNT_JSON must be a JSON object' };
  }

  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const rawPrivateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const projectId = typeof parsed.project_id === 'string' ? parsed.project_id.trim() : undefined;
  const tokenUri =
    typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
      ? parsed.token_uri.trim()
      : 'https://oauth2.googleapis.com/token';

  if (!clientEmail || !rawPrivateKey) {
    return {
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON is missing client_email or private_key',
    };
  }

  // Normalize single- or double-escaped newlines in PEM key
  const privateKey = rawPrivateKey
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .trim();

  if (!privateKey.includes('BEGIN PRIVATE KEY') && !privateKey.includes('BEGIN RSA PRIVATE KEY')) {
    return {
      ok: false,
      error: 'FIREBASE_SERVICE_ACCOUNT_JSON private_key is not a valid PEM private key',
    };
  }

  return {
    ok: true,
    sa: {
      client_email: clientEmail,
      private_key: privateKey,
      project_id: projectId,
      token_uri: tokenUri,
    },
  };
}

/**
 * Mathematically verifies that a base64url VAPID private key (32-byte P-256 scalar)
 * derives the exact configured base64url VAPID public key (65-byte uncompressed point).
 */
export function verifyVapidKeyPair(
  publicKeyB64u: string,
  privateKeyB64u: string
): { valid: boolean; error?: string } {
  const pub = cleanEnvSecret(publicKeyB64u);
  const priv = cleanEnvSecret(privateKeyB64u);

  if (!pub) {
    return { valid: false, error: 'VAPID_PUBLIC_KEY is missing' };
  }
  if (!priv) {
    return { valid: false, error: 'VAPID_PRIVATE_KEY is missing' };
  }

  try {
    const pubBuf = Buffer.from(pub, 'base64url');
    const privBuf = Buffer.from(priv, 'base64url');
    if (pubBuf.length !== 65 || pubBuf[0] !== 0x04) {
      return { valid: false, error: 'VAPID_PUBLIC_KEY is not a valid 65-byte P-256 public key' };
    }
    if (privBuf.length !== 32) {
      return { valid: false, error: 'VAPID_PRIVATE_KEY is not a valid 32-byte P-256 private key' };
    }
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(privBuf);
    const derivedPub = ecdh.getPublicKey();
    if (!derivedPub.equals(pubBuf)) {
      return {
        valid: false,
        error:
          'VAPID_PRIVATE_KEY does not match VAPID_PUBLIC_KEY! Set matching pair in Vercel env vars and re-subscribe devices.',
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: 'Invalid VAPID key format' };
  }
}
