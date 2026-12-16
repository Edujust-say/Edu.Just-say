const crypto = require('crypto');
const {
  getSupabase,
  hashPassword,
  verifyPassword,
  signToken,
  verifySignedToken,
  tokenDigest,
  parseCookies
} = require('./_db');

const COOKIE_NAME = 'js_school_session';
const SESSION_TTL_SECONDS = 12 * 3600;

const _memCache = new Map();
function cacheGet(key) {
  const entry = _memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.exp) { _memCache.delete(key); return null; }
  return entry.val;
}
function cacheSet(key, val, ttlMs = 15000) {
  if (_memCache.size > 200) _memCache.clear();
  _memCache.set(key, { val, exp: Date.now() + ttlMs });
}
function cacheInvalidate(prefix) {
  for (const k of _memCache.keys()) {
    if (k.startsWith(prefix)) _memCache.delete(k);
  }
}

async function getCachedPlans(sb) {
  const hit = cacheGet('plans');
  if (hit) return hit;
  const { data } = await sb.from('subscription_plans').select('*').order('id');
  const plans = data || [];
  cacheSet('plans', plans, 30000);
  return plans;
}

async function getCachedSchoolMeta(sb, schoolId) {
  const key = `school_meta:${schoolId}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const { data } = await sb
    .from('schools')
    .select('id, school_code, name, city, district, board, status, subscription_plan, custom_price_inr, billing_cycle, subscription_expires_at')
    .eq('id', schoolId)
    .maybeSingle();
  if (data) cacheSet(key, data, 15000);
  return data;
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.end(JSON.stringify(payload));
}

function gradeForPct(pct) {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 35) return 'D';
  return 'F';
}

function computeStudentResults(marks) {
  const bySem = {};
  (marks || []).forEach((m) => {
    const sem = m.semester;
    if (!bySem[sem]) bySem[sem] = { semester: sem, subjects: [], obtained: 0, max_marks: 0 };
    bySem[sem].subjects.push(m);
    bySem[sem].obtained += Number(m.marks_obtained || 0);
    bySem[sem].max_marks += Number(m.max_marks || 0);
  });
  const semesters = Object.values(bySem).map((s) => {
    const pct = s.max_marks > 0 ? Number(((s.obtained / s.max_marks) * 100).toFixed(2)) : 0;
    return { ...s, percentage: pct, grade: gradeForPct(pct), result_status: pct >= 35 ? 'PASS' : 'NEEDS IMPROVEMENT' };
  });
  const totalObt = semesters.reduce((a, b) => a + b.obtained, 0);
  const totalMax = semesters.reduce((a, b) => a + b.max_marks, 0);
  const overallPct = totalMax > 0 ? Number(((totalObt / totalMax) * 100).toFixed(2)) : 0;
  return {
    semesters,
    overall: {
      obtained: totalObt,
      max_marks: totalMax,
      percentage: overallPct,
      grade: gradeForPct(overallPct),
      result_status: totalMax > 0 ? (overallPct >= 35 ? 'PASS' : 'NEEDS IMPROVEMENT') : 'PENDING'
    }
  };
}

function sanitizeUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    school_id: u.school_id,
    branch_id: u.branch_id,
    branch_name: u.branch_name || null,
    branch_code: u.branch_code || null,
    assigned_class_id: u.assigned_class_id,
    school_code: u.school_code || null,
    school_name: u.school_name || null,
    school_city: u.school_city || null,
    school_district: u.school_district || null,
    school_board: u.school_board || null,
    subscription_plan: u.subscription_plan || null,
    subscription_price: u.subscription_price ?? null,
    subscription_billing_cycle: u.subscription_billing_cycle || 'Yearly',
    subscription_expires_at: u.subscription_expires_at || null,
    school_wallpaper: u.school_wallpaper || '',
    username: u.username,
    full_name: u.full_name,
    email: u.email,
    phone: u.phone,
    subject_specialty: u.subject_specialty || '',
    qualification: u.qualification || '',
    experience_years: u.experience_years || 0,
    role: u.role
  };
}

async function currentSessionUser(req, sb) {
  const cookies = parseCookies(req);
  const rawToken = verifySignedToken(cookies[COOKIE_NAME]);
  if (!rawToken) return null;

  const digest = tokenDigest(rawToken);
  const { data: sess } = await sb
    .from('sessions')
    .select('id, user_id, expires_at')
    .eq('token_hash', digest)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (!sess) return null;

  const { data: u } = await sb.from('users').select('*').eq('id', sess.user_id).maybeSingle();
  if (!u || !u.is_active) return null;

  const [sc, br] = await Promise.all([
    u.school_id ? getCachedSchoolMeta(sb, u.school_id) : Promise.resolve(null),
    u.branch_id ? sb.from('school_branches').select('name, branch_code').eq('id', u.branch_id).maybeSingle().then(r => r.data) : Promise.resolve(null)
  ]);

  if (u.school_id) {
    if (!sc || (u.role !== 'super_admin' && sc.status !== 'active')) return null;
    u.school_code = sc.school_code;
    u.school_name = sc.name;
    u.school_city = sc.city;
    u.school_district = sc.district;
    u.school_board = sc.board;
    u.subscription_plan = sc.subscription_plan;
    u.subscription_billing_cycle = sc.billing_cycle || 'Yearly';
    u.subscription_expires_at = sc.subscription_expires_at || null;
    if (sc.custom_price_inr !== null && sc.custom_price_inr !== undefined && sc.custom_price_inr !== '') {
      u.subscription_price = Number(sc.custom_price_inr);
    }
    u.school_wallpaper = '';
  }
  if (br) {
    u.branch_name = br.name;
    u.branch_code = br.branch_code;
  }
  return u;
}

async function logAudit(sb, schoolId, user, action, details) {
  const actor = user ? `${user.username} (${user.role})` : 'system';
  await sb.from('audit_logs').insert({
    school_id: schoolId || null,
    user_id: user ? user.id : null,
    actor_label: actor,
    action,
    details: String(details || '')
  });
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve(null); }
    });
  });
}

module.exports = async function handler(req, res) {
  try {
    const sb = getSupabase();
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const path = urlObj.searchParams.get('__path') || urlObj.pathname;
    urlObj.searchParams.delete('__path');
    const query = Object.fromEntries(urlObj.searchParams.entries());
    const method = req.method.toUpperCase();

    if (method === 'GET' && path === '/api/health') {
      return sendJson(res, 200, { ok: true, service: 'edu.just-say.in School PMS (Supabase + Vercel)', time: new Date().toISOString() });
    }

    // ==================== AUTH ====================
    if (method === 'POST' && path === '/api/auth/login') {
      const body = await readBody(req);
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      const mode = String(body.mode || '').trim();
      const username = String(body.username || '').trim().toLowerCase();
      const password = String(body.password || '');
      const schoolCode = String(body.school_code || '').trim().toUpperCase();

      if (!username || !password) return sendJson(res, 400, { error: 'Username and password are required.' });

      let user = null;
      if (mode === 'super_admin') {
        let { data } = await sb.from('users').select('*').is('school_id', null).ilike('username', username).eq('role', 'super_admin').maybeSingle();
        if (!data && username.includes('@')) {
          const resByEmail = await sb.from('users').select('*').is('school_id', null).ilike('email', username).eq('role', 'super_admin').maybeSingle();
          data = resByEmail.data;
        }
        user = data;
      } else {
        if (!schoolCode) return sendJson(res, 400, { error: 'School ID is required for school login.' });
        const { data: sc } = await sb.from('schools').select('*').ilike('school_code', schoolCode).maybeSingle();
        if (!sc) return sendJson(res, 401, { error: 'Invalid credentials or School ID.' });
        const { data: u } = await sb.from('users').select('*').eq('school_id', sc.id).ilike('username', username).maybeSingle();
        if (u) {
          user = { ...u, school_code: sc.school_code, school_name: sc.name, school_city: sc.city, school_district: sc.district, school_board: sc.board, school_status: sc.status, subscription_plan: sc.subscription_plan, school_wallpaper: sc.wallpaper_data || '' };
        }
      }

      if (!user) return sendJson(res, 401, { error: 'Invalid credentials or School ID.' });
      if (!user.is_active) return sendJson(res, 403, { error: 'This user account is deactivated.' });
      if (user.role !== 'super_admin' && user.school_status !== 'active') {
        return sendJson(res, 403, { error: 'This School ID is currently suspended.' });
      }
      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        return sendJson(res, 429, { error: 'Too many failed attempts. Account locked for 5 minutes.' });
      }

      if (!verifyPassword(password, user.password_hash)) {
        const attempts = Number(user.failed_attempts || 0) + 1;
        const patch = attempts >= 5
          ? { failed_attempts: attempts, locked_until: new Date(Date.now() + 5 * 60000).toISOString() }
          : { failed_attempts: attempts };
        await sb.from('users').update(patch).eq('id', user.id);
        return sendJson(res, attempts >= 5 ? 429 : 401, { error: attempts >= 5 ? 'Account locked for 5 minutes.' : 'Invalid password.' });
      }

      await sb.from('users').update({ failed_attempts: 0, locked_until: null, last_login_at: new Date().toISOString() }).eq('id', user.id);
      const rawToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();
      await sb.from('sessions').insert({
        token_hash: tokenDigest(rawToken),
        user_id: user.id,
        ip_address: String(req.headers['x-forwarded-for'] || ''),
        user_agent: String(req.headers['user-agent'] || '').slice(0, 200),
        expires_at: expiresAt
      });

      if (user.branch_id) {
        const { data: br } = await sb.from('school_branches').select('name, branch_code').eq('id', user.branch_id).maybeSingle();
        if (br) { user.branch_name = br.name; user.branch_code = br.branch_code; }
      }
      await logAudit(sb, user.school_id, user, 'LOGIN_SUCCESS', 'Signed in via Vercel/Supabase');
      const signed = signToken(rawToken);
      const isProd = process.env.VERCEL_ENV === 'production' || process.env.NODE_ENV === 'production';
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${isProd ? '; Secure' : ''}`);
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      const cookies = parseCookies(req);
      const rawToken = verifySignedToken(cookies[COOKIE_NAME]);
      if (rawToken) await sb.from('sessions').delete().eq('token_hash', tokenDigest(rawToken));
      res.setHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'GET' && path === '/api/auth/me') {
      const user = await currentSessionUser(req, sb);
      if (!user) return sendJson(res, 401, { error: 'Not authenticated' });
      if (user.school_id) {
        const [{ data: wp }, plans] = await Promise.all([
          sb.from('schools').select('wallpaper_data').eq('id', user.school_id).maybeSingle(),
          user.subscription_price == null ? getCachedPlans(sb) : Promise.resolve([])
        ]);
        if (wp) user.school_wallpaper = wp.wallpaper_data || '';
        if (user.subscription_price == null && plans.length) {
          const planRow = plans.find(p => p.plan_name === user.subscription_plan);
          if (planRow) {
            user.subscription_price = Number(planRow.price_inr);
            if (!user.subscription_billing_cycle) user.subscription_billing_cycle = planRow.billing_cycle;
          }
        }
      }
      return sendJson(res, 200, { user: sanitizeUser(user) });
    }

    if (method === 'POST' && path === '/api/auth/change-password') {
      const user = await currentSessionUser(req, sb);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      const body = await readBody(req);
      if (!body || String(body.new_password || '').length < 8) {
        return sendJson(res, 400, { error: 'New password must be at least 8 characters.' });
      }
      if (!verifyPassword(String(body.current_password || ''), user.password_hash)) {
        return sendJson(res, 400, { error: 'Current password is incorrect.' });
      }
      await sb.from('users').update({ password_hash: hashPassword(String(body.new_password)) }).eq('id', user.id);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && path === '/api/auth/forgot-password') {
      const body = await readBody(req);
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      const mode = String(body.mode || 'school').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const schoolCode = String(body.school_code || '').trim().toUpperCase();
      if (!email) return sendJson(res, 400, { error: 'Registered email address is required.' });

      let user = null;
      if (mode === 'super_admin') {
        const { data } = await sb.from('users').select('id, school_id, username, full_name, email, role').is('school_id', null).ilike('email', email).eq('role', 'super_admin').maybeSingle();
        user = data;
      } else {
        if (!schoolCode) return sendJson(res, 400, { error: 'School ID is required.' });
        const { data: sc } = await sb.from('schools').select('id').ilike('school_code', schoolCode).maybeSingle();
        if (sc) {
          const { data } = await sb.from('users').select('id, school_id, username, full_name, email, role').eq('school_id', sc.id).ilike('email', email).maybeSingle();
          user = data;
        }
      }

      if (!user) {
        return sendJson(res, 200, { ok: true, message: 'If an account with that email exists, a password reset link has been sent.' });
      }

      const rawToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await sb.from('password_resets').insert({
        user_id: user.id,
        token_hash: tokenDigest(rawToken),
        expires_at: expiresAt
      });

      const proto = req.headers['x-forwarded-proto'] || 'https';
      const host = req.headers.host || 'edu-just-say-in-school-pms.vercel.app';
      const resetUrl = `${proto}://${host}/?reset_token=${rawToken}`;

      const resendKey = process.env.RESEND_API_KEY;
      if (!resendKey) {
        return sendJson(res, 503, { error: 'Email delivery is not configured yet. Please add RESEND_API_KEY in Vercel Environment Variables (or ask your admin to reset your password).' });
      }

      const fromEmail = process.env.RESEND_FROM || 'edu.just-say.in <onboarding@resend.dev>';
      const mailRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [user.email],
          subject: 'Reset Your Password — edu.just-say.in',
          html: `<p>Hello ${user.full_name},</p><p>Click the link below to reset your password for <strong>edu.just-say.in</strong> (valid for 15 minutes):</p><p><a href="${resetUrl}">${resetUrl}</a></p><p>If you did not request this, you can safely ignore this email.</p>`
        })
      });
      if (!mailRes.ok) {
        const errTxt = await mailRes.text();
        return sendJson(res, 502, { error: `Failed to send reset email: ${errTxt}` });
      }

      await logAudit(sb, user.school_id, user, 'PASSWORD_RESET_EMAIL_SENT', `Sent reset link to ${user.email}`);
      return sendJson(res, 200, { ok: true, message: 'Password reset link has been sent to your registered email address.' });
    }

    if (method === 'POST' && path === '/api/auth/reset-password') {
      const body = await readBody(req);
      if (!body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
      const token = String(body.token || '').trim();
      const newPw = String(body.new_password || '');
      if (!token || newPw.length < 8) {
        return sendJson(res, 400, { error: 'Valid reset token and new password (min 8 characters) are required.' });
      }

      const { data: pr } = await sb
        .from('password_resets')
        .select('id, user_id, expires_at, used_at')
        .eq('token_hash', tokenDigest(token))
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString())
        .maybeSingle();
      if (!pr) return sendJson(res, 400, { error: 'Reset link is invalid or has expired.' });

      await sb.from('users').update({
        password_hash: hashPassword(newPw),
        failed_attempts: 0,
        locked_until: null
      }).eq('id', pr.user_id);
      await sb.from('password_resets').update({ used_at: new Date().toISOString() }).eq('id', pr.id);
      await logAudit(sb, null, { id: pr.user_id, username: 'user', role: 'reset' }, 'PASSWORD_RESET_COMPLETED', 'Password reset via email token');
      return sendJson(res, 200, { ok: true, message: 'Password has been reset successfully. You can now sign in.' });
    }

    // ==================== PUBLIC SHARED RESULT LINK ====================
    const pubMatch = path.match(/^\/api\/public\/result\/([a-f0-9]+)$/i);
    if (method === 'GET' && pubMatch) {
      const { data: sr } = await sb.from('shared_results').select('*').eq('share_token', pubMatch[1]).maybeSingle();
      if (!sr) return sendJson(res, 404, { error: 'Shared result link not found.' });
      const [{ data: student }, { data: school }, { data: marks }, { data: activities }, { data: feedback }] = await Promise.all([
        sb.from('students').select('*').eq('id', sr.student_id).maybeSingle(),
        sb.from('schools').select('school_code, name, city, district, board, address, principal_name').eq('id', sr.school_id).maybeSingle(),
        sb.from('student_marks').select('*').eq('student_id', sr.student_id).order('semester').order('subject'),
        sb.from('student_activities').select('*').eq('student_id', sr.student_id).order('id', { ascending: false }),
        sb.from('student_feedback').select('*').eq('student_id', sr.student_id).order('id', { ascending: false })
      ]);
      if (!student) return sendJson(res, 404, { error: 'Student not found.' });
      return sendJson(res, 200, { school, student, marks: marks || [], activities: activities || [], feedback: feedback || [], results: computeStudentResults(marks) });
    }

    // ==================== SUPER ADMIN ROUTES ====================
    if (path.startsWith('/api/admin/')) {
      const user = await currentSessionUser(req, sb);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      if (user.role !== 'super_admin') return sendJson(res, 403, { error: 'Forbidden' });

      if (method === 'PATCH' && path === '/api/admin/account') {
        const body = await readBody(req);
        if (!body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        if (!verifyPassword(String(body.current_password || ''), user.password_hash)) {
          return sendJson(res, 400, { error: 'Current password is required and must match.' });
        }
        const nextUsername = String(body.username || user.username).trim().toLowerCase();
        const nextEmail = String(body.email || user.email || '').trim().toLowerCase();
        const nextName = String(body.full_name || user.full_name || '').trim();
        if (!nextUsername || !nextEmail || !nextEmail.includes('@')) {
          return sendJson(res, 400, { error: 'Valid username and email address are required.' });
        }
        const patch = { username: nextUsername, email: nextEmail, full_name: nextName || user.full_name };
        const newPw = String(body.new_password || '');
        if (newPw) {
          if (newPw.length < 8) return sendJson(res, 400, { error: 'New password must be at least 8 characters.' });
          patch.password_hash = hashPassword(newPw);
        }
        const { data: updated, error } = await sb.from('users').update(patch).eq('id', user.id).select().single();
        if (error) return sendJson(res, 400, { error: error.message });
        return sendJson(res, 200, { ok: true, user: sanitizeUser(updated) });
      }

      if (method === 'GET' && path === '/api/admin/overview') {
        const [{ data: schools }, { count: bCount }, { count: rCount }, { count: tCount }] = await Promise.all([
          sb.from('schools').select('district, status'),
          sb.from('buildings').select('*', { count: 'exact', head: true }),
          sb.from('rooms').select('*', { count: 'exact', head: true }),
          sb.from('maintenance_tickets').select('*', { count: 'exact', head: true }).in('status', ['Open', 'In Progress'])
        ]);
        const distMap = {};
        (schools || []).forEach((s) => { distMap[s.district] = (distMap[s.district] || 0) + 1; });
        return sendJson(res, 200, {
          total_schools: (schools || []).length,
          active_schools: (schools || []).filter(s => s.status === 'active').length,
          total_buildings: bCount || 0,
          total_rooms: rCount || 0,
          total_assets: 0,
          open_tickets: tCount || 0,
          districts: Object.entries(distMap).map(([district, school_count]) => ({ district, school_count }))
        });
      }

      if (method === 'GET' && path === '/api/admin/plans') {
        const plans = await getCachedPlans(sb);
        return sendJson(res, 200, { plans });
      }

      const patchPlan = path.match(/^\/api\/admin\/plans\/(\d+)$/);
      if (method === 'PATCH' && patchPlan) {
        const body = await readBody(req);
        if (!body) return sendJson(res, 400, { error: 'Invalid JSON payload' });
        const patch = { updated_at: new Date().toISOString() };
        if (body.price_inr !== undefined) patch.price_inr = Number(body.price_inr) || 0;
        if (body.billing_cycle) patch.billing_cycle = String(body.billing_cycle);
        if (body.max_branches !== undefined) patch.max_branches = Math.max(1, Number(body.max_branches) || 1);
        if (body.max_students !== undefined) patch.max_students = Math.max(1, Number(body.max_students) || 100);
        if (body.description !== undefined) patch.description = String(body.description || '');
        const { data: updated, error } = await sb.from('subscription_plans').update(patch).eq('id', Number(patchPlan[1])).select().single();
        if (error) return sendJson(res, 400, { error: error.message });
        cacheInvalidate('plans');
        return sendJson(res, 200, { plan: updated });
      }

      if (method === 'GET' && path === '/api/admin/schools') {
        const [{ data: schools }, plans] = await Promise.all([
          sb.from('schools').select('id, school_code, name, board, city, district, address, pincode, principal_name, contact_phone, contact_email, status, subscription_plan, custom_price_inr, billing_cycle, subscription_expires_at, created_at').order('created_at', { ascending: false }),
          getCachedPlans(sb)
        ]);
        const planMap = {};
        (plans || []).forEach(p => { planMap[p.plan_name] = p; });
        const enriched = (schools || []).map(s => {
          const p = planMap[s.subscription_plan] || null;
          const effPrice = (s.custom_price_inr !== null && s.custom_price_inr !== undefined) ? Number(s.custom_price_inr) : (p ? Number(p.price_inr) : 0);
          return { ...s, effective_price_inr: effPrice, plan_billing_cycle: s.billing_cycle || (p ? p.billing_cycle : 'Yearly') };
        });
        return sendJson(res, 200, { schools: enriched });
      }

      if (method === 'POST' && path === '/api/admin/schools') {
        const body = await readBody(req);
        const name = String(body.name || '').trim();
        const city = String(body.city || '').trim();
        const adminUsername = String(body.admin_username || '').trim().toLowerCase();
        const adminPassword = String(body.admin_password || '');
        if (!name || !city || !adminUsername || adminPassword.length < 6) {
          return sendJson(res, 400, { error: 'School name, city, admin username, and password (min 6 chars) are required.' });
        }
        let schoolCode = String(body.school_code || '').trim().toUpperCase();
        if (!schoolCode) {
          schoolCode = `${city.slice(0, 3).toUpperCase()}-SCH-${String(Math.floor(100 + Math.random() * 899))}`;
        }
        const { data: created, error } = await sb.from('schools').insert({
          school_code: schoolCode,
          name,
          board: body.board || 'CBSE',
          city,
          district: body.district || 'Kanpur Nagar',
          address: body.address || '',
          pincode: body.pincode || '',
          principal_name: body.admin_name || '',
          contact_phone: body.contact_phone || '',
          contact_email: body.contact_email || '',
          subscription_plan: body.subscription_plan || 'Campus Pro'
        }).select().single();
        if (error) return sendJson(res, 409, { error: error.message });

        await sb.from('users').insert({
          school_id: created.id,
          username: adminUsername,
          full_name: body.admin_name || `${name} Admin`,
          email: body.contact_email || '',
          phone: body.contact_phone || '',
          role: 'school_admin',
          password_hash: hashPassword(adminPassword)
        });
        await logAudit(sb, created.id, user, 'SCHOOL_CREATED', `Created school ${schoolCode}`);
        return sendJson(res, 201, { school: created, credentials: { school_code: schoolCode, username: adminUsername } });
      }

      const patchSch = path.match(/^\/api\/admin\/schools\/(\d+)$/);
      if (method === 'PATCH' && patchSch) {
        const body = await readBody(req);
        const patch = {};
        if (body.status) patch.status = body.status;
        if (body.subscription_plan) patch.subscription_plan = String(body.subscription_plan);
        if (Object.prototype.hasOwnProperty.call(body, 'custom_price_inr')) {
          patch.custom_price_inr = (body.custom_price_inr === '' || body.custom_price_inr === null) ? null : Number(body.custom_price_inr);
        }
        if (body.billing_cycle) patch.billing_cycle = String(body.billing_cycle);
        if (Object.prototype.hasOwnProperty.call(body, 'subscription_expires_at')) {
          patch.subscription_expires_at = body.subscription_expires_at || null;
        }
        const { data: updated, error } = await sb.from('schools').update(patch).eq('id', Number(patchSch[1])).select().single();
        if (error) return sendJson(res, 400, { error: error.message });
        cacheInvalidate(`school_meta:${patchSch[1]}`);
        return sendJson(res, 200, { school: updated });
      }

      const resetPw = path.match(/^\/api\/admin\/schools\/(\d+)\/reset-password$/);
      if (method === 'POST' && resetPw) {
        const body = await readBody(req);
        const { data: adm } = await sb.from('users').select('id, username').eq('school_id', Number(resetPw[1])).eq('role', 'school_admin').order('id').limit(1).maybeSingle();
        if (!adm) return sendJson(res, 404, { error: 'School admin not found' });
        await sb.from('users').update({ password_hash: hashPassword(String(body.new_password || '')), failed_attempts: 0, locked_until: null }).eq('id', adm.id);
        return sendJson(res, 200, { ok: true, message: `Password reset for ${adm.username}` });
      }

      if (method === 'GET' && path === '/api/admin/audit-logs') {
        const { data: logs } = await sb.from('audit_logs').select('*').order('id', { ascending: false }).limit(60);
        return sendJson(res, 200, { logs: logs || [] });
      }
      return sendJson(res, 404, { error: 'Admin endpoint not found' });
    }

    // ==================== SCHOOL ROUTES ====================
    if (path.startsWith('/api/school/')) {
      const user = await currentSessionUser(req, sb);
      if (!user) return sendJson(res, 401, { error: 'Authentication required' });
      if (!['school_admin', 'facility_manager', 'class_teacher', 'subject_teacher', 'property_head'].includes(user.role)) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const sid = user.school_id;

      if (method === 'GET' && path === '/api/school/dashboard') {
        const [{ data: school }, { count: buildings }, { data: rooms }, { data: assets }, { data: tickets }, { count: students }, { count: pendingTasks }] = await Promise.all([
          sb.from('schools').select('id, school_code, name, board, city, district, address, status, subscription_plan').eq('id', sid).single(),
          sb.from('buildings').select('*', { count: 'exact', head: true }).eq('school_id', sid),
          sb.from('rooms').select('capacity, condition').eq('school_id', sid),
          sb.from('assets').select('quantity, value_inr').eq('school_id', sid),
          sb.from('maintenance_tickets').select('id, title, status, priority, category, reported_by, created_at').eq('school_id', sid).order('id', { ascending: false }),
          sb.from('students').select('*', { count: 'exact', head: true }).eq('school_id', sid).eq('status', 'Active'),
          sb.from('student_communications').select('*', { count: 'exact', head: true }).eq('school_id', sid).in('status', ['Pending', 'Scheduled', 'In Progress'])
        ]);
        const condMap = {};
        (rooms || []).forEach((r) => { condMap[r.condition] = (condMap[r.condition] || 0) + 1; });
        const openTickets = (tickets || []).filter(t => ['Open', 'In Progress'].includes(t.status));
        return sendJson(res, 200, {
          school,
          kpis: {
            buildings: buildings || 0,
            rooms: (rooms || []).length,
            total_capacity: (rooms || []).reduce((a, r) => a + Number(r.capacity || 0), 0),
            assets_qty: (assets || []).reduce((a, x) => a + Number(x.quantity || 0), 0),
            assets_value_inr: (assets || []).reduce((a, x) => a + Number(x.value_inr || 0), 0),
            open_tickets: openTickets.length,
            urgent_tickets: openTickets.filter(t => ['High', 'Urgent'].includes(t.priority)).length,
            fire_alerts: 0,
            students: students || 0,
            pending_student_tasks: pendingTasks || 0
          },
          room_conditions: Object.entries(condMap).map(([condition, count]) => ({ condition, count })),
          recent_tickets: (tickets || []).slice(0, 6)
        });
      }

      if (method === 'GET' && path === '/api/school/profile') {
        const { data: school } = await sb.from('schools').select('*').eq('id', sid).single();
        return sendJson(res, 200, { school });
      }
      if (method === 'GET' && path === '/api/school/subscription') {
        const [{ data: school }, plans] = await Promise.all([
          sb.from('schools').select('school_code, name, status, subscription_plan, custom_price_inr, billing_cycle, subscription_expires_at').eq('id', sid).single(),
          getCachedPlans(sb)
        ]);
        const activePlan = (plans || []).find(p => p.plan_name === school?.subscription_plan) || null;
        const effectivePrice = (school?.custom_price_inr !== null && school?.custom_price_inr !== undefined)
          ? Number(school.custom_price_inr)
          : (activePlan ? Number(activePlan.price_inr) : 0);
        return sendJson(res, 200, {
          subscription: {
            school_code: school?.school_code,
            school_name: school?.name,
            status: school?.status,
            plan_name: school?.subscription_plan,
            price_inr: effectivePrice,
            custom_price_inr: school?.custom_price_inr,
            billing_cycle: school?.billing_cycle || activePlan?.billing_cycle || 'Yearly',
            expires_at: school?.subscription_expires_at || null,
            description: activePlan?.description || '',
            max_branches: activePlan?.max_branches || 1,
            max_students: activePlan?.max_students || 500
          },
          plans: plans || []
        });
      }
      if (method === 'PATCH' && path === '/api/school/profile') {
        if (!['school_admin', 'property_head'].includes(user.role)) return sendJson(res, 403, { error: 'Forbidden' });
        const body = await readBody(req);
        const patch = {};
        ['principal_name', 'contact_phone', 'contact_email', 'address', 'pincode', 'wallpaper_data'].forEach((k) => {
          if (Object.prototype.hasOwnProperty.call(body, k)) patch[k] = body[k];
        });
        const { data: school, error } = await sb.from('schools').update(patch).eq('id', sid).select().single();
        if (error) return sendJson(res, 400, { error: error.message });
        cacheInvalidate(`school_meta:${sid}`);
        return sendJson(res, 200, { school });
      }

      // Staff
      if (method === 'GET' && path === '/api/school/staff') {
        const { data: staff } = await sb.from('users').select('id, username, full_name, email, phone, role, assigned_class_id, branch_id, subject_specialty, qualification, is_active, created_at').eq('school_id', sid).order('id');
        return sendJson(res, 200, { staff: staff || [] });
      }
      if (method === 'POST' && path === '/api/school/staff') {
        if (!['school_admin', 'property_head'].includes(user.role)) return sendJson(res, 403, { error: 'Forbidden' });
        const body = await readBody(req);
        const { error } = await sb.from('users').insert({
          school_id: sid,
          branch_id: body.branch_id || user.branch_id || null,
          assigned_class_id: body.role === 'class_teacher' ? body.assigned_class_id : null,
          username: String(body.username || '').trim().toLowerCase(),
          full_name: String(body.full_name || '').trim(),
          email: body.email || '',
          phone: body.phone || '',
          subject_specialty: body.subject_specialty || '',
          qualification: body.qualification || '',
          role: body.role || 'facility_manager',
          password_hash: hashPassword(String(body.password || ''))
        });
        if (error) return sendJson(res, 400, { error: error.message });
        return sendJson(res, 201, { ok: true });
      }

      // Generic simple CRUD helper for buildings, rooms, assets, vendors, tickets, branches
      const simpleTables = {
        '/api/school/buildings': 'buildings',
        '/api/school/rooms': 'rooms',
        '/api/school/assets': 'assets',
        '/api/school/vendors': 'vendors',
        '/api/school/branches': 'school_branches'
      };
      if (simpleTables[path]) {
        const tbl = simpleTables[path];
        if (method === 'GET') {
          const { data } = await sb.from(tbl).select('*').eq('school_id', sid).order('id', { ascending: false });
          const key = path.split('/').pop();
          return sendJson(res, 200, { [key]: data || [] });
        }
        if (method === 'POST') {
          const body = await readBody(req);
          if (tbl === 'school_branches') {
            const { data: br, error } = await sb.from('school_branches').insert({
              school_id: sid, branch_code: String(body.branch_code || '').toUpperCase(),
              name: body.name, city: body.city || 'Kanpur', address: body.address || '',
              head_lead_name: body.head_lead_name || '', head_lead_phone: body.head_lead_phone || ''
            }).select().single();
            if (error) return sendJson(res, 400, { error: error.message });
            if (body.head_username && String(body.head_password || '').length >= 6) {
              await sb.from('users').insert({
                school_id: sid, branch_id: br.id, username: body.head_username.toLowerCase(),
                full_name: body.head_lead_name || body.name, phone: body.head_lead_phone || '',
                role: 'property_head', password_hash: hashPassword(body.head_password)
              });
            }
            return sendJson(res, 201, { ok: true });
          }
          const { error } = await sb.from(tbl).insert({ ...body, school_id: sid });
          if (error) return sendJson(res, 400, { error: error.message });
          return sendJson(res, 201, { ok: true });
        }
      }

      // Tickets
      if (method === 'GET' && path === '/api/school/tickets') {
        let q = sb.from('maintenance_tickets').select('*').eq('school_id', sid).order('id', { ascending: false });
        if (['class_teacher', 'subject_teacher'].includes(user.role)) q = q.eq('raised_by_user_id', user.id);
        const { data: tickets } = await q;
        return sendJson(res, 200, { tickets: tickets || [] });
      }
      if (method === 'POST' && path === '/api/school/tickets') {
        const body = await readBody(req);
        const { error } = await sb.from('maintenance_tickets').insert({
          school_id: sid, building_id: body.building_id || null, room_id: body.room_id || null,
          vendor_id: body.vendor_id || null, class_id: body.class_id || user.assigned_class_id || null,
          raised_by_user_id: user.id, title: body.title, category: body.category || 'Classroom Update',
          priority: body.priority || 'Medium', estimated_cost_inr: Number(body.estimated_cost_inr || 0),
          budget_status: 'Pending Budget', reported_by: body.reported_by || user.full_name, description: body.description || ''
        });
        if (error) return sendJson(res, 400, { error: error.message });
        return sendJson(res, 201, { ok: true });
      }
      const tkMatch = path.match(/^\/api\/school\/tickets\/(\d+)$/);
      if (method === 'PATCH' && tkMatch) {
        const body = await readBody(req);
        await sb.from('maintenance_tickets').update(body).eq('id', Number(tkMatch[1])).eq('school_id', sid);
        return sendJson(res, 200, { ok: true });
      }

      // Classes & Students
      if (method === 'GET' && path === '/api/school/classes') {
        let q = sb.from('school_classes').select('*').eq('school_id', sid).order('class_name').order('section');
        if (user.role === 'class_teacher' && user.assigned_class_id) q = q.eq('id', user.assigned_class_id);
        const { data: classes } = await q;
        const { data: students } = await sb.from('students').select('class_name, section').eq('school_id', sid).eq('status', 'Active');
        const out = (classes || []).map(c => ({
          ...c,
          student_count: (students || []).filter(s => s.class_name === c.class_name && s.section === c.section).length
        }));
        return sendJson(res, 200, { classes: out });
      }
      if (method === 'POST' && path === '/api/school/classes') {
        const body = await readBody(req);
        const { error } = await sb.from('school_classes').insert({ ...body, school_id: sid });
        if (error) return sendJson(res, 400, { error: error.message });
        return sendJson(res, 201, { ok: true });
      }
      const clsMatch = path.match(/^\/api\/school\/classes\/(\d+)$/);
      if (method === 'GET' && clsMatch) {
        const cid = Number(clsMatch[1]);
        if (user.role === 'class_teacher' && Number(user.assigned_class_id) !== cid) return sendJson(res, 403, { error: 'Forbidden' });
        const { data: cls } = await sb.from('school_classes').select('*').eq('id', cid).eq('school_id', sid).maybeSingle();
        if (!cls) return sendJson(res, 404, { error: 'Class not found' });
        const [{ data: students }, { data: papers }] = await Promise.all([
          sb.from('students').select('*').eq('school_id', sid).eq('class_name', cls.class_name).eq('section', cls.section).order('full_name'),
          sb.from('class_papers').select('*').eq('school_id', sid).eq('class_id', cid).order('id', { ascending: false })
        ]);
        return sendJson(res, 200, { school_class: cls, students: students || [], papers: papers || [] });
      }
      if (method === 'PATCH' && clsMatch) {
        const body = await readBody(req);
        await sb.from('school_classes').update(body).eq('id', Number(clsMatch[1])).eq('school_id', sid);
        return sendJson(res, 200, { ok: true });
      }

      // 1-Click Notify Parents
      const notifyMatch = path.match(/^\/api\/school\/classes\/(\d+)\/notify-parents$/);
      if (method === 'POST' && notifyMatch) {
        const cid = Number(notifyMatch[1]);
        const { data: cls } = await sb.from('school_classes').select('*').eq('id', cid).eq('school_id', sid).single();
        const body = await readBody(req);
        const { data: students } = await sb.from('students').select('id').eq('school_id', sid).eq('class_name', cls.class_name).eq('section', cls.section).eq('status', 'Active');
        if (!students || !students.length) return sendJson(res, 400, { error: 'No active students in this class.' });
        const rows = students.map(s => ({
          school_id: sid, student_id: s.id, item_type: body.item_type || 'Notice',
          title: body.title, description: body.description || '', scheduled_date: body.scheduled_date || '',
          priority: body.priority || 'Medium', status: body.item_type === 'PTM' ? 'Scheduled' : 'Pending',
          assigned_by: cls.class_teacher_name || user.full_name
        }));
        await sb.from('student_communications').insert(rows);
        return sendJson(res, 201, { ok: true, notified_count: rows.length });
      }

      // Students & Admissions
      if (method === 'GET' && path === '/api/school/students/lookup') {
        const adm = String(query.admission_no || '').trim().toUpperCase();
        if (!adm) return sendJson(res, 400, { error: 'Student ID (admission_no) is required.' });
        const { data: student } = await sb.from('students').select('*').eq('school_id', sid).ilike('admission_no', adm).maybeSingle();
        if (!student) return sendJson(res, 404, { error: `No student found with Student ID "${adm}".` });
        return sendJson(res, 200, { student });
      }
      if (method === 'GET' && path === '/api/school/students') {
        const cols = query.lite === '1'
          ? 'id, school_id, branch_id, admission_no, full_name, class_name, section, roll_number, dob, gender, blood_group, address, father_name, father_phone, father_occupation, mother_name, mother_phone, mother_occupation, guardian_name, guardian_phone, family_email, emergency_contact, admission_fee, tuition_fee, other_fee, discount_amount, total_paid, payment_mode, receipt_no, payment_date, fee_notes, status, created_at'
          : '*';
        const { data: students } = await sb.from('students').select(cols).eq('school_id', sid).order('id', { ascending: false });
        return sendJson(res, 200, { students: students || [] });
      }
      if (method === 'POST' && path === '/api/school/students') {
        const body = await readBody(req);
        const fname = String(body.full_name || '').trim();
        if (!fname) return sendJson(res, 400, { error: 'Student full name is required.' });
        let adm = String(body.admission_no || '').trim().toUpperCase();
        let receiptNo = String(body.receipt_no || '').trim().toUpperCase();
        if (!adm || !receiptNo) {
          const { count } = await sb.from('students').select('*', { count: 'exact', head: true }).eq('school_id', sid);
          const prefix = String(user.school_code || 'STU').split('-')[1] || 'STU';
          if (!adm) adm = `${prefix}-${new Date().getFullYear()}-${String(101 + Number(count || 0))}`;
          if (!receiptNo) receiptNo = `RCPT-${new Date().getFullYear()}-${String(1001 + Number(count || 0))}`;
        }
        const admFee = Number(body.admission_fee || 0) || 0;
        const tuiFee = Number(body.tuition_fee || 0) || 0;
        const othFee = Number(body.other_fee || 0) || 0;
        const discAmt = Number(body.discount_amount || 0) || 0;
        const netCalc = Math.max(0, admFee + tuiFee + othFee - discAmt);
        const totalPaid = body.total_paid !== undefined && body.total_paid !== '' ? (Number(body.total_paid) || 0) : netCalc;
        const { data: created, error } = await sb.from('students').insert({
          ...body,
          admission_no: adm,
          full_name: fname,
          class_name: body.class_name || 'Admission Pool',
          section: body.section || 'A',
          admission_fee: admFee,
          tuition_fee: tuiFee,
          other_fee: othFee,
          discount_amount: discAmt,
          total_paid: totalPaid,
          payment_mode: String(body.payment_mode || 'Cash'),
          receipt_no: receiptNo,
          payment_date: new Date().toISOString(),
          fee_notes: String(body.fee_notes || ''),
          school_id: sid
        }).select().single();
        if (error) return sendJson(res, 400, { error: error.message });
        return sendJson(res, 201, { ok: true, student: created, admission_no: adm, receipt_no: receiptNo });
      }
      const enrollMatch = path.match(/^\/api\/school\/classes\/(\d+)\/enroll-by-id$/);
      if (method === 'POST' && enrollMatch) {
        const cid = Number(enrollMatch[1]);
        if (user.role === 'class_teacher' && Number(user.assigned_class_id) !== cid) return sendJson(res, 403, { error: 'Forbidden' });
        const { data: cls } = await sb.from('school_classes').select('*').eq('id', cid).eq('school_id', sid).maybeSingle();
        if (!cls) return sendJson(res, 404, { error: 'Class not found' });
        const body = await readBody(req);
        const adm = String(body.admission_no || '').trim().toUpperCase();
        if (!adm) return sendJson(res, 400, { error: 'Student ID is required.' });
        const { data: st } = await sb.from('students').select('*').eq('school_id', sid).ilike('admission_no', adm).maybeSingle();
        if (!st) return sendJson(res, 404, { error: `No student found with Student ID "${adm}".` });
        const patch = { class_name: cls.class_name, section: cls.section };
        if (body.roll_number) patch.roll_number = String(body.roll_number).trim();
        const { data: updated } = await sb.from('students').update(patch).eq('id', st.id).eq('school_id', sid).select().single();
        return sendJson(res, 200, { ok: true, student: updated });
      }
      const stMatch = path.match(/^\/api\/school\/students\/(\d+)$/);
      if (method === 'GET' && stMatch) {
        const stId = Number(stMatch[1]);
        const [{ data: student }, { data: communications }, { data: feedback }, { data: marks }, { data: activities }] = await Promise.all([
          sb.from('students').select('*').eq('id', stId).eq('school_id', sid).maybeSingle(),
          sb.from('student_communications').select('*').eq('student_id', stId).order('id', { ascending: false }),
          sb.from('student_feedback').select('*').eq('student_id', stId).order('id', { ascending: false }),
          sb.from('student_marks').select('*').eq('student_id', stId).order('semester').order('subject'),
          sb.from('student_activities').select('*').eq('student_id', stId).order('id', { ascending: false })
        ]);
        if (!student) return sendJson(res, 404, { error: 'Student not found' });
        const results = computeStudentResults(marks);
        const actPts = (activities || []).reduce((a, x) => a + Number(x.score_points || 0), 0);
        const perfScore = Number((results.overall.percentage + Math.min(actPts * 0.25, 15)).toFixed(2));
        return sendJson(res, 200, { student, communications: communications || [], feedback: feedback || [], marks: marks || [], activities: activities || [], results, performance_score: perfScore, activity_points: actPts });
      }
      if (method === 'PATCH' && stMatch) {
        const body = await readBody(req);
        await sb.from('students').update(body).eq('id', Number(stMatch[1])).eq('school_id', sid);
        return sendJson(res, 200, { ok: true });
      }

      // Papers, Feedback, Marks, Activities, Communications, Share Result
      const subRes = path.match(/^\/api\/school\/(classes|students)\/(\d+)\/(papers|feedback|marks|activities|communications|share-result)$/);
      if (method === 'POST' && subRes) {
        const entityId = Number(subRes[2]);
        const action = subRes[3];
        const body = await readBody(req);
        if (action === 'papers') {
          await sb.from('class_papers').insert({ ...body, school_id: sid, class_id: entityId, created_by: user.full_name });
        } else if (action === 'feedback') {
          await sb.from('student_feedback').insert({ ...body, school_id: sid, student_id: entityId, teacher_name: user.full_name });
        } else if (action === 'marks') {
          await sb.from('student_marks').upsert({ ...body, school_id: sid, student_id: entityId, entered_by: user.full_name }, { onConflict: 'school_id,student_id,semester,subject' });
        } else if (action === 'activities') {
          await sb.from('student_activities').insert({ ...body, school_id: sid, student_id: entityId, recorded_by: user.full_name });
        } else if (action === 'communications') {
          await sb.from('student_communications').insert({ ...body, school_id: sid, student_id: entityId, assigned_by: user.full_name });
        } else if (action === 'share-result') {
          const { data: ex } = await sb.from('shared_results').select('share_token').eq('school_id', sid).eq('student_id', entityId).maybeSingle();
          const token = ex ? ex.share_token : crypto.randomBytes(12).toString('hex');
          if (!ex) await sb.from('shared_results').insert({ school_id: sid, student_id: entityId, share_token: token, created_by: user.full_name });
          return sendJson(res, 201, { share_token: token });
        }
        return sendJson(res, 201, { ok: true });
      }

      // Attendance
      if (path === '/api/school/attendance/teacher') {
        const attDate = query.date || new Date().toISOString().slice(0, 10);
        if (method === 'GET') {
          const { data: today } = await sb.from('teacher_attendance').select('*').eq('school_id', sid).eq('user_id', user.id).eq('att_date', attDate).maybeSingle();
          return sendJson(res, 200, { today, date: attDate });
        }
        if (method === 'POST') {
          const body = await readBody(req);
          await sb.from('teacher_attendance').upsert({ school_id: sid, user_id: user.id, att_date: body.att_date || attDate, status: body.status || 'Present', note: body.note || '', marked_at: new Date().toISOString() }, { onConflict: 'school_id,user_id,att_date' });
          return sendJson(res, 201, { ok: true });
        }
      }
      const clsAtt = path.match(/^\/api\/school\/classes\/(\d+)\/attendance$/);
      if (clsAtt) {
        const cid = Number(clsAtt[1]);
        const attDate = query.date || new Date().toISOString().slice(0, 10);
        const { data: cls } = await sb.from('school_classes').select('*').eq('id', cid).eq('school_id', sid).single();
        if (method === 'GET') {
          const [{ data: students }, { data: att }] = await Promise.all([
            sb.from('students').select('*').eq('school_id', sid).eq('class_name', cls.class_name).eq('section', cls.section).eq('status', 'Active'),
            sb.from('student_attendance').select('*').eq('class_id', cid).eq('att_date', attDate)
          ]);
          const attMap = Object.fromEntries((att || []).map(a => [a.student_id, a]));
          const rows = (students || []).map(s => ({
            student_id: s.id, admission_no: s.admission_no, full_name: s.full_name, roll_number: s.roll_number, photo_data: s.photo_data,
            father_phone: s.father_phone, mother_phone: s.mother_phone, emergency_contact: s.emergency_contact,
            att_status: attMap[s.id]?.status || null, absent_note: attMap[s.id]?.absent_note || ''
          }));
          return sendJson(res, 200, { school_class: cls, date: attDate, attendance: rows });
        }
        if (method === 'POST') {
          const body = await readBody(req);
          const recs = (body.records || []).map(r => ({
            school_id: sid, class_id: cid, student_id: r.student_id, att_date: body.att_date || attDate,
            status: r.status || 'Present', absent_note: r.absent_note || '', marked_by: user.full_name
          }));
          if (recs.length) await sb.from('student_attendance').upsert(recs, { onConflict: 'school_id,student_id,att_date' });
          return sendJson(res, 201, { ok: true, saved_count: recs.length });
        }
      }

      // Top Performers & Teacher Performance
      if (method === 'GET' && path === '/api/school/top-performers') {
        const [{ data: classes }, { data: students }, { data: marks }, { data: acts }] = await Promise.all([
          sb.from('school_classes').select('*').eq('school_id', sid).order('class_name'),
          sb.from('students').select('*').eq('school_id', sid).eq('status', 'Active'),
          sb.from('student_marks').select('student_id, marks_obtained, max_marks').eq('school_id', sid),
          sb.from('student_activities').select('student_id, score_points').eq('school_id', sid)
        ]);
        const out = (classes || []).map(c => {
          const clsStudents = (students || []).filter(s => s.class_name === c.class_name && s.section === c.section).map(s => {
            const sm = (marks || []).filter(m => m.student_id === s.id);
            const obt = sm.reduce((a, b) => a + Number(b.marks_obtained || 0), 0);
            const max = sm.reduce((a, b) => a + Number(b.max_marks || 0), 0);
            const acad = max > 0 ? Number(((obt / max) * 100).toFixed(2)) : 0;
            const apts = (acts || []).filter(a => a.student_id === s.id).reduce((a, b) => a + Number(b.score_points || 0), 0);
            return { ...s, academic_pct: acad, activity_pts: apts, performance_score: Number((acad + Math.min(apts * 0.25, 15)).toFixed(2)) };
          }).sort((a, b) => b.performance_score - a.performance_score).slice(0, 3);
          return { class_id: c.id, class_name: c.class_name, section: c.section, class_teacher_name: c.class_teacher_name, top_students: clsStudents };
        });
        return sendJson(res, 200, { classes: out });
      }

      if (method === 'GET' && path === '/api/school/teacher-performance') {
        const [{ data: classes }, { data: students }, { data: marks }] = await Promise.all([
          sb.from('school_classes').select('*').eq('school_id', sid),
          sb.from('students').select('id, class_name, section').eq('school_id', sid).eq('status', 'Active'),
          sb.from('student_marks').select('student_id, marks_obtained, max_marks').eq('school_id', sid)
        ]);
        const profiles = (classes || []).map(c => {
          const sts = (students || []).filter(s => s.class_name === c.class_name && s.section === c.section);
          const pcts = sts.map(s => {
            const sm = (marks || []).filter(m => m.student_id === s.id);
            const max = sm.reduce((a, b) => a + Number(b.max_marks || 0), 0);
            return max > 0 ? (sm.reduce((a, b) => a + Number(b.marks_obtained || 0), 0) / max) * 100 : 0;
          });
          const avg = pcts.length ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(2)) : 0;
          return { class_id: c.id, class_label: `${c.class_name} - ${c.section}`, teacher_name: c.class_teacher_name || 'Unassigned', student_count: sts.length, avg_academic_pct: avg, total_activity_pts: 0, teacher_score: avg, grade: gradeForPct(avg) };
        });
        return sendJson(res, 200, { teacher_profiles: profiles });
      }

      // Principal Attendance & Full Teacher Reports
      if (method === 'GET' && path === '/api/school/principal-reports') {
        if (!['school_admin', 'property_head'].includes(user.role)) return sendJson(res, 403, { error: 'Forbidden' });
        const attDate = query.date || new Date().toISOString().slice(0, 10);
        const [{ data: users }, { data: tAtt }, { data: classes }, { data: students }, { data: sAtt }, { data: marks }] = await Promise.all([
          sb.from('users').select('id, username, full_name, email, phone, role, assigned_class_id, subject_specialty, qualification, experience_years, is_active').eq('school_id', sid).in('role', ['class_teacher', 'subject_teacher']).order('id'),
          sb.from('teacher_attendance').select('*').eq('school_id', sid).order('att_date', { ascending: false }),
          sb.from('school_classes').select('*').eq('school_id', sid).order('class_name').order('section'),
          sb.from('students').select('id, full_name, roll_number, class_name, section, father_phone, status').eq('school_id', sid).eq('status', 'Active'),
          sb.from('student_attendance').select('*').eq('school_id', sid).eq('att_date', attDate),
          sb.from('student_marks').select('student_id, marks_obtained, max_marks').eq('school_id', sid)
        ]);

        const clsById = Object.fromEntries((classes || []).map(c => [c.id, c]));
        const teachers = (users || []).map(t => {
          const allAtt = (tAtt || []).filter(a => a.user_id === t.id);
          const todayRec = allAtt.find(a => String(a.att_date) === attDate);
          const cls = t.assigned_class_id ? clsById[t.assigned_class_id] : null;
          let perfScore = 0;
          if (cls) {
            const clsSts = (students || []).filter(s => s.class_name === cls.class_name && s.section === cls.section);
            const pcts = clsSts.map(s => {
              const sm = (marks || []).filter(m => m.student_id === s.id);
              const max = sm.reduce((a, b) => a + Number(b.max_marks || 0), 0);
              return max > 0 ? (sm.reduce((a, b) => a + Number(b.marks_obtained || 0), 0) / max) * 100 : 0;
            });
            perfScore = pcts.length ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(2)) : 0;
          }
          return {
            ...t,
            assigned_class_label: cls ? `${cls.class_name} - ${cls.section}` : 'All / Subject-Wise',
            today_status: todayRec ? todayRec.status : 'Not Marked',
            today_note: todayRec ? todayRec.note : '',
            marked_at: todayRec ? todayRec.marked_at : '',
            present_days: allAtt.filter(a => a.status === 'Present').length,
            half_days: allAtt.filter(a => a.status === 'Half-Day').length,
            leave_days: allAtt.filter(a => a.status === 'On Leave').length,
            performance_score: perfScore,
            grade: perfScore > 0 ? gradeForPct(perfScore) : '-'
          };
        });

        const sAttMap = Object.fromEntries((sAtt || []).map(a => [a.student_id, a]));
        const class_attendance = (classes || []).map(c => {
          const sts = (students || []).filter(s => s.class_name === c.class_name && s.section === c.section);
          let present = 0, absent = 0, late = 0, unmarked = 0;
          const absentees = [];
          sts.forEach(s => {
            const rec = sAttMap[s.id];
            if (!rec) { unmarked += 1; }
            else if (rec.status === 'Present') { present += 1; }
            else if (rec.status === 'Absent') {
              absent += 1;
              absentees.push({ full_name: s.full_name, roll_number: s.roll_number, status: 'Absent', absent_note: rec.absent_note || '', father_phone: s.father_phone || '' });
            } else if (rec.status === 'Late') {
              late += 1;
              absentees.push({ full_name: s.full_name, roll_number: s.roll_number, status: 'Late', absent_note: rec.absent_note || '', father_phone: s.father_phone || '' });
            }
          });
          const total = sts.length;
          const pct = total > 0 ? Number((((present + late) / total) * 100).toFixed(1)) : 0;
          return {
            class_id: c.id,
            class_name: c.class_name,
            section: c.section,
            class_teacher_name: c.class_teacher_name || 'Unassigned',
            total_students: total,
            present_count: present,
            absent_count: absent,
            late_count: late,
            unmarked_count: unmarked,
            attendance_pct: pct,
            absentees
          };
        });

        return sendJson(res, 200, { date: attDate, teachers, class_attendance });
      }

      // Subject Reports
      if (path === '/api/school/subject-reports') {
        if (method === 'GET') {
          const { data } = await sb.from('subject_reports').select('*, school_classes(class_name, section)').eq('school_id', sid).order('id', { ascending: false });
          const reports = (data || []).map(r => ({ ...r, class_name: r.school_classes?.class_name, section: r.school_classes?.section }));
          return sendJson(res, 200, { reports });
        }
        if (method === 'POST') {
          const body = await readBody(req);
          await sb.from('subject_reports').insert({ ...body, school_id: sid, teacher_name: user.full_name });
          return sendJson(res, 201, { ok: true });
        }
      }

      // Timetable
      if (method === 'GET' && path === '/api/school/timetable') {
        const [{ data: classes }, { data: periods }] = await Promise.all([
          sb.from('school_classes').select('*').eq('school_id', sid).order('class_name'),
          sb.from('class_timetable').select('*').eq('school_id', sid).order('period_number')
        ]);
        const coaches = (classes || []).map(c => ({ ...c, periods: (periods || []).filter(p => p.class_id === c.id) }));
        return sendJson(res, 200, { coaches });
      }
      const ttMatch = path.match(/^\/api\/school\/classes\/(\d+)\/timetable$/);
      if (method === 'POST' && ttMatch) {
        const body = await readBody(req);
        await sb.from('class_timetable').upsert({ ...body, school_id: sid, class_id: Number(ttMatch[1]) }, { onConflict: 'school_id,class_id,period_number' });
        return sendJson(res, 201, { ok: true });
      }

      // Live Notifications
      if (path === '/api/school/notifications') {
        if (method === 'GET') {
          const { data } = await sb.from('teacher_notifications').select('*').eq('school_id', sid).order('id', { ascending: false }).limit(25);
          return sendJson(res, 200, { notifications: data || [] });
        }
        if (method === 'POST') {
          const body = await readBody(req);
          await sb.from('teacher_notifications').insert({ ...body, school_id: sid, sent_by: user.full_name });
          return sendJson(res, 201, { ok: true });
        }
      }

      // Generic DELETE
      const delMatch = path.match(/^\/api\/school\/(buildings|rooms|assets|vendors|tickets|students|communications|papers|feedback|marks|activities)\/(\d+)$/);
      if (method === 'DELETE' && delMatch) {
        const tblMap = {
          buildings: 'buildings', rooms: 'rooms', assets: 'assets', vendors: 'vendors',
          tickets: 'maintenance_tickets', students: 'students', communications: 'student_communications',
          papers: 'class_papers', feedback: 'student_feedback', marks: 'student_marks', activities: 'student_activities'
        };
        await sb.from(tblMap[delMatch[1]]).delete().eq('id', Number(delMatch[2])).eq('school_id', sid);
        return sendJson(res, 200, { ok: true });
      }
    }

    return sendJson(res, 404, { error: 'API endpoint not found' });
  } catch (err) {
    console.error('[API ERROR]', err);
    return sendJson(res, 500, { error: err.message || 'Internal server error' });
  }
};
