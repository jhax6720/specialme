import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';

const url = process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const username = process.env.OFFICIAL_ADMIN_ID;
const password = process.env.OFFICIAL_ADMIN_PASSWORD;

if (!url || !serviceKey || !username || !password) {
  process.stderr.write('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OFFICIAL_ADMIN_ID, OFFICIAL_ADMIN_PASSWORD 환경변수를 모두 설정해 주세요.\n');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

const salt = crypto.randomBytes(16).toString('hex');
const derived = crypto.scryptSync(password, salt, 64).toString('hex');
const passwordHash = `${salt}:${derived}`;

const { error } = await supabase
  .from('users')
  .upsert(
    {
      username,
      password_hash: passwordHash,
      role: 'official',
      nickname: 'SpecialME 공식',
      profile_data: { badge: 'OFFICIAL' }
    },
    { onConflict: 'username' }
  );

if (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
}

process.stdout.write('오피셜 계정이 안전하게 등록되었습니다.\n');
