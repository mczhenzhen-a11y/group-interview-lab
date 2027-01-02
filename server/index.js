'use strict';
/* 群面拆解台 — B 版后端服务（零依赖，Node 内置 http，v0.11.1 开源版）
 * 同时承担：
 *   1) 静态资源托管（prototype/ 根目录）
 *   2) /api/v1 REST API（与 src/repository.js 的契约一一对应）
 *
 * 启动：node server/index.js   或   npm start
 * 端口：PORT 环境变量，默认 8787（云端发布由平台注入）
 * 绑定：HOST 环境变量，默认 0.0.0.0（云端反向代理要求监听所有网卡）
 *
 * 身份：产品会话 token 走自定义头 X-GM-Token（避免与发布平台反代注入的
 *       Authorization 冲突）。带 token 但会话失效 → 401 SESSION_EXPIRED，
 *       前端据此清 token 并提示重新登录；无 token 的请求按匿名设备处理。
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const auth = require('./auth');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const API = '/api/v1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8'
};

function sendJSON(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-GM-Token, Authorization'
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', chunk => {
      buf += chunk;
      if (buf.length > 256 * 1024) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!buf) return resolve({});
      try { resolve(JSON.parse(buf)); }
      catch (e) { reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/* ---------------- 身份上下文 ---------------- */
function bearer(req) {
  /* 产品会话 token 走自定义头 X-GM-Token。
   * 发布平台的反向代理会给请求注入自己的 Authorization 头；若复用标准头，
   * 平台那个 token 会被误判为「会话失效」，导致 stats / 练习记录全部 401。
   * 标准头仅在值恰为本产品签发的 64 位 hex token 时才认（兼容旧客户端）。 */
  const own = String(req.headers['x-gm-token'] || '').trim();
  if (own) return own;
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+([a-f0-9]{64})$/i);
  return m ? m[1] : '';
}
function authContext(req) {
  const token = bearer(req);
  const user = token ? auth.resolve(token) : null;
  return { token, user, invalid: !!token && !user };
}
function ownerOf(ctx, url, body) {
  return {
    userId: ctx.user ? ctx.user.id : '',
    clientId: String(url.searchParams.get('clientId') || (body && body.clientId) || '').trim()
  };
}

/* ---------------- REST API ---------------- */
async function handleAPI(req, res, url) {
  const pathname = url.pathname;
  const method = req.method;
  const ctx = authContext(req);

  if (method === 'OPTIONS') return sendJSON(res, 204, {});

  /* 身份相关接口：会话失效时明确拒绝，避免静默把数据落到匿名桶 */
  const needIdentity =
    (pathname === API + '/stats' && method === 'GET') ||
    (pathname === API + '/practice-records' && (method === 'GET' || method === 'POST')) ||
    (pathname === API + '/practice-records/last/covered' && method === 'PATCH');
  if (ctx.invalid && needIdentity) {
    return sendJSON(res, 401, { error: '会话已过期，请重新登录', code: 'SESSION_EXPIRED' });
  }

  // 一次性取回题库全量 + 当前登录身份，前端启动时用，减少往返
  if (pathname === API + '/bootstrap' && method === 'GET') {
    const bank = store.bank();
    return sendJSON(res, 200, {
      categories: bank.categories,
      questions: bank.questions,
      stages: bank.stages || [],
      user: ctx.user,
      sessionExpired: ctx.invalid,
      meta: {
        service: '群面拆解台 B 版后端',
        version: '0.11.1',
        totalQuestions: bank.questions.length,
        totalCategories: bank.categories.length
      }
    });
  }

  if (pathname === API + '/health' && method === 'GET') {
    return sendJSON(res, 200, {
      ok: true,
      version: '0.11.1',
      questions: store.bank().questions.length,
      users: auth.userCount(),
      records: store.records(1, ownerOf(ctx, url)).length
    });
  }

  if (pathname === API + '/categories' && method === 'GET') {
    return sendJSON(res, 200, store.categories());
  }

  if (pathname === API + '/questions' && method === 'GET') {
    return sendJSON(res, 200, store.questions({
      category: url.searchParams.get('category'),
      q: url.searchParams.get('q')
    }));
  }

  let m = pathname.match(/^\/api\/v1\/questions\/([^/]+)$/);
  if (m && method === 'GET') {
    const q = store.question(decodeURIComponent(m[1]));
    return q ? sendJSON(res, 200, q) : sendJSON(res, 404, { error: '题目不存在' });
  }

  /* ---------------- 账号 ---------------- */
  if (pathname === API + '/auth/register' && method === 'POST') {
    const body = await readBody(req);
    return sendJSON(res, 201, auth.register(body));
  }

  if (pathname === API + '/auth/login' && method === 'POST') {
    const body = await readBody(req);
    return sendJSON(res, 200, auth.login(body));
  }

  if (pathname === API + '/auth/logout' && method === 'POST') {
    return sendJSON(res, 200, auth.logout(ctx.token));
  }

  if (pathname === API + '/auth/me' && method === 'GET') {
    return ctx.user
      ? sendJSON(res, 200, { user: ctx.user })
      : sendJSON(res, 401, { error: '未登录或会话已过期', code: 'UNAUTHENTICATED' });
  }

  if (pathname === API + '/auth/claim' && method === 'POST') {
    if (!ctx.user) return sendJSON(res, 401, { error: '请先登录', code: 'UNAUTHENTICATED' });
    const body = await readBody(req);
    return sendJSON(res, 200, store.claimRecords(ctx.user.id, ownerOf(ctx, url, body).clientId));
  }

  /* ---------------- 统计与练习记录（按归属隔离） ---------------- */
  if (pathname === API + '/stats' && method === 'GET') {
    return sendJSON(res, 200, store.stats(ownerOf(ctx, url)));
  }

  if (pathname === API + '/practice-records' && method === 'GET') {
    return sendJSON(res, 200, store.records(url.searchParams.get('limit'), ownerOf(ctx, url)));
  }

  if (pathname === API + '/practice-records' && method === 'POST') {
    const body = await readBody(req);
    const rec = store.createRecord(Object.assign({}, body, ownerOf(ctx, url, body)));
    return sendJSON(res, 201, { ok: true, record: rec });
  }

  if (pathname === API + '/practice-records/last/covered' && method === 'PATCH') {
    const body = await readBody(req);
    const rec = store.updateLastCovered(body.covered, body.checked, ownerOf(ctx, url, body));
    return sendJSON(res, 200, { ok: true, record: rec });
  }

  return sendJSON(res, 404, { error: '接口不存在', path: pathname, method });
}

/* ---------------- 静态资源 ---------------- */
function serveStatic(req, res, url) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); }
  catch (e) { res.writeHead(400); return res.end('Bad Request'); }
  if (rel === '/' || rel === '') rel = '/index.html';

  const full = path.resolve(ROOT, '.' + rel);
  if (full !== ROOT && !full.startsWith(ROOT + path.sep)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  // 后端源码与数据不对外暴露（含账号数据 auth.json）
  if (rel.startsWith('/server/') || rel.startsWith('/scripts/') || rel.startsWith('/.')) {
    res.writeHead(403); return res.end('Forbidden');
  }

  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 未找到：' + rel);
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache'
    });
    fs.createReadStream(full).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  if (url.pathname.startsWith(API)) {
    handleAPI(req, res, url).catch(e => {
      const status = e.status || 500;
      if (status >= 500) console.error('[API ERROR]', e);
      if (!res.headersSent) sendJSON(res, status, { error: e.message || '服务端错误' });
    });
  } else {
    serveStatic(req, res, url);
  }
});

server.listen(PORT, HOST, () => {
  console.log('群面拆解台 B 版后端已启动（v0.11.1 开源版）');
  console.log('  监听   ' + HOST + ':' + PORT);
  console.log('  页面   http://127.0.0.1:' + PORT + '/');
  console.log('  接口   http://127.0.0.1:' + PORT + API + '/bootstrap');
  console.log('  题库   ' + store.bank().questions.length + ' 道 / ' + store.bank().categories.length + ' 类');
  console.log('  账号   ' + auth.userCount() + ' 个');
});
