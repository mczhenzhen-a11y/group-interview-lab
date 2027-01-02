/* 群面拆解台 — 数据访问层（v0.11.1 开源版 · 登录后本机匿名记录迁入云端）
 * 题库：/api/v1（自建后端，静态内容）+ src/data.js 离线兜底，保持不变。
 * 身份：云服务 Auth，微信 / WorkBuddy 账号 OAuth 登录（凭据由平台托管，应用不持有 AppSecret）。
 * 练习记录：
 *   - 登录态 → 云数据库 practice_records，owner_id 由 DEFAULT auth.uid() 填充，RLS 按本人隔离；
 *              跨设备可读，且不再随「重新发布」被本地 records.json 覆盖清空。
 *   - 匿名态 → 沿用 /api/v1 匿名通道（按设备隔离），练习与画像完全保留，不因接入云服务而退化。
 *   - 登录态展示时把云端记录与本机匿名历史合并，历史不丢。
 *   - 匿名迁云（v0.6.2）：登录后可把本机匿名记录逐条写入云端表，迁完在本机记账
 *     （localStorage 已迁移 id 集合），展示与统计不再重复计；服务端匿名通道无需删除接口，
 *     幂等可重试，失败单条保留待迁移。
 * 云客户端由 index.html 用 publicConfig 初始化一次（window.GMCloud），本文件只复用，不重复创建。
 */
window.GMRepo = (function () {
  'use strict';
  const API_BASE = '/api/v1';
  const CLIENT_KEY = 'gm.clientId';
  const OFFLINE_RECORDS_KEY = 'gm.records';
  const MIGRATED_KEY = 'gm.migratedRecordIds';   // 已迁入云端的匿名记录 id（本机记账，幂等用）
  const TABLE = 'practice_records';

  let online = false;      // 题库后端是否可达
  let cache = null;        // { categories, questions, stages, meta }
  let ready = null;
  let clientId = null;
  let user = null;         // 归一化后的 { id, username, email, createdAt, avatarUrl }
  let authProvider = null; // 本次会话的登录方式：wechat / workbuddy / cloud（会话恢复时来源未知）
  let startupError = '';   // OAuth 回调失败信息，交给界面显示

  /* 授权错误的「人话」映射。
     SDK 原始信息（如「未打开微信登录」「no local PKCE verifier」）是给开发者看的，
     直接抛给练习者只会让人以为是产品坏了；这里按失败原因给可执行的下一步。
     设计约束：无论哪一类失败，都只停在登录视图，绝不渲染出已登录态。 */
  function friendlyAuthError(provider, raw) {
    const msg = String((raw && raw.message) || raw || '').trim();
    if (/未打开微信登录|未打开 WorkBuddy 登录|not enabled|disabled/i.test(msg)) {
      return '该登录方式暂未开放，可换用另一种登录方式；管理员可在应用管理页打开对应开关。';
    }
    if (/PKCE|verifier|sessionStorage|storage|same tab|同标签/i.test(msg)) {
      return '登录页面被中断或在新窗口打开了，本标签页的临时登录凭据已失效。请回到当前页重新点一次登录（不要开新窗口）。';
    }
    if (/cancel|denied|reject|取消|拒绝|access_denied/i.test(msg)) {
      return '已取消登录，没有产生登录状态，可以重新发起。';
    }
    if (/network|timeout|fetch|网络|超时/i.test(msg)) {
      return '登录服务暂时连不上，请稍后重试；此前的练习记录不受影响。';
    }
    return (msg || '登录未完成') + '，请重试；若一直失败可换用另一种登录方式。';
  }

  function myId() {
    if (clientId) return clientId;
    try {
      clientId = localStorage.getItem(CLIENT_KEY);
      if (!clientId) {
        clientId = 'u_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        localStorage.setItem(CLIENT_KEY, clientId);
      }
    } catch (e) { clientId = 'anon'; }
    return clientId;
  }

  function cloud() { return window.GMCloud || null; }

  /* publishableKey 由服务端做精确 Origin 匹配，本地预览域名与发布域名不一致时云调用不可用。
     这不是静默降级：界面会明确提示「云服务需在发布域名下使用」，且匿名 /api/v1 通道照常工作。 */
  function cloudUsable() {
    const p = window.GM_PUBLIC_CONFIG;
    if (!cloud() || !p || !p.endpoint) return false;
    try { return new URL(p.endpoint).origin === location.origin; }
    catch (e) { return false; }
  }

  function toUser(session) {
    if (!session || !session.user) return null;
    const u = session.user;
    return {
      id: u.id || u.uid || '',
      username: u.name || u.username || (u.email ? String(u.email).split('@')[0] : '同学'),
      email: u.email || '',
      createdAt: u.createdAt || '',
      avatarUrl: u.avatarUrl || ''
    };
  }

  function notifyAuth(event) {
    try { window.dispatchEvent(new CustomEvent('gm:auth-changed', { detail: { event, user, provider: authProvider } })); }
    catch (e) { /* 环境不支持自定义事件时忽略 */ }
  }

  function emitNotice(message) {
    try { window.dispatchEvent(new CustomEvent('gm:notice', { detail: { message } })); }
    catch (e) { /* ignore */ }
  }

  /* 题库请求：不带任何产品会话 token（后端按匿名处理）。
     上一轮修复过平台反代注入 Authorization 的问题，这里不再复用标准头。 */
  function request(path, opts) {
    const sep = path.indexOf('?') === -1 ? '?' : '&';
    const url = API_BASE + path + sep + 'clientId=' + encodeURIComponent(myId());
    const headers = { 'Content-Type': 'application/json' };
    return fetch(url, Object.assign({ headers }, opts || {})).then(res => {
      if (!res.ok) {
        return res.json().catch(() => ({})).then(b => {
          const e = new Error(b.error || '接口返回 ' + res.status);
          e.status = res.status;
          e.code = b.code || '';
          throw e;
        });
      }
      return res.json();
    });
  }

  function fallback() {
    return {
      categories: window.GM_DATA.categories,
      questions: window.GM_DATA.questions,
      stages: window.GM_DATA.stages || [],
      meta: {
        service: '离线兜底', version: 'offline',
        totalQuestions: window.GM_DATA.questions.length,
        totalCategories: window.GM_DATA.categories.length
      }
    };
  }

  /* ---------- OAuth 回调：必须在任何渲染 / 路由判断之前处理 ----------
   * 云 SDK auth 契约：
   *   - 回跳只落在发布域名的站点根（静态站点无 history fallback，子路径 404 会丢一次性 code）
   *   - 按 provider 精确分发，绝不同时调用两个 handler（微信 handler 遇到非微信回调会直接报错）
   *   - 成功后立刻清掉 code / state / provider，保留业务参数与 hash；留着会被下次刷新重放
   *   - 只有 error、没有 code 的回调也要当失败处理，不能当普通访问
   *   - 任一失败都只停在登录视图，绝不产生已登录态
   * 返回值：本次是否由回调成功签发了会话，供 init() 决定是否跳过 getSession 覆盖。
   */
  async function handleCallback() {
    const u = new URL(location.href);
    const hasCode = u.searchParams.has('code');
    const hasError = u.searchParams.has('error');
    if (!hasCode && !hasError) return false;   // 普通访问：交回 init 走会话恢复

    /* 只删回调参数，保留 ?sharecode= 等业务参数与 hash；成功与失败都清，避免重放已消费的 code */
    const clean = () => {
      ['code', 'state', 'provider', 'error', 'error_description'].forEach(k => u.searchParams.delete(k));
      try { history.replaceState(null, '', u.pathname + u.search + u.hash); }
      catch (e) { /* ignore */ }
    };

    const provider = u.searchParams.get('provider');

    if (!hasCode) {
      startupError = friendlyAuthError(provider,
        u.searchParams.get('error_description') || u.searchParams.get('error') || '授权未完成');
      clean();
      return false;
    }
    if (provider !== 'wechat' && provider !== 'workbuddy') {
      startupError = '授权回调缺少有效的登录方式，请重新登录。';
      clean();
      return false;
    }

    const c = cloud();
    const handler = provider === 'wechat'
      ? (c && c.auth.handleWechatWebCallback)
      : (c && c.auth.handleWorkBuddyCallback);
    if (typeof handler !== 'function') {
      startupError = '暂时无法使用此方式登录，请联系应用管理员。';
      clean();
      return false;
    }

    let signedIn = false;
    try {
      const r = await handler.call(c.auth);
      if (r && r.error) {
        startupError = friendlyAuthError(provider, r.error.message || '登录未完成');
      } else if (r && r.data) {
        user = toUser(r.data);
        authProvider = provider;
        signedIn = !!user;
      }
      /* r.data 为空（属于其他 provider / 已被消费）：按文档继续正常会话恢复，不报错 */
    } catch (e) {
      startupError = friendlyAuthError(provider, (e && e.message) || '登录未完成');
    }
    clean();
    return signedIn;
  }

  /* ---------- 云端练习记录 ---------- */
  async function fetchCloudRecords() {
    if (!cloudUsable() || !user) return [];
    const r = await cloud().database.from(TABLE)
      .select('*').order('created_at', { ascending: false }).limit(200);
    if (r.error) throw r.error;
    return (r.data || []).map(row => ({
      id: 'cloud_' + row.id,
      savedAt: row.created_at,
      questionId: row.question_id,
      categoryId: row.category_id,
      title: row.title,
      answers: Array.isArray(row.answers) ? row.answers : [],
      covered: Number(row.covered) || 0,
      checked: Array.isArray(row.checked) ? row.checked : undefined,
      checklistTotal: Number(row.checklist_total) || 0,
      _cloud: true,
      _rowId: row.id
    }));
  }

  function fetchAnonRecords() {
    if (!online) {
      try { return Promise.resolve(JSON.parse(localStorage.getItem(OFFLINE_RECORDS_KEY) || '[]')); }
      catch (e) { return Promise.resolve([]); }
    }
    return request('/practice-records');
  }

  /* 匿名记录统一补 id（离线本地存的没有 id，用序号 + 时间造稳定伪 id）并打 _anon 标记 */
  function normalizeAnon(list) {
    return (list || []).map((r, i) => Object.assign({}, r, {
      id: r.id || ('local_' + i + '_' + String(r.savedAt || '')),
      _anon: true
    }));
  }

  /* 本机已迁移 id 集合：读写 localStorage，坏数据当空集合处理 */
  function migratedIds() {
    try { return new Set(JSON.parse(localStorage.getItem(MIGRATED_KEY) || '[]')); }
    catch (e) { return new Set(); }
  }
  function saveMigratedIds(set) {
    try { localStorage.setItem(MIGRATED_KEY, JSON.stringify(Array.from(set).slice(-500))); }
    catch (e) { /* 记账失败不影响已完成的迁移，只是下次可能重复提示 */ }
  }

  /* 云端记录 + 本机匿名历史（已迁移的不再计入，避免与云端副本重复），按时间倒序合并；
     任一路失败都不拖垮另一路 */
  function allRecords() {
    return Promise.all([
      fetchCloudRecords().catch(e => { emitNotice('云端记录读取失败：' + (e.message || '请重新登录')); return []; }),
      fetchAnonRecords().catch(() => [])
    ]).then(([a, b]) => {
      const done = migratedIds();
      const anon = normalizeAnon(b).filter(r => !done.has(r.id));
      return a.concat(anon).sort((x, y) =>
        String(y.savedAt || '').localeCompare(String(x.savedAt || '')));
    });
  }

  function checklistTotalOf(questionId) {
    const q = questions().find(x => x.id === questionId);
    return q && q.checklist ? q.checklist.length : 0;
  }

  function titleOf(questionId) {
    const q = questions().find(x => x.id === questionId);
    return q ? q.title : questionId;
  }

  /* ---------- 分类统计 + 能力画像（登录态本地计算，形状与后端 /stats 一致） ---------- */
  function offlineStats() {
    const cats = categories(), qs = questions();
    return {
      totalQuestions: qs.length, totalCategories: cats.length,
      totalChecklist: qs.reduce((s, q) => s + (q.checklist ? q.checklist.length : 0), 0),
      totalRecords: 0, distinctPracticed: 0, offline: true,
      byStage: stages().map(s => ({
        id: s.id, no: s.no, name: s.name, hint: s.hint, advice: s.advice,
        total: 0, covered: 0, missRate: 0
      })),
      weakestStage: null, profileSample: 0, legacyRecords: 0,
      byCategory: cats.map(c => {
        const list = qs.filter(q => q.categoryId === c.id);
        return {
          id: c.id, no: c.no, name: c.name, en: c.en,
          examPoint: c.examPoint, gist: c.gist, framework: c.framework,
          pitfalls: c.pitfalls, sourceNote: c.sourceNote,
          questionCount: list.length,
          checklistTotal: list.reduce((s, q) => s + (q.checklist ? q.checklist.length : 0), 0),
          questions: list.map(q => ({ id: q.id, title: q.title, source: q.source })),
          practiceCount: 0, avgCovered: 0
        };
      })
    };
  }

  function localStats(records) {
    const cats = categories(), qs = questions(), st = stages();
    const byCategory = cats.map(c => {
      const list = qs.filter(q => q.categoryId === c.id);
      const rs = records.filter(r => r.categoryId === c.id);
      const avgCovered = rs.length
        ? +(rs.reduce((s, r) => s + (Number(r.covered) || 0), 0) / rs.length).toFixed(1) : 0;
      return {
        id: c.id, no: c.no, name: c.name, en: c.en,
        examPoint: c.examPoint, gist: c.gist, framework: c.framework,
        pitfalls: c.pitfalls, sourceNote: c.sourceNote,
        questionCount: list.length,
        checklistTotal: list.reduce((s, q) => s + (q.checklist ? q.checklist.length : 0), 0),
        questions: list.map(q => ({ id: q.id, title: q.title, source: q.source })),
        practiceCount: rs.length, avgCovered
      };
    });
    const totalChecklist = byCategory.reduce((s, c) => s + c.checklistTotal, 0);

    /* 画像：只有带 checked 明细的记录参与；早期无明细记录显式排除，不拿 covered 反推 */
    const usable = records.filter(r => Array.isArray(r.checked));
    const cells = st.map(s => ({
      id: s.id, no: s.no, name: s.name, hint: s.hint, advice: s.advice,
      total: 0, covered: 0, missRate: 0
    }));
    const pos = {};
    cells.forEach((c, i) => { pos[c.id] = i; });
    usable.forEach(r => {
      const q = qs.find(x => x.id === r.questionId);
      if (!q || !q.checklist) return;
      q.checklist.forEach((c, i) => {
        const k = pos[c.stage];
        if (k === undefined) return;
        cells[k].total += 1;
        if (r.checked.indexOf(i) !== -1) cells[k].covered += 1;
      });
    });
    cells.forEach(c => { c.missRate = c.total ? +(1 - c.covered / c.total).toFixed(2) : 0; });
    const ranked = cells.filter(c => c.total >= 3).sort((a, b) => b.missRate - a.missRate);

    return {
      totalQuestions: qs.length,
      totalCategories: cats.length,
      totalChecklist,
      totalRecords: records.length,
      distinctPracticed: new Set(records.map(r => r.questionId)).size,
      byCategory,
      byStage: cells,
      weakestStage: ranked.length ? ranked[0].id : null,
      profileSample: usable.length,
      legacyRecords: records.length - usable.length,
      owner: online ? 'account' : 'local',
      generatedAt: new Date().toISOString()
    };
  }

  function categories() { return (cache || fallback()).categories; }
  function questions() { return (cache || fallback()).questions; }
  function stages() { return (cache || fallback()).stages || []; }

  return {
    /* 启动时：先处理 OAuth 回调 → 恢复云会话 → 拉题库，只请求一次 */
    init() {
      if (ready) return ready;
      ready = (async () => {
        /* 回调必须先于任何渲染 / 路由判断：此时还没有视图，也不存在登录守卫 */
        const callbackSignedIn = await handleCallback();
        const c = cloud();
        if (c && cloudUsable()) {
          try {
            const s = await c.auth.getSession();
            const restored = s && !s.error ? toUser(s.data) : null;
            /* 回调刚签发的会话优先：SDK 的 getSession 在回调完成瞬间可能尚未同步，
               无条件覆盖会把刚登录的用户打回匿名（文档要求成功后直接复用该会话）。 */
            if (restored) {
              user = restored;
              if (!authProvider) authProvider = 'cloud';
            } else if (!callbackSignedIn) {
              user = null;
            }
          } catch (e) {
            if (!callbackSignedIn) user = null;
          }
          try {
            c.auth.onAuthStateChange((event, session) => {
              user = toUser(session);
              if (user && !authProvider) authProvider = 'cloud';
              if (!user) authProvider = null;
              notifyAuth(event);
            });
          } catch (e) { /* SDK 无此能力时忽略 */ }
        }
        try {
          /* 纯静态托管（GitHub Pages）在构建时注入 GM_STATIC_FLAG：
             没有 /api/v1，不必发一个必然 404 的探测请求，直接用 src/data.js 兜底。 */
          if (window.GM_STATIC) throw new Error('静态托管：跳过后端探测');
          const data = await request('/bootstrap');
          online = true;
          cache = data;
        } catch (e) {
          online = false;
          cache = fallback();
        }
        return { online, user, authProvider, authError: startupError, cloudUsable: cloudUsable() };
      })();
      return ready;
    },

    isOnline() { return online; },
    isCloudUsable() { return cloudUsable(); },
    meta() { return (cache || fallback()).meta; },
    categories,
    questions,
    stages,
    user() { return user; },
    isLoggedIn() { return !!user; },
    authProvider() { return authProvider; },

    /* ---- 云账号：微信 / WorkBuddy 账号 OAuth ---- */
    authSignIn(provider) {
      /* provider 白名单：只认平台支持的两种，避免把任意值传给 Relay */
      if (provider !== 'wechat' && provider !== 'workbuddy') {
        return Promise.reject(new Error('不支持的登录方式'));
      }
      if (!cloudUsable()) {
        return Promise.reject(new Error('云登录需在项目已开通的发布域名下使用，当前域名未开通；匿名练习不受影响'));
      }
      /* 站点根 + 保留业务参数（?sharecode= 等）与 hash；删掉旧回调参数，避免已消费的 code 撞车。
         微信文档示例用 location.origin，但同一文档明确「根路径带 query 是允许的」——
         Relay 按 scheme + host 匹配注册域名，回跳时把 code/state/provider 追加到已有 query。
         静态站点无 history fallback，子路径会 404 并丢掉一次性 code，所以路径必须是根。 */
      const back = new URL(location.href);
      back.pathname = '/';
      ['code', 'state', 'provider', 'error', 'error_description'].forEach(k => back.searchParams.delete(k));
      return cloud().auth.signInWithOAuth({ provider, redirectTo: back.toString() })
        .then(r => {
          if (r.error) throw new Error(friendlyAuthError(provider, r.error.message));
          if (!r.data || !r.data.url) throw new Error('未返回登录地址，请重试');
          /* 同标签页跳转：PKCE verifier 只存在当前标签页，window.open / target=_blank 会丢 */
          location.assign(r.data.url);
          return true;
        });
    },

    authLogout() {
      const c = cloud();
      const done = () => { user = null; authProvider = null; notifyAuth('SIGNED_OUT'); return true; };
      if (!c) return Promise.resolve(done());
      return c.auth.signOut().then(done).catch(done);
    },

    /* 兼容旧调用点：新登录方式不需要用户名密码，也不再需要「认领」（改为合并展示） */
    authRegister() { return Promise.reject(new Error('请使用微信或 WorkBuddy 账号登录')); },
    authLogin() { return Promise.reject(new Error('请使用微信或 WorkBuddy 账号登录')); },
    authMe() { return Promise.resolve(user); },
    claimRecords() { return Promise.resolve({ claimed: 0 }); },

    /* ---- 题库（保持原有契约） ---- */
    getCategories() {
      if (!online) return Promise.resolve(this.categories());
      return request('/categories').then(list => { if (cache) cache.categories = list; return list; });
    },

    getQuestions(categoryId, keyword) {
      if (!online) {
        let list = this.questions().slice();
        if (categoryId) list = list.filter(x => x.categoryId === categoryId);
        if (keyword) {
          const k = keyword.toLowerCase();
          list = list.filter(x => (x.title + x.prompt + x.source).toLowerCase().includes(k));
        }
        return Promise.resolve(list);
      }
      const qs = new URLSearchParams();
      if (categoryId) qs.set('category', categoryId);
      if (keyword) qs.set('q', keyword);
      return request('/questions' + (qs.toString() ? '?' + qs : ''));
    },

    getQuestion(id) {
      if (!online) return Promise.resolve(this.questions().find(x => x.id === id) || null);
      return request('/questions/' + encodeURIComponent(id)).catch(() =>
        this.questions().find(x => x.id === id) || null);
    },

    /* ---- 练习记录：登录态写云 + 合并本机匿名历史；匿名态保持原通道 ---- */
    getRecords() { return allRecords(); },

    /* 把本机匿名记录逐条迁入云端账号（幂等：迁完在本机记账，重跑只会迁剩下的）。
       设计要点：
       - 逐条插入而不是批量：单条失败不影响其他条，失败单条保留待迁移，可整组重试；
       - 迁移成功的 id 写入 localStorage 记账集合，allRecords / 统计随即不再重复计；
       - 不动服务端匿名通道（没有删除接口也不需要）：那台设备退出登录后，
         匿名历史仍按原样存在于 /api/v1，其他设备不受影响；
       - 行形状与 saveRecord 的云端写入完全一致，checked 按题目对照项数做越界过滤。 */
    migrateLocalRecords() {
      if (!cloudUsable() || !user) {
        return Promise.reject(new Error('需先登录，且在发布域名下才能把本机记录迁入云端'));
      }
      return fetchAnonRecords().then(async list => {
        const done = migratedIds();
        const pending = normalizeAnon(list).filter(r => !done.has(r.id));
        if (!pending.length) return { migrated: 0, failed: 0, pending: 0 };
        let migrated = 0, failed = 0;
        for (const r of pending) {
          const total = checklistTotalOf(r.questionId);
          const row = {
            owner_name: user.username || null,
            question_id: r.questionId,
            category_id: r.categoryId,
            title: r.title || titleOf(r.questionId),
            answers: Array.isArray(r.answers) ? r.answers.slice(0, 20).map(String) : [],
            covered: Math.max(0, Number(r.covered) || 0),
            checked: Array.isArray(r.checked)
              ? r.checked.filter(n => Number.isInteger(n) && n >= 0 && n < total) : null,
            checklist_total: total
          };
          try {
            const res = await cloud().database.from(TABLE).insert(row).select();
            if (res && res.error) throw res.error;
            if (!Array.isArray(res.data) || !res.data.length) throw new Error('云端未确认写入');
            done.add(r.id);
            migrated += 1;
          } catch (e) {
            failed += 1;   /* 失败单条不记账：下次重试仍会尝试，已成功的不会重复插 */
          }
        }
        saveMigratedIds(done);
        return { migrated, failed, pending: pending.length };
      });
    },

    saveRecord(record) {
      const total = checklistTotalOf(record.questionId);
      if (cloudUsable() && user) {
        const row = {
          owner_name: user.username || null,
          question_id: record.questionId,
          category_id: record.categoryId,
          title: titleOf(record.questionId),
          answers: Array.isArray(record.answers) ? record.answers.slice(0, 20).map(String) : [],
          covered: Number(record.covered) || 0,
          checked: Array.isArray(record.checked)
            ? record.checked.filter(n => Number.isInteger(n) && n >= 0 && n < total) : null,
          checklist_total: total
        };
        return cloud().database.from(TABLE).insert(row).select()
          .then(r => {
            if (r.error) throw r.error;
            const affected = Array.isArray(r.data) ? r.data : [];
            if (!affected.length) throw new Error('记录未保存，登录状态可能已失效，请重新登录');
            return { ok: true, cloud: true };
          })
          .catch(e => {
            emitNotice('练习记录未能保存到云端：' + (e.message || '请重新登录后重试'));
            return { ok: false, error: (e && e.message) || '' };
          });
      }
      if (!online) {
        try {
          const all = JSON.parse(localStorage.getItem(OFFLINE_RECORDS_KEY) || '[]');
          all.push(Object.assign({ savedAt: new Date().toISOString() }, record));
          localStorage.setItem(OFFLINE_RECORDS_KEY, JSON.stringify(all.slice(-50)));
        } catch (e) { /* 存储失败不影响练习 */ }
        return Promise.resolve({ ok: true, offline: true });
      }
      return request('/practice-records', { method: 'POST', body: JSON.stringify(record) });
    },

    getStats() {
      /* 纯静态托管（GitHub Pages 等）没有 /api/v1：题库走 src/data.js 兜底，
         记录走 localStorage。这里仍用本机记录算画像，不让「统计 / 能力画像」页空掉；
         只有连兜底都读不到时才退回全 0 的 offlineStats()。 */
      if (!online) return allRecords().then(records => localStats(records)).catch(() => offlineStats());
      if (!cloudUsable() || !user) return request('/stats').catch(() => offlineStats());
      return allRecords().then(records => localStats(records))
        .catch(() => request('/stats').catch(() => offlineStats()));
    },

    updateCovered(covered, checked) {
      const n = Number(covered) || 0;
      const detail = Array.isArray(checked) ? checked : undefined;
      if (cloudUsable() && user) {
        return cloud().database.from(TABLE)
          .select('id, checklist_total').order('created_at', { ascending: false }).limit(1)
          .then(last => {
            if (last.error) throw last.error;
            const row = (last.data || [])[0];
            if (!row) return { ok: false, reason: 'no-record' };
            const patch = { covered: Math.max(0, Math.min(n, row.checklist_total || 99)) };
            if (detail) {
              patch.checked = detail.filter(x => Number.isInteger(x) && x >= 0 && x < (row.checklist_total || 99));
            }
            return cloud().database.from(TABLE).update(patch).eq('id', row.id).select()
              .then(r => {
                if (r.error) throw r.error;
                const affected = Array.isArray(r.data) ? r.data : [];
                if (!affected.length) throw new Error('未能更新自检记录，请重新登录后再试');
                return { ok: true, cloud: true };
              });
          })
          .catch(e => {
            emitNotice('自检记录未能保存：' + (e.message || '请重新登录后重试'));
            return { ok: false, error: (e && e.message) || '' };
          });
      }
      if (!online) {
        try {
          const key = OFFLINE_RECORDS_KEY;
          const all = JSON.parse(localStorage.getItem(key) || '[]');
          if (all.length) {
            all[all.length - 1].covered = n;
            if (detail) all[all.length - 1].checked = detail;
            localStorage.setItem(key, JSON.stringify(all));
          }
        } catch (e) { /* ignore */ }
        return Promise.resolve({ ok: true, offline: true });
      }
      const payload = { covered: n };
      if (detail) payload.checked = detail;
      return request('/practice-records/last/covered', {
        method: 'PATCH', body: JSON.stringify(payload)
      }).catch(() => ({ ok: false }));
    }
  };
})();
