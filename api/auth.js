import { getSupabase, readBody } from './_lib/db.js';
import {
  clearSessionCookie,
  getDeviceCookieHash,
  getSessionUser,
  hashDeviceKey,
  hashPassword,
  setAuthCookies,
  verifyPassword
} from './_lib/auth.js';

function sanitizeProfile(role, raw) {
  const safe = {};
  if (!raw || typeof raw !== 'object') return safe;
  if (role === 'teacher') {
    safe.workplaceType = String(raw.workplaceType || '').slice(0, 40);
    safe.mainSubject = String(raw.mainSubject || '').slice(0, 40);
    safe.gradeGroup = String(raw.gradeGroup || '').slice(0, 40);
  } else {
    safe.subjects = Array.isArray(raw.subjects)
      ? raw.subjects.slice(0, 10).map((s) => String(s).slice(0, 30))
      : [];
    safe.advanceLevel = String(raw.advanceLevel || '').slice(0, 40);
    safe.goal = String(raw.goal || '').slice(0, 80);
  }
  return safe;
}

function getClientKey(req, username) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return hashDeviceKey(`${fwd}:${String(username || '').toLowerCase()}`);
}

export default async function handler(req, res) {
  const supabase = getSupabase();

  if (req.method === 'GET') {
    const session = getSessionUser(req);
    const cookieDeviceHash = getDeviceCookieHash(req);
    const fpHeader = req.headers['x-device-fp'];
    const fpHash = fpHeader ? hashDeviceKey(fpHeader) : null;

    let hasDeviceAccount = false;
    const hashesToCheck = [cookieDeviceHash, fpHash].filter(Boolean);
    if (hashesToCheck.length > 0) {
      const { data } = await supabase
        .from('device_locks')
        .select('device_hash')
        .in('device_hash', hashesToCheck)
        .limit(1);
      hasDeviceAccount = Boolean(data && data.length > 0);
    }

    if (!session) {
      return res.status(200).json({
        authenticated: false,
        hasDeviceAccount,
        user: null
      });
    }

    const { data: user } = await supabase
      .from('users')
      .select('id, username, role, nickname, profile_data')
      .eq('id', session.id)
      .single();

    if (!user) {
      clearSessionCookie(res);
      return res.status(200).json({
        authenticated: false,
        hasDeviceAccount,
        user: null
      });
    }

    return res.status(200).json({
      authenticated: true,
      hasDeviceAccount: true,
      user
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  }

  const body = readBody(req);
  const { action } = body;

  if (action === 'logout') {
    clearSessionCookie(res);
    return res.status(200).json({ ok: true });
  }

  if (action === 'login') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: '아이디와 비밀번호를 모두 입력해 주세요.' });
    }

    const attemptKey = getClientKey(req, username);
    const { data: attempt } = await supabase
      .from('login_attempts')
      .select('fail_count, locked_until')
      .eq('key', attemptKey)
      .maybeSingle();

    if (attempt?.locked_until && new Date(attempt.locked_until).getTime() > Date.now()) {
      return res.status(429).json({ error: '로그인 시도가 너무 많아요. 5분 뒤에 다시 시도해 주세요.' });
    }

    const { data: user } = await supabase
      .from('users')
      .select('id, username, password_hash, role, nickname, profile_data')
      .eq('username', username)
      .single();

    if (!user || !verifyPassword(password, user.password_hash)) {
      const nextCount = (attempt?.fail_count || 0) + 1;
      const lockedUntil = nextCount >= 5 ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
      await supabase.from('login_attempts').upsert({
        key: attemptKey,
        fail_count: nextCount >= 5 ? 0 : nextCount,
        locked_until: lockedUntil,
        updated_at: new Date().toISOString()
      });
      return res.status(401).json({ error: '아이디 또는 비밀번호가 일치하지 않아요.' });
    }

    await supabase.from('login_attempts').delete().eq('key', attemptKey);
    setAuthCookies(res, user, null);
    return res.status(200).json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        nickname: user.nickname,
        profile_data: user.profile_data
      }
    });
  }

  if (action === 'register') {
    const username = String(body.username || '').trim();
    const password = String(body.password || '');
    const nickname = String(body.nickname || '').trim();
    const role = body.role;
    const fingerprint = String(body.fingerprint || '');

    if (!['student', 'teacher'].includes(role)) {
      return res.status(400).json({ error: '회원 유형을 올바르게 선택해 주세요.' });
    }
    if (!/^[a-zA-Z0-9_]{4,20}$/.test(username)) {
      return res.status(400).json({ error: '아이디는 영문, 숫자, 밑줄(_) 4~20자로 만들어 주세요.' });
    }
    if (password.length < 8 || password.length > 64) {
      return res.status(400).json({ error: '비밀번호는 8자 이상으로 설정해 주세요.' });
    }
    if (nickname.length < 2 || nickname.length > 20) {
      return res.status(400).json({ error: '닉네임은 2~20자 사이로 정해 주세요.' });
    }
    if (!fingerprint) {
      return res.status(400).json({ error: '기기 확인 정보가 필요해요.' });
    }

    const cookieDeviceHash = getDeviceCookieHash(req);
    const fpHash = hashDeviceKey(fingerprint);
    const checks = [cookieDeviceHash, fpHash].filter(Boolean);

    const { data: existingLocks } = await supabase
      .from('device_locks')
      .select('device_hash')
      .in('device_hash', checks)
      .limit(1);

    if (existingLocks && existingLocks.length > 0) {
      return res.status(403).json({
        error: 'SpecialME는 1PC 1계정 정책을 운영하고 있어요. 기존 계정으로 로그인해 주세요.'
      });
    }

    const { data: dupUser } = await supabase
      .from('users')
      .select('id')
      .eq('username', username)
      .maybeSingle();

    if (dupUser) {
      return res.status(409).json({ error: '이미 사용 중인 아이디예요. 다른 아이디를 입력해 주세요.' });
    }

    const profileData = sanitizeProfile(role, body.profileData);
    const passwordHash = hashPassword(password);

    const { data: created, error: insertError } = await supabase
      .from('users')
      .insert({
        username,
        password_hash: passwordHash,
        role,
        nickname,
        profile_data: profileData,
        device_hash: fpHash
      })
      .select('id, username, role, nickname, profile_data')
      .single();

    if (insertError || !created) {
      return res.status(500).json({ error: '가입 처리 중 문제가 발생했어요.' });
    }

    await supabase.from('device_locks').insert({
      device_hash: fpHash,
      user_id: created.id
    });

    setAuthCookies(res, created, fpHash);
    return res.status(201).json({ user: created });
  }

  return res.status(400).json({ error: 'INVALID_ACTION' });
}
