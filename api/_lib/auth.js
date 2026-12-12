import crypto from 'crypto';

const SESSION_COOKIE = 'sm_session';
const DEVICE_COOKIE = 'sm_device';

function getSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET_INVALID');
  }
  return secret;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashDeviceKey(rawKey) {
  return crypto
    .createHmac('sha256', getSecret())
    .update(String(rawKey))
    .digest('hex');
}

export function signPayload(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(data)
    .digest('base64url');
  return `${data}.${sig}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getSecret())
    .update(data)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  return header.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      acc[k] = v;
    }
    return acc;
  }, {});
}

export function buildCookie(name, value, maxAgeSeconds) {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isProd) parts.push('Secure');
  return parts.join('; ');
}

export function getSessionUser(req) {
  const cookies = parseCookies(req);
  return verifyToken(cookies[SESSION_COOKIE]);
}

export function getDeviceCookieHash(req) {
  const cookies = parseCookies(req);
  const payload = verifyToken(cookies[DEVICE_COOKIE]);
  return payload ? payload.dh : null;
}

export function setAuthCookies(res, user, deviceHash) {
  const sessionToken = signPayload({
    id: user.id,
    username: user.username,
    role: user.role,
    nickname: user.nickname,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7
  });
  const cookies = [buildCookie(SESSION_COOKIE, sessionToken, 60 * 60 * 24 * 7)];
  if (deviceHash) {
    const deviceToken = signPayload({ dh: deviceHash });
    cookies.push(buildCookie(DEVICE_COOKIE, deviceToken, 60 * 60 * 24 * 365 * 5));
  }
  res.setHeader('Set-Cookie', cookies);
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', buildCookie(SESSION_COOKIE, '', 0));
}
