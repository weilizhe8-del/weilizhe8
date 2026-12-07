import { createHash, randomBytes } from 'node:crypto';
import { matchesPassword, readCredential } from './password-key.js';

const cookieName = '__Host-desk_session';
const day = 86400;
const attemptWindow = 15 * 60_000;
const digest = value => createHash('sha256').update(value).digest('hex');
// With no-referrer, browsers send Origin: null even on same-origin form submissions.
const privateHeaders = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'same-origin' };

export function loginWithPassword(sql, raw, password, ip, remember) {
  const credential = readCredential(raw);
  if (!credential) return { status: 503 };
  const now = Date.now();
  sql.exec('CREATE TABLE IF NOT EXISTS login_attempts (bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL, until_ms INTEGER NOT NULL)');
  sql.exec('DELETE FROM login_attempts WHERE until_ms <= ?', now);
  const network = 'ip:' + digest(ip);
  for (const [key, limit] of [[network, 8], ['account', 60]]) {
    const [row] = sql.exec('SELECT attempts, until_ms FROM login_attempts WHERE bucket = ?', key);
    if (row && row.attempts >= limit) return { status: 429, retry: Math.ceil((row.until_ms - now) / 1000) };
  }
  if (!matchesPassword(password, credential)) {
    for (const key of [network, 'account']) {
      sql.exec('INSERT INTO login_attempts VALUES (?, 1, ?) ON CONFLICT(bucket) DO UPDATE SET attempts = attempts + 1', key, now + attemptWindow);
    }
    return { status: 401 };
  }
  sql.exec('DELETE FROM login_attempts WHERE bucket = ?', network);
  const token = randomBytes(32).toString('hex');
  const lifetime = remember ? 30 * day : day / 2;
  sql.exec('CREATE TABLE IF NOT EXISTS login_sessions (id TEXT PRIMARY KEY, epoch TEXT NOT NULL, until_ms INTEGER NOT NULL)');
  sql.exec('DELETE FROM login_sessions WHERE epoch != ? OR until_ms <= ?', credential.salt, now);
  sql.exec('INSERT INTO login_sessions VALUES (?, ?, ?)', digest(token), credential.salt, now + lifetime * 1000);
  return { status: 200, token, lifetime };
}

export function sessionAction(sql, raw, token, revoke) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const credential = readCredential(raw);
  if (!credential) return false;
  sql.exec('CREATE TABLE IF NOT EXISTS login_sessions (id TEXT PRIMARY KEY, epoch TEXT NOT NULL, until_ms INTEGER NOT NULL)');
  const id = digest(token);
  if (revoke) { sql.exec('DELETE FROM login_sessions WHERE id = ?', id); return false; }
  return Boolean([...sql.exec('SELECT 1 FROM login_sessions WHERE id = ? AND epoch = ? AND until_ms > ?', id, credential.salt, Date.now())].length);
}

function sessionCookie(token, maxAge) {
  return cookieName + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax' +
    (maxAge === undefined ? '' : '; Max-Age=' + maxAge);
}

function destination(value, origin) {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(value)) return '/';
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname.startsWith('//') || url.pathname.startsWith('/auth/')) return '/';
    return url.pathname + url.search + url.hash;
  } catch { return '/'; }
}
function escapeHtml(s) {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function redirect(location, cookie) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: location, ...(cookie && { 'Set-Cookie': cookie }) } });
}
function page({ next = '/', message = '', status = 200, account = false, retry }) {
  let body;
  if (status === 403) {
    const link = account ? '<a href="/auth/account">返回登录设备</a>' : '<a href="/auth/login">重新打开登录页</a>';
    body = '<h1>请重新打开工作台</h1><p role="alert">工作台无法确认这次提交的来源，请重新打开页面后再试。</p><p>' + link + '</p>';
  } else if (account) {
    body = '<h1>登录设备</h1><p>当前设备已登录学生工作台。</p><form method="post" action="/auth/logout"><button>退出此设备</button></form><p><a href="/">返回工作台</a></p>';
  } else {
    body = '<h1>登录课间</h1><form method="post" action="/auth/login"><input type="hidden" name="next" value="' + escapeHtml(next) +
    '"><input type="text" autocomplete="username" name="username" hidden value="课间工作台">' +
    '<label for="password">工作台密码</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required autofocus>' +
    '<label class="remember"><input type="checkbox" name="remember" value="yes">记住此设备 30 天</label>' +
    (message ? '<p role="alert">' + escapeHtml(message) + '</p>' : '') + '<button>登录</button></form>';
  }
  return new Response('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>课间 · 登录</title><style>*{box-sizing:border-box}body{margin:0;background:#f4f5f1;color:#213833;font:16px/1.55 system-ui,sans-serif;min-height:100svh;display:grid;place-items:center;padding:20px}main{width:min(100%,380px);padding:30px;background:white;border:1px solid #d9dfda;border-radius:16px}h1{font-size:26px;margin:0 0 24px}label{display:block;font-weight:600}input[type=password],button{width:100%;padding:12px;font:inherit;border-radius:8px}input[type=password]{margin-top:6px;border:1px solid #81918b}.remember{display:flex;align-items:center;gap:6px;font-weight:400;margin:16px 0}button{background:#22564a;color:white;border:0;cursor:pointer}a{color:#24574b}[role=alert]{color:#9d3024}</style><main>' + body + '</main></html>',
    { status, headers: { ...privateHeaders, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", ...(retry && { 'Retry-After': String(retry) }) } });
}

const reject = (status, error) => Response.json({error}, { status, headers: privateHeaders });
async function loginForm(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/x-www-form-urlencoded') return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for (;;) {
    const {done, value} = await reader.read();
    if (done) return new URLSearchParams(text + decoder.decode());
    size += value.byteLength;
    if (size > 8192) { await reader.cancel(); return null; }
    text += decoder.decode(value, {stream:true});
  }
}

// A successful result is the same per-email Durable Object used by the original desk.
export async function authenticate(request, env) {
  const url = new URL(request.url);
  const credential = readCredential(env.DESK_CREDENTIAL);
  if (!credential) return reject(503, '登录尚未配置');
  const desk = env.DESKS.getByName(credential.owner);
  const token = (request.headers.get('Cookie') || '').split(';').map(part => part.trim()).find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1) || '';
  const { pathname } = url;
  if (request.method === 'POST' && (pathname === '/auth/login' || pathname === '/auth/logout')) {
    if (request.headers.get('Origin') !== url.origin) return page({status:403, account:pathname === '/auth/logout'});
    if (pathname === '/auth/logout') {
      if (token) await desk.passwordSession(token, true);
      return redirect('/auth/login', sessionCookie('', 0));
    }
    const form = await loginForm(request);
    const password = form?.get('password');
    if (!password || password.length > 128) return reject(400, '密码格式无效');
    const next = destination(form.get('next'), url.origin);
    const remember = form.get('remember') === 'yes';
    const result = await desk.passwordLogin(password, request.headers.get('CF-Connecting-IP') || 'unknown', remember);
    if (result.status === 200) return redirect(next, sessionCookie(result.token, remember ? result.lifetime : undefined));
    return page({ next, status:result.status, retry:result.retry, message: result.status === 429 ? '尝试次数过多，请稍后再试。' : result.status === 401 ? '密码不正确，请重试。' : '登录暂时不可用。' });
  }
  const valid = /^[a-f0-9]{64}$/.test(token) && await desk.passwordSession(token, false);
  if (pathname === '/auth/login' && request.method === 'GET') {
    const next = destination(url.searchParams.get('next'), url.origin);
    return valid ? redirect(next) : page({ next });
  }
  if (!valid) {
    const document = request.method === 'GET' && !pathname.startsWith('/api/') && (request.headers.get('Sec-Fetch-Dest') === 'document' || request.headers.get('Accept')?.includes('text/html') || pathname === '/');
    return document ? redirect('/auth/login?next=' + encodeURIComponent(destination(pathname + url.search, url.origin))) : reject(401, 'login');
  }
  if (pathname === '/auth/account' && request.method === 'GET') return page({ account:true });
  if (pathname.startsWith('/auth/')) return reject(405, 'method');
  return desk;
}
