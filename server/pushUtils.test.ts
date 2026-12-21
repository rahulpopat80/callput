import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  cleanEnvSecret,
  parseServiceAccountJson,
  verifyVapidKeyPair,
} from './pushUtils.ts';

function generateFakePemKey(): string {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function generateVapidPair(): { publicKey: string; privateKey: string } {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    publicKey: ecdh.getPublicKey().toString('base64url'),
    privateKey: ecdh.getPrivateKey().toString('base64url'),
  };
}

test('cleanEnvSecret strips outer single/double quotes and whitespace', () => {
  assert.equal(cleanEnvSecret('  "abc123"  '), 'abc123');
  assert.equal(cleanEnvSecret("  'xyz789' "), 'xyz789');
  assert.equal(cleanEnvSecret('plain_val'), 'plain_val');
  assert.equal(cleanEnvSecret(undefined), '');
});

test('parseServiceAccountJson accepts raw, quoted, base64, double-escaped, and unescaped newline PEMs', () => {
  const pem = generateFakePemKey();
  const baseObj = {
    project_id: 'rahulcallput',
    client_email: 'tester@rahulcallput.iam.gserviceaccount.com',
    private_key: pem,
    token_uri: 'https://oauth2.googleapis.com/token',
  };

  // Standard JSON
  const rawRes = parseServiceAccountJson(JSON.stringify(baseObj));
  assert.equal(rawRes.ok, true);
  assert.equal(rawRes.sa?.project_id, 'rahulcallput');
  assert.equal(rawRes.sa?.client_email, baseObj.client_email);
  assert.equal(rawRes.sa?.private_key.includes('BEGIN PRIVATE KEY'), true);

  // Outer-quoted JSON
  const quotedRes = parseServiceAccountJson(`'${JSON.stringify(baseObj)}'`);
  assert.equal(quotedRes.ok, true);
  assert.equal(quotedRes.sa?.project_id, 'rahulcallput');

  // Base64-encoded JSON
  const b64 = Buffer.from(JSON.stringify(baseObj), 'utf-8').toString('base64');
  const b64Res = parseServiceAccountJson(b64);
  assert.equal(b64Res.ok, true);
  assert.equal(b64Res.sa?.client_email, baseObj.client_email);

  // Double-escaped \\n inside private_key
  const doubleEscaped = JSON.stringify({
    ...baseObj,
    private_key: pem.replace(/\n/g, '\\\\n'),
  });
  const dblRes = parseServiceAccountJson(doubleEscaped);
  assert.equal(dblRes.ok, true);
  assert.equal(dblRes.sa?.private_key.includes('\n'), true);
  assert.equal(dblRes.sa?.private_key.includes('\\n'), false);

  // Raw unescaped newlines inside JSON string
  const unescaped = `{"project_id":"rahulcallput","client_email":"a@b.com","private_key":"${pem}"}`;
  const unescRes = parseServiceAccountJson(unescaped);
  assert.equal(unescRes.ok, true);
  assert.equal(unescRes.sa?.client_email, 'a@b.com');
});

test('parseServiceAccountJson rejects bad input without leaking secret content', () => {
  assert.equal(parseServiceAccountJson('').ok, false);
  const bad = parseServiceAccountJson('NOT_VALID_JSON_SECRET_TOKEN_XYZ');
  assert.equal(bad.ok, false);
  assert.equal(bad.error?.includes('SECRET_TOKEN_XYZ'), false);

  const missingFields = parseServiceAccountJson(JSON.stringify({ project_id: 'x' }));
  assert.equal(missingFields.ok, false);

  const badPem = parseServiceAccountJson(
    JSON.stringify({ client_email: 'a@b.com', private_key: 'SUPER_SECRET_NOT_PEM' })
  );
  assert.equal(badPem.ok, false);
  assert.equal(badPem.error?.includes('SUPER_SECRET_NOT_PEM'), false);
});

test('verifyVapidKeyPair validates matching P-256 keys and flags mismatches', () => {
  const pairA = generateVapidPair();
  const pairB = generateVapidPair();

  const ok = verifyVapidKeyPair(pairA.publicKey, pairA.privateKey);
  assert.equal(ok.valid, true);

  const quotedOk = verifyVapidKeyPair(`"${pairA.publicKey}"`, `'${pairA.privateKey}'`);
  assert.equal(quotedOk.valid, true);

  const mismatch = verifyVapidKeyPair(pairA.publicKey, pairB.privateKey);
  assert.equal(mismatch.valid, false);
  assert.match(mismatch.error ?? '', /does not match/i);

  const missing = verifyVapidKeyPair(pairA.publicKey, '');
  assert.equal(missing.valid, false);
  assert.match(missing.error ?? '', /missing/i);

  const badLen = verifyVapidKeyPair('AAAA', 'BBBB');
  assert.equal(badLen.valid, false);
});
