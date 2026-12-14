const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

let cachedClient = null;

function getSupabase() {
  if (cachedClient) return cachedClient;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
  }
  cachedClient = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return cachedClient;
}

function hashPassword(password, salt = null) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const iterations = 100000;
  const derived = crypto.pbkdf2Sync(password, s, iterations, 32, 'sha256').toString('hex');
  return `pbkdf2_sha256$${iterations}$${s}$${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') return false;
  const iterations = parseInt(parts[1], 10);
  const salt = parts[2];
  const expectedHex = parts[3];
  const derivedHex = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
  const a = Buffer.from(derivedHex, 'utf8');
  const b = Buffer.from(expectedHex, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function getSessionSecret() {
  return process.env.SESSION_SECRET || 'edu-just-say-in-default-secret-change-in-vercel';
}

function signToken(rawToken) {
  const mac = crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
  return `${rawToken}.${mac}`;
}

function verifySignedToken(cookieVal) {
  if (!cookieVal) return null;
  const idx = cookieVal.indexOf('.');
  if (idx === -1) return null;
  const rawToken = cookieVal.slice(0, idx);
  const mac = cookieVal.slice(idx + 1);
  const expected = crypto.createHmac('sha256', getSessionSecret()).update(rawToken).digest('hex');
  const a = Buffer.from(mac, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return rawToken;
}

function tokenDigest(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  });
  return out;
}

module.exports = {
  getSupabase,
  hashPassword,
  verifyPassword,
  signToken,
  verifySignedToken,
  tokenDigest,
  parseCookies
};
