'use strict';
/* 群面拆解台 — 账号与会话（零依赖，仅用 Node 内置 crypto / fs）
 *
 * 存储：server/data/auth.json（运行时自动创建，原子写入，静态路径已 403 保护）
 * 密码：scryptSync(password, 随机 16 字节 salt, 64) → hex，校验用 timingSafeEqual。
 *       明文密码绝不落盘，也绝不出现在任何接口返回值里。
 * 会话：随机 32 字节 token，服务端持久化，默认 30 天有效；每用户最多 20 个会话。
 * 对外身份：只暴露 { id, username, email, createdAt }。
 *
 * 定位：这是自建的轻量账号层，用于「练习记录跨设备同步」与「未来 B 端按校按届授权」的身份底座。
 * 不含邮件验证 / 找回密码 / 第三方登录 —— 这些需要外部服务，留到接云服务阶段。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const AUTH_FILE = path.join(__dirname, 'data', 'auth.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS_PER_USER = 20;

const USERNAME_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{2,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* 登录失败限流（内存态，进程重启即清空）：同一用户名 1 分钟内连续失败 5 次，锁 60 秒 */
const failures = new Map();

function readAuth() {
  let d;
  try {
    d = JSON.parse(fs.readFileSync(AUTH_FILE, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return { users: [], sessions: [] };
    throw new Error('账号数据文件损坏：' + e.message);
  }
  return {
    users: Array.isArray(d.users) ? d.users : [],
    sessions: Array.isArray(d.sessions) ? d.sessions : []
  };
}

function writeAuth(d) {
  const tmp = AUTH_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), 'utf8');
  fs.renameSync(tmp, AUTH_FILE);
}

function fail(msg, status) {
  const e = new Error(msg);
  e.status = status;
  return e;
}

function clean(v) { return String(v == null ? '' : v).trim(); }

function publicUser(u) {
  return { id: u.id, username: u.username, email: u.email || '', createdAt: u.createdAt };
}

function hashPassword(password, saltHex) {
  return crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), 64).toString('hex');
}

function safeEqualHex(a, b) {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
  } catch (e) { return false; }
}

function newToken() { return crypto.randomBytes(32).toString('hex'); }
function newId(prefix) {
  return prefix + Date.now().toString(36) + '_' + crypto.randomBytes(5).toString('hex');
}
function pruneExpired(d) {
  const now = Date.now();
  d.sessions = d.sessions.filter(s => s && s.expiresAt > now);
  return d;
}

const auth = {
  /* POST /auth/register → { token, user } */
  register(input) {
    const username = clean(input && input.username);
    const password = String(input && input.password == null ? '' : input.password);
    const email = clean(input && input.email);

    if (!USERNAME_RE.test(username)) throw fail('用户名需为 2–20 位中文、字母、数字或下划线', 400);
    if (password.length < 6 || password.length > 64) throw fail('密码需为 6–64 位', 400);
    if (email && (email.length > 120 || !EMAIL_RE.test(email))) throw fail('邮箱格式不正确', 400);

    const d = pruneExpired(readAuth());
    const lower = username.toLowerCase();
    if (d.users.some(u => String(u.username).toLowerCase() === lower)) throw fail('这个用户名已被注册', 409);
    if (email && d.users.some(u => clean(u.email).toLowerCase() === email.toLowerCase())) {
      throw fail('这个邮箱已被注册', 409);
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: newId('usr_'),
      username,
      email,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString()
    };
    d.users.push(user);
    const token = newToken();
    d.sessions.push({
      token, userId: user.id,
      createdAt: new Date().toISOString(), expiresAt: Date.now() + SESSION_TTL_MS
    });
    writeAuth(d);
    return { token, user: publicUser(user) };
  },

  /* POST /auth/login → { token, user } */
  login(input) {
    const username = clean(input && input.username);
    const password = String(input && input.password == null ? '' : input.password);
    const key = username.toLowerCase();
    const now = Date.now();
    const f = failures.get(key);
    if (f && f.count >= 5 && now - f.first < 60000) throw fail('尝试太频繁，请一分钟后再试', 429);

    const d = pruneExpired(readAuth());
    const user = d.users.find(u => String(u.username).toLowerCase() === key);
    const ok = user && safeEqualHex(hashPassword(password, user.passwordSalt), user.passwordHash);
    if (!ok) {
      if (!f || now - f.first >= 60000) failures.set(key, { count: 1, first: now });
      else f.count += 1;
      throw fail('用户名或密码不正确', 401);
    }
    failures.delete(key);

    const token = newToken();
    d.sessions.push({
      token, userId: user.id,
      createdAt: new Date().toISOString(), expiresAt: now + SESSION_TTL_MS
    });
    const mine = d.sessions.filter(s => s.userId === user.id).sort((a, b) => a.expiresAt - b.expiresAt);
    if (mine.length > MAX_SESSIONS_PER_USER) {
      const drop = new Set(mine.slice(0, mine.length - MAX_SESSIONS_PER_USER).map(s => s.token));
      d.sessions = d.sessions.filter(s => !drop.has(s.token));
    }
    writeAuth(d);
    return { token, user: publicUser(user) };
  },

  /* 解析 Bearer token；无 token / 无效 / 过期都返回 null */
  resolve(token) {
    if (!token) return null;
    const d = readAuth();
    const s = d.sessions.find(x => x && x.token === token && x.expiresAt > Date.now());
    if (!s) return null;
    const u = d.users.find(x => x.id === s.userId);
    return u ? publicUser(u) : null;
  },

  /* POST /auth/logout：撤销当前 token */
  logout(token) {
    if (!token) return { ok: true };
    const d = readAuth();
    const before = d.sessions.length;
    d.sessions = d.sessions.filter(s => s.token !== token);
    if (d.sessions.length !== before) writeAuth(d);
    return { ok: true };
  },

  userCount() { return readAuth().users.length; },
  sessionCount() { return pruneExpired(readAuth()).sessions.length; }
};

module.exports = auth;
