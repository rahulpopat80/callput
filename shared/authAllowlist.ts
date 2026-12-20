export const ALLOWED_GOOGLE_EMAILS: readonly string[] = [
  'rahuljcombank@gmail.com',
  'akshatpopat9311@gmail.com',
  'tilakpopat2007@gmail.com',
  'support.obsidian@gmail.com',
  'poojapopat84@gmail.com',
  'work.tilakpopatfilms@gmail.com',
  'tilakpopatfilms@gmail.com',
  'enquiry.akshatpopat@gmail.com',
  'rahuljcombank1@gmail.com',
];

const ALLOWED_SET = new Set(ALLOWED_GOOGLE_EMAILS.map((e) => e.trim().toLowerCase()));

export function normalizeEmail(email: string | null | undefined): string {
  return String(email ?? '').trim().toLowerCase();
}

export function isAllowedGoogleEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return Boolean(normalized) && ALLOWED_SET.has(normalized);
}

export function emailToDocId(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9._-]/g, '_');
}
