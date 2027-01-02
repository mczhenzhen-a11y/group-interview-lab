/* 群面拆解台 — 视图与状态（B 版 / v0.11.1 开源版）
 * 开源、免费、非营利：无付费墙、无订阅、无广告，不做 AI 现场打分点评。
 * 题库经 GMRepo 走 /api/v1；账号与云端练习记录经 GMRepo 走 WorkBuddy 云服务。
 * 登录后可把本机匿名时期的练习记录一键迁入云端（记录页入口，幂等可重试）。
 * 无框架、无构建步骤。
 */
(function () {
  const $ = (sel, root) => (root || document).querySelector(sel);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const state = {
    view: 'home',      // home | category | question | records | analysis | bank | account | profile | about
    catId: null,
    qId: null,
    unlocked: {},
    ready: {},
    answers: {},
    submitted: {},
    bankFilter: '',
    bankRole: '',       // '' | pm | ops
    bankKeyword: '',
    online: false,
    cloudUsable: false, // 云 SDK 是否可在当前域名下使用（本地预览为 false）
    user: null,         // 当前登录账号（null = 匿名）
    authProvider: '',   // wechat | workbuddy | cloud（会话恢复时来源未知）
    authBusy: false,
    authError: '',
    authNotice: '',
    sessionExpired: false,
    migBusy: false,     // 匿名记录迁云进行中（防重复点击）
    practiced: {}       // questionId -> 已练次数与最好覆盖，用于题库里标出「练过」
  };

  /* ---------- 路由 ---------- */
  function parseHash() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    if (parts[0] === 'category' && parts[1]) return { view: 'category', catId: parts[1] };
    if (parts[0] === 'question' && parts[1]) return { view: 'question', qId: parts[1] };
    if (parts[0] === 'records') return { view: 'records' };
    if (parts[0] === 'analysis') return { view: 'analysis' };
    if (parts[0] === 'bank') return { view: 'bank' };
    if (parts[0] === 'account') return { view: 'account' };
    if (parts[0] === 'profile') return { view: 'profile' };
    if (parts[0] === 'about') return { view: 'about' };
    return { view: 'home' };
  }

  function go(hash) { location.hash = hash; }

  /* 尊重系统「减少动态效果」设置 */
  function scrollToEl(el) {
    if (!el || !el.scrollIntoView) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  window.addEventListener('hashchange', () => {
    const r = parseHash();
    Object.assign(state, { view: r.view, catId: r.catId || null, qId: r.qId || null });
    render();
    window.scrollTo(0, 0);
  });

  /* ---------- 左侧题型地图 ---------- */
  function railHtml(cats, qs) {
    const activeCat = state.view === 'category' ? state.catId
      : state.view === 'question' ? (qs.find(x => x.id === state.qId) || {}).categoryId
      : null;
    const items = cats.map(c => {
      const n = qs.filter(q => q.categoryId === c.id).length;
      return `<button class="rail-item ${activeCat === c.id ? 'is-active' : ''}" data-nav="category" data-id="${c.id}">
        <span class="rail-num">${c.no}</span><span class="rail-name">${esc(c.name)}</span>
        <span class="rail-count">${n} 题</span></button>`;
    }).join('');
    const nav = (view, label, mark) => `<button class="rail-item ${state.view === view ? 'is-active' : ''}" data-nav="${view}">
      <span class="rail-num">${mark}</span><span class="rail-name">${label}</span></button>`;
    return `<aside class="rail">
      <div class="rail-label">题型地图</div>
      ${nav('home', '全部题型', '·')}
      ${items}
      <div class="rail-label" style="margin-top:26px">题库与分析</div>
      ${nav('bank', '题目总览', '⌕')}
      ${nav('analysis', '分类分析', '▤')}
      ${nav('profile', '能力画像', '◔')}
      ${nav('account', state.user ? '账号 · 已同步' : '登录', '⌾')}
      ${nav('about', '关于 / 开源', '◇')}
      <div class="rail-foot"><strong>开源 · 免费</strong><br>${cats.length} 类题型 · ${qs.length} 道题<br>题目据公开面经改写，附出处</div>
    </aside>`;
  }

  /* ---------- 首页：蓝白渐变 Hero + 四题型色块入口 ----------
   * 视觉与站内其它页分开：全部用 hp- 前缀，避免影响答题页 / 分析页的细线系统。
   * 文案与数字都取自题库真源（cats / qs / state.practiced），不写死题目规模。
   */
  const HOME_META = {
    design: {
      gist: '提出方案，设计策略', tint: '#2f6ea5', soft: '#e8f1f9', ink: '#1b4b73',
      icon: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5.9 1.1 1 1.7l.1.5h5l.1-.5c.1-.6.4-1.2 1-1.7A6 6 0 0 0 12 3Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    priority: {
      gist: '排序取舍，明确优先', tint: '#c0492f', soft: '#fbeee9', ink: '#a33a24',
      icon: '<path d="M4 6h10M4 12h8M4 18h6M17 7v10M17 7l-2 2M17 7l2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    dilemma: {
      gist: '权衡利弊，表达立场', tint: '#e0a33a', soft: '#fbf3e3', ink: '#9a6c17',
      icon: '<path d="M12 4v16M6 8h12M4 8l-2 5h4l-2-5ZM20 8l-2 5h4l-2-5ZM8 20h8M4 16a3 3 0 0 0 3 3M20 16a3 3 0 0 1-3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'
    },
    biz: {
      gist: '分析问题，提出建议', tint: '#2f6a58', soft: '#e7f2ed', ink: '#22513f',
      icon: '<path d="M4 20h16M6 20v-6M11 20V9M16 20v-9M20 20V5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>'
    }
  };

  /* 群面讨论场景插画：自绘 SVG，无外部图片 */
  function homeArt() {
    return `<svg viewBox="0 0 620 430" role="img" aria-label="群面讨论场景插画：六位候选人围桌讨论">
      <defs>
        <linearGradient id="hpBgArc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ffffff" stop-opacity=".55"/>
          <stop offset="1" stop-color="#a9cbe6" stop-opacity=".25"/>
        </linearGradient>
        <linearGradient id="hpTable" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#8fb8d8"/><stop offset="1" stop-color="#4f83ad"/>
        </linearGradient>
        <linearGradient id="hpFig" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#3f6f99"/><stop offset="1" stop-color="#1b4b73"/>
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#hpBgArc)" stroke-width="1.4">
        <circle cx="400" cy="170" r="196"/><circle cx="400" cy="170" r="158"/><circle cx="400" cy="170" r="120"/>
      </g>
      <g stroke="#ffffff" stroke-opacity=".38" stroke-width="1.2">
        <path d="M438 12 V250 M498 30 V232 M556 66 V196"/><path d="M212 42 H600 M212 92 H600"/>
      </g>
      <path d="M92 322 Q310 274 548 322 Q556 348 528 358 Q310 322 112 358 Q84 348 92 322 Z" fill="url(#hpTable)" opacity=".85"/>
      <path d="M112 358 Q310 322 528 358 L528 366 Q310 330 112 366 Z" fill="#1b4b73" opacity=".28"/>
      <g fill="#79a6c9" opacity=".72">
        <circle cx="196" cy="212" r="21"/><path d="M164 300 Q168 244 196 244 Q224 244 228 300 Z"/>
        <circle cx="266" cy="196" r="22"/><path d="M232 292 Q236 228 266 228 Q296 228 300 292 Z"/>
        <circle cx="344" cy="190" r="22"/><path d="M310 288 Q314 222 344 222 Q374 222 378 288 Z"/>
        <circle cx="424" cy="196" r="22"/><path d="M390 292 Q394 228 424 228 Q454 228 458 292 Z"/>
        <circle cx="494" cy="212" r="21"/><path d="M462 300 Q466 244 494 244 Q522 244 526 300 Z"/>
      </g>
      <g fill="url(#hpFig)">
        <circle cx="238" cy="238" r="24"/><path d="M200 330 Q204 268 238 268 Q272 268 276 330 Z"/>
        <circle cx="404" cy="238" r="24"/><path d="M366 330 Q370 268 404 268 Q438 268 442 330 Z"/>
      </g>
      <g fill="#143a5c">
        <circle cx="320" cy="272" r="29"/><path d="M262 400 Q268 312 320 312 Q372 312 378 400 Z"/>
      </g>
      <g opacity=".8">
        <rect x="286" y="330" width="46" height="20" rx="3" fill="#eef5fb" transform="rotate(-6 309 340)"/>
        <rect x="358" y="332" width="40" height="18" rx="3" fill="#eef5fb" transform="rotate(7 378 341)"/>
      </g>
    </svg>`;
  }

  function renderHome(cats, qs) {
    const total = qs.reduce((n, q) => n + (q.checklist ? q.checklist.length : 0), 0);
    const practiced = Object.keys(state.practiced).length;
    const chips = [qs.length + ' 道题', cats.length + ' 类题型', total + ' 条对照项', '5 个破题阶段'];
    if (practiced) chips.push('已练 ' + practiced + ' 道');
    const cards = cats.map(c => {
      const m = HOME_META[c.id] || HOME_META.design;
      const n = qs.filter(q => q.categoryId === c.id).length;
      return `<button class="hp-card" data-nav="category" data-id="${esc(c.id)}"
        style="--tint:${m.tint};--tint-soft:${m.soft};--tint-ink:${m.ink}">
        <span class="hp-card-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${m.icon}</svg></span>
        <span class="hp-card-name">${esc(String(c.name).replace(/类$/, ''))}</span>
        <span class="hp-card-gist">${esc(m.gist)}</span>
        <span class="hp-card-foot">
          <span class="hp-card-count">${n} 道题</span>
          <span class="hp-card-go" aria-hidden="true">→</span>
        </span>
      </button>`;
    }).join('');
    return `<div class="hp">
      <section class="hp-hero">
        <div class="hp-hero-inner">
          <div class="hp-hero-copy">
            <span class="hp-eyebrow"><i></i>开源 · 免费 · 非营利</span>
            <h1 class="hp-title">你好，<br>准备好迎接<br><em>下一场群面</em>了吗？</h1>
            <p class="hp-lead">在这里，开启你的群面思维训练之旅</p>
            <div class="hp-actions">
              <button class="hp-btn hp-btn-primary" data-nav="bank">开始练习 <span class="hp-arrow">→</span></button>
              <button class="hp-btn hp-btn-warm" data-nav="analysis">看四类题怎么破 <span class="hp-arrow">↗</span></button>
            </div>
            <div class="hp-chips">${chips.map(x => `<span>${esc(x)}</span>`).join('')}</div>
          </div>
          <div class="hp-art">${homeArt()}<span class="hp-art-cap">先自己拆，交卷后再对着看</span></div>
        </div>
      </section>

      <section class="hp-wrap hp-types">
        <div class="hp-sec-head">
          <span class="hp-sec-bar"></span><h2>选择题型</h2>
          <p>从一类高频题开始 · 交卷前不露拆解，交卷后逐条对照</p>
        </div>
        <div class="hp-grid">${cards}</div>
      </section>

      <section class="hp-wrap hp-flow">
        <div class="hp-flow-inner">
          <div class="hp-flow-copy">
            <h3 class="hp-flow-title">不背标准答案，<br>练的是<span>拆题的骨架</span></h3>
            <p class="hp-flow-sub">陪练只给题和三步追问，判断权始终在你手里；预置对照卡写死、可审校，不做会漂移的 AI 现场打分。</p>
            <button class="hp-flow-cta" data-nav="bank">从题库挑一道 <span>→</span></button>
          </div>
          <div class="hp-steps">
            <div class="hp-step hp-step-1"><span class="hp-step-no">STEP 01</span><div><strong>只给题，先自己写</strong><small>题面 + 三步追问，写在笔记本纸页上，交卷前看不到任何拆解。</small></div></div>
            <div class="hp-step hp-step-2"><span class="hp-step-no">STEP 02</span><div><strong>交卷后左右对照</strong><small>展开预置拆解与逐条对照项，自己勾覆盖，左栏 sticky 陪着看。</small></div></div>
            <div class="hp-step hp-step-3"><span class="hp-step-no">STEP 03</span><div><strong>看薄弱阶段</strong><small>按读题 / 立标准 / 给结论 / 论据 / 收敛五阶段生成能力画像。</small></div></div>
          </div>
        </div>
      </section>

      <p class="hp-wrap hp-source">题型据牛客、人人都是产品经理、鸟哥笔记、B 站公开面经归纳；聚焦产品经理 / 产品运营。</p>
    </div>`;
  }

  /* 「框架参考」长文默认收纳，点击展开；展开后按轮次分条，避免一整堵文字 */
  function sourceNoteHtml(note) {
    return String(note || '').split('；').map(s => s.trim()).filter(Boolean).map(seg => {
      // 「第 N 轮补充（…）：」这类前缀内部也带冒号，优先取右括号后的那个
      const bracket = seg.indexOf('）：');
      const i = bracket >= 0 && bracket <= 40 ? bracket + 1 : seg.indexOf('：');
      if (i > 0 && i <= 40) {
        return `<p class="ref-seg"><span class="ref-tag">${esc(seg.slice(0, i))}</span>${esc(seg.slice(i + 1))}</p>`;
      }
      return `<p>${esc(seg)}</p>`;
    }).join('');
  }

  function refFold(note, label) {
    if (!note) return '';
    return `<details class="ref-fold">
      <summary><span class="ref-fold-label">${esc(label)}</span><span class="ref-fold-hint" aria-hidden="true"></span></summary>
      <div class="ref-fold-body">${sourceNoteHtml(note)}</div>
    </details>`;
  }

  /* ---------- 题型页（示范库底座） ---------- */
  function renderCategory(cat, qs) {
    const list = qs.filter(q => q.categoryId === cat.id);
    return `<div class="main-inner">
      <p class="crumb"><button data-nav="home">全部题型</button> / ${cat.no} ${esc(cat.name)}</p>
      <h1 class="page-title">${esc(cat.name)}</h1>
      <p class="page-lead">${esc(cat.gist)}</p>
      <p class="page-note" style="margin-top:10px">考点：${esc(cat.examPoint)}</p>
      <hr class="hr">
      <div class="two-col">
        <div>
          <h2 class="section-title">通用答题架构</h2>
          <ol class="framework">${cat.framework.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
        </div>
        <div>
          <h2 class="section-title">这类题常见的翻车点</h2>
          <ul class="plain-list">${cat.pitfalls.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
          ${refFold(cat.sourceNote, '框架参考与素材来源')}
        </div>
      </div>
      <div class="q-list">
        <h2 class="section-title">这一类下的题目 <span class="sec-count">${list.length} 道</span></h2>
        ${list.map(q => `<button class="q-row" data-nav="question" data-id="${q.id}">
          <span class="q-row-title">${esc(q.title)} ${roleMark(q.role)}</span>
          <span class="q-row-src">${esc(q.source)}</span>
          ${qRowGo(q.id)}
        </button>`).join('')}
      </div>
    </div>`;
  }

  /* ---------- 题目总览（搜索 + 筛选） ---------- */
  function roleName(r) { return r === 'ops' ? '产品运营' : r === 'pm' ? '产品经理' : '产品岗通用'; }
  function roleMark(r) {
    return `<em class="role-mark ${r === 'ops' ? 'is-ops' : ''}">${roleName(r)}</em>`;
  }

  /* 已练过的题在列表里给一个克制的回访标记；不改变列表结构，只换掉右侧那句引导 */
  function qRowGo(id) {
    const p = state.practiced[id];
    return p
      ? `<span class="q-row-go is-practiced">${p.count > 1 ? '练过 ' + p.count + ' 次' : '练过'} · 再练</span>`
      : '<span class="q-row-go">开始拆解</span>';
  }

  /* 对照项上的框架阶段印章：把能力画像的五阶段口径落到逐条对照里 */
  function stageChip(stage) {
    const s = (window.GMRepo.stages() || []).find(x => x.id === stage);
    return s ? `<em class="stage-chip">${esc(s.no)} ${esc(s.name)}</em>` : '';
  }

  function renderBank(cats, qs) {
    const chips = [{ id: '', name: '全部' }].concat(cats.map(c => ({ id: c.id, name: c.name })));
    const roleChips = [
      { id: '', name: '全部岗位' },
      { id: 'pm', name: '产品经理' },
      { id: 'ops', name: '产品运营' }
    ];
    const filtered = filterQs(qs);
    const roleHint = state.bankRole ? `（${roleName(state.bankRole)}，含通用题）` : '';
    return `<div class="main-inner">
      <h1 class="page-title">${qs.length} 道题，按题型归好</h1>
      <p class="page-lead">按题型与岗位筛，点任意一道直接开练。</p>
      <div class="bank-bar">
        <input class="bank-search" id="bankSearch" type="search" placeholder="搜索题干、关键词或出处" value="${esc(state.bankKeyword)}">
        <div class="chips">${chips.map(c => `<button class="chip ${state.bankFilter === c.id ? 'is-on' : ''}" data-action="filter" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div>
        <div class="chips chips-role">${roleChips.map(c => `<button class="chip chip-role ${state.bankRole === c.id ? 'is-on' : ''}" data-action="role" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div>
      </div>
      <p class="bank-count" id="bankCount">当前 ${filtered.length} 道${roleHint}</p>
      <div id="bankList">${bankListHtml(filtered, cats)}</div>
      <p class="source-note">题目均据公开面经 / 文章改写，非原文照抄；出处见每题右侧。岗位标签仅用于定向挑题。</p>
    </div>`;
  }

  function filterQs(qs) {
    const k = (state.bankKeyword || '').trim().toLowerCase();
    return qs.filter(q => {
      if (state.bankFilter && q.categoryId !== state.bankFilter) return false;
      if (state.bankRole) {
        const r = q.role || 'both';
        if (r !== state.bankRole && r !== 'both') return false;
      }
      if (k && !((q.title + ' ' + q.prompt + ' ' + q.source).toLowerCase().includes(k))) return false;
      return true;
    });
  }

  function bankListHtml(list, cats) {
    if (!list.length) return '<p class="empty">没有匹配的题目。换个关键词或点「全部」。</p>';
    return list.map(q => {
      const c = cats.find(x => x.id === q.categoryId) || { name: '' };
      return `<button class="q-row" data-nav="question" data-id="${q.id}">
        <span class="q-tag">${esc(c.name)}</span>
        <span class="q-row-title">${esc(q.title)} ${roleMark(q.role)}</span>
        <span class="q-row-src">${esc(q.source)}</span>
        ${qRowGo(q.id)}
      </button>`;
    }).join('');
  }

  /* ---------- 分类分析页（汇总分类 + 对应分析） ---------- */
  function renderAnalysis(stats, cats) {
    if (!stats) return `<div class="main-inner"><p class="empty">正在读取题库分析…</p></div>`;
    const rows = stats.byCategory || [];
    const maxCount = Math.max.apply(null, rows.map(c => c.questionCount || 0).concat([1]));
    return `<div class="main-inner">
      <h1 class="page-title">四类题，四种破题口</h1>
      <p class="page-lead">产品岗高频题集中在这四类，考察点、破题口与翻车点各不相同。岗位标签只决定先练哪一组题，不改变框架。</p>
      <figure class="viz-figure">
        <img class="viz-img" src="assets/viz-types.svg" alt="四类题型的破题口：方案设计定目标与约束，优先级排序先立标准，两难辩论选边给理由，商业分析拆指标找归因" loading="lazy">
        <figcaption class="viz-cap">展开下方每一类，可看通用架构、常见翻车点与本类题目。</figcaption>
      </figure>

      <div class="stat-grid">
        <div class="stat-cell"><span class="stat-n">${stats.totalCategories}</span><span class="stat-l">题型分类</span></div>
        <div class="stat-cell"><span class="stat-n">${stats.totalQuestions}</span><span class="stat-l">入库题目</span></div>
        <div class="stat-cell"><span class="stat-n">${stats.totalChecklist}</span><span class="stat-l">预置对照项</span></div>
        <div class="stat-cell"><span class="stat-n">${stats.distinctPracticed}</span><span class="stat-l">已练过的题</span></div>
      </div>
      ${stats.offline ? '<p class="offline-note">当前为离线模式，练习数据未计入统计。</p>' : ''}

      <div class="analysis-list">
        ${rows.map((c, i) => `<section class="analysis-block">
          <div class="ab-head">
            <span class="ab-no">${c.no}</span>
            <div>
              <h2 class="ab-title">${esc(c.name)}</h2>
              <p class="ab-en">${esc(c.en || '')}</p>
            </div>
            <div class="ab-meta">${c.questionCount} 道题 · ${c.checklistTotal} 条对照项${c.practiceCount ? ' · 练过 ' + c.practiceCount + ' 次' : ''}</div>
          </div>
          <div class="ab-scale" aria-hidden="true"><i style="width:${Math.round((c.questionCount || 0) / maxCount * 100)}%"></i></div>
          <p class="ab-gist">${esc(c.gist)}</p>
          <div class="ab-grid">
            <div>
              <h3 class="ab-h">考察点</h3>
              <p class="ab-p">${esc(c.examPoint)}</p>
            </div>
            <div>
              <h3 class="ab-h">通用架构</h3>
              <ol class="framework ab-fw">${(c.framework || []).map(s => `<li>${esc(s)}</li>`).join('')}</ol>
            </div>
            <div>
              <h3 class="ab-h">常见翻车点</h3>
              <ul class="plain-list ab-pl">${(c.pitfalls || []).map(s => `<li>${esc(s)}</li>`).join('')}</ul>
            </div>
            <div>
              <h3 class="ab-h">本类题目</h3>
              <ul class="ab-qs">${(c.questions || []).map(q => `<li><button data-nav="question" data-id="${q.id}">${esc(q.title)}</button></li>`).join('')}</ul>
            </div>
          </div>
          ${refFold(c.sourceNote, '框架参考与素材来源')}
        </section>`).join('')}
      </div>
      <p class="source-note">分析框架仅作练习参考，不代表任何企业的评判标准。</p>
    </div>`;
  }

  /* ---------- 陪练页 ---------- */
  function renderQuestion(q, cat) {
    const answers = state.answers[q.id] || [];
    const unlocked = state.unlocked[q.id] || 1;
    const submitted = !!state.submitted[q.id];
    const ready = !!state.ready[q.id];

    const askHtml = q.steps.map((s, i) => {
      const n = i + 1;
      const locked = n > unlocked;
      const val = answers[i] || '';
      return `<div class="ask-block ${locked ? 'is-locked' : ''}" data-ask="${n}">
        <p class="ask-q"><span class="ask-num">${n}</span>${esc(s.hint)}</p>
        ${locked
          ? `<p style="font-size:13px;color:var(--ink-3);margin:0">完成上一问后这里会展开</p>`
          : `<textarea class="ask-area" data-step="${n}" placeholder="${esc(s.placeholder)}">${esc(val)}</textarea>
             <div class="ask-foot">
               <span class="ask-saved" data-saved="${n}">${val ? '已记下' : ''}</span>
               ${n < q.steps.length
                 ? `<button class="btn btn-ghost" data-action="next" data-n="${n}">这一问想好了，下一问</button>`
                 : `<button class="btn" data-action="ready" data-n="${n}">保存我的思路</button>`}
             </div>`}
      </div>`;
    }).join('');

    const stepNodes = q.steps.map((_, i) => {
      const n = i + 1;
      const cls = submitted || n < unlocked ? 'is-done' : n === unlocked ? 'is-now' : '';
      return `<span class="step-node ${cls}">${n}</span>`;
    }).join('');

    const submitRow = `<div class="submit-row">
      <span class="submit-note">${submitted
        ? '你已经交过卷。下面是标准拆解与对照，可以反复回看。'
        : ready ? '三问都写完了。交卷后才会展开标准拆解与逐条对照。'
          : '交卷前不会显示标准拆解。三问都写完后交卷，才会展开对照卡。'}</span>
      ${!submitted ? `<button class="btn btn-submit" data-action="submit" ${ready ? '' : 'disabled'}>交卷，看对照</button>` : ''}
    </div>`;

    return `<div class="main-inner">
      <p class="crumb"><button data-nav="home">全部题型</button> / <button data-nav="category" data-id="${cat.id}">${esc(cat.name)}</button> / 这一题</p>
      <div class="q-head">
        <h1 class="q-title">${esc(q.title)}</h1>
        <div class="q-facts">
          <div class="q-fact"><span>题型</span><strong>${esc(cat.name)}</strong></div>
          <div class="q-fact"><span>适配岗位</span><strong>${roleName(q.role)}</strong></div>
          <div class="q-fact"><span>时间</span><strong>${esc(q.duration)}</strong></div>
        </div>
        <p class="q-source">出处：${esc(q.source)}</p>
        <div class="prompt-box"><span class="pb-label">题面</span>${esc(q.prompt)}</div>
      </div>
      <h2 class="stage-label">先自己拆<span class="sl-note">这一步不会给你任何答案</span></h2>
      <p class="stage-hint">按顺序写，写完一问再展开下一问。写得粗糙没关系，重点是让思路先成形。</p>
      <div class="step-track">
        <div class="step-nodes">${stepNodes}</div>
        <span class="step-txt">第 ${Math.min(unlocked, q.steps.length)} / ${q.steps.length} 问${submitted ? ' · 已交卷' : ' · 写完一问再展开下一问'}</span>
      </div>
      <div class="ask-paper" id="asks">
        <div class="ask-paper-cap"><span>拆题草稿</span><span>共 ${q.steps.length} 问 · 只写自己的思路</span></div>
        ${askHtml}
      </div>
      ${submitRow}
      ${submitted ? renderReview(q, answers) : ''}
      <p class="source-note">题目据公开面经改写，非原文照抄；拆解与对照卡为本产品整理内容，仅作练习参考。</p>
    </div>`;
  }

  function renderReview(q, answers) {
    const answerHtml = q.steps.map((s, i) => `<div class="answer-item">
      <p class="ai-q">${i + 1}. ${esc(s.hint)}</p>
      <p class="ai-a ${answers[i] ? '' : 'ai-empty'}">${answers[i] ? esc(answers[i]) : '（这一问没有写）'}</p>
    </div>`).join('');
    return `<div class="reveal">
      <div class="compare">
        <div class="compare-col compare-mine">
          <div class="compare-sticky">
            <div class="compare-head"><span class="compare-tag">我的思路</span><span class="compare-note">交卷前写下的，原样保留</span></div>
            <div class="answer-body">${answerHtml}</div>
            <div class="compare-score"><span>对照右侧，逐条自检</span><span>覆盖 <strong id="mineScore">0</strong> / ${q.checklist.length} 条</span></div>
          </div>
        </div>
        <div class="compare-col compare-ref">
          <div class="review">
            <div class="review-head"><h2 class="review-title">对照卡</h2>
              <span class="review-sub">${esc(q.reference.type)} · 预置内容，不随作答变化</span></div>
        <div class="review-block"><h3 class="review-block-title">题目埋了哪些限制</h3>
          <p class="review-text" style="font-size:13px;color:var(--ink-3)">读题时该圈出来的硬约束。先对一遍，再看自己的思路有没有踩空。</p>
          <ul class="constraint-list">${q.constraints.map((c, i) => `<li><span class="c-no">${String(i + 1).padStart(2, '0')}</span><span>${esc(c)}</span></li>`).join('')}</ul>
        </div>
        <div class="review-block"><h3 class="review-block-title">这题真正在问什么</h3>
          <p class="review-text">${esc(q.reference.reallyAsking)}</p></div>
        <div class="review-block"><h3 class="review-block-title">标准拆解</h3>
          <ol class="ref-outline">${q.reference.outline.map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>
        <div class="review-block"><h3 class="review-block-title">逐条对照：这些你覆盖了吗</h3>
          <p class="review-text" style="font-size:13px;color:var(--ink-3)">自己勾，勾完看覆盖数。这里不给分数，也不判对错。</p>
          <ul class="checklist" data-checklist="${q.id}">
            ${q.checklist.map((c, i) => `<li><label class="check-item">
              <input type="checkbox" data-ci="${i}">
              <span><span class="check-label">${esc(c.label)} ${stageChip(c.stage)}</span>
              <span class="check-detail" style="display:block">${esc(c.detail)}</span></span>
            </label></li>`).join('')}
          </ul>
          <p class="score-line" id="scoreLine">覆盖 <strong>0</strong> / ${q.checklist.length} 条<span class="cover-meter"><i style="width:0%"></i></span></p>
        </div>
        <div class="review-block"><h3 class="review-block-title">常见翻车点</h3>
          <ul class="trap-list">${q.traps.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>
        <div class="review-block"><h3 class="review-block-title">一句示范思路</h3>
          <div class="sample-box">${esc(q.reference.sample)}</div></div>
          </div>
        </div>
      </div>
      <div class="end-row">
        <button class="btn btn-ghost" data-nav="category" data-id="${q.categoryId}">回到题型页</button>
        <button class="btn" data-action="retry">清空重写这一题</button>
      </div>
    </div>`;
  }

  /* ---------- 练习记录 ---------- */
  function renderRecords() {
    const logged = !!state.user;
    const lead = logged
      ? `你的作答已保存到云端账号「${esc(state.user.username)}」，换设备登录后仍能看到，别人看不到。`
      : '你的作答按这台设备单独保存，别人看不到。换设备或清除浏览数据后，之前的记录不会跟着走；登录后可以把记录存到云端。';
    return `<div class="main-inner">
      <h1 class="page-title">练过的题</h1>
      <p class="page-lead">${lead}</p>
      ${logged ? '' : '<p class="acct-hint">不想换设备就丢记录？<button class="link-btn" data-nav="account">登录</button>，把记录存到云端。</p>'}
      ${state.online ? '' : '<p class="offline-note">当前是离线模式，作答暂时只存在浏览器里。</p>'}
      <div id="recordBox"><p class="empty">正在读取…</p></div>
      <div class="end-row">
        <button class="btn btn-ghost" data-nav="home">回题型地图</button>
        <button class="btn btn-ghost" data-nav="profile">看我的薄弱点</button>
      </div>
    </div>`;
  }

  /* ---------- 账号视图：云登录 / 已登录状态 ---------- */
  function renderAccount() {
    if (state.user) {
      return `<div class="main-inner acct-wrap">
        <h1 class="page-title">已登录</h1>
        <p class="page-lead">练习记录保存在云端，换设备登录同一个账号就能接着看，别人看不到。</p>
        <div class="acct-card">
          <div class="acct-row"><span>昵称</span><strong>${esc(state.user.username)}</strong></div>
          <div class="acct-row"><span>登录方式</span><strong>${state.authProvider === 'wechat' ? '微信登录' : state.authProvider === 'workbuddy' ? 'WorkBuddy 账号登录' : '云端账号（会话恢复）'}</strong></div>
          <div class="acct-row"><span>邮箱</span><strong>${esc(state.user.email || '第三方登录未返回')}</strong></div>
        </div>
        ${state.authNotice ? `<p class="acct-ok">${esc(state.authNotice)}</p>` : ''}
        <p class="acct-note">登录后新写的记录直接进入云端账号；登录前这台设备上的匿名练习记录会一起展示，历史不丢。</p>
        <div class="end-row">
          <button class="btn btn-ghost" data-nav="records">看练过的题</button>
          <button class="btn btn-ghost" data-action="logout">退出登录</button>
        </div>
      </div>`;
    }

    const unavailable = !state.cloudUsable;
    return `<div class="main-inner acct-wrap">
      <h1 class="page-title">登录，把记录带到云端</h1>
      <p class="page-lead">不登录也能练，记录按这台设备单独保存。登录后练习记录存到云端：换设备、清缓存、重新发布都不会丢。</p>
      ${unavailable ? '<p class="offline-note">当前域名未开通云登录，题库、匿名练习与本机能力画像不受影响。</p>' : ''}
      ${state.authError ? `<p class="acct-err">${esc(state.authError)}</p>` : ''}
      <div class="oauth-row">
        <button class="btn oauth-btn" data-action="oauth" data-provider="wechat" ${unavailable || state.authBusy ? 'disabled' : ''}>
          <span class="oauth-ico">微</span> 微信登录
        </button>
        <button class="btn oauth-btn" data-action="oauth" data-provider="workbuddy" ${unavailable || state.authBusy ? 'disabled' : ''}>
          <span class="oauth-ico">W</span> 使用 WorkBuddy 登录
        </button>
      </div>
      <p class="acct-note">登录由 WorkBuddy 平台托管，本产品不保存你的密码，也不需要你提供 AppID / Secret。授权完成后会回到当前页面。</p>
    </div>`;
  }

  function fillRecords() {
    window.GMRepo.getRecords().then(records => {
      const box = $('#recordBox');
      if (!box) return;
      const anon = records.filter(r => r._anon).length;
      const migBlock = (state.user && anon > 0)
        ? `<div class="mig-box">
            <p class="mig-note">这台设备上还有 <strong>${anon}</strong> 条登录前的匿名练习记录。迁入云端后，换任何设备登录都能看到，且不会被重新发布清掉。</p>
            <button class="btn" data-action="migrate" ${state.migBusy ? 'disabled' : ''}>${state.migBusy ? '正在迁移…' : '把 ' + anon + ' 条记录迁入云端'}</button>
          </div>`
        : '';
      if (!records.length) {
        box.innerHTML = '<p class="empty">还没有练过。挑一道题开始，交卷后这里会留下记录。</p>' +
          '<div class="end-row"><button class="btn" data-nav="bank">去题库挑一道</button></div>';
        return;
      }
      const cats = window.GMRepo.categories();
      box.innerHTML = migBlock + '<ul class="record-list">' + records.map(r => {
        const d = r.savedAt ? new Date(r.savedAt).toLocaleString('zh-CN', { hour12: false }) : '';
        const title = r.title || r.questionId;
        const total = r.checklistTotal ? ' / ' + r.checklistTotal : '';
        const q = window.GMRepo.questions().find(x => x.id === r.questionId);
        const cat = q && cats.find(c => c.id === q.categoryId);
        return `<li><span class="r-date">${esc(d)}</span>
          <button class="r-title" data-nav="question" data-id="${esc(r.questionId)}">${esc(title)}</button>
          ${cat ? `<span class="r-cat">${esc(cat.name)}</span>` : ''}
          <span class="r-covered">自检覆盖 ${r.covered || 0}${total} 条</span></li>`;
      }).join('') + '</ul>';
    });
  }

  /* ---------- 能力画像：五个破题阶段的覆盖情况 ---------- */
  function renderProfile(stats) {
    if (!stats) return `<div class="main-inner"><p class="empty">正在读取练习数据…</p></div>`;
    const rows = stats.byStage || [];
    const sample = stats.profileSample || 0;
    const legacy = stats.legacyRecords || 0;
    const shortNames = { read: '读题', frame: '立标准', core: '给结论', support: '撑论据', close: '收敛' };
    return `<div class="main-inner">
      <h1 class="page-title">我的薄弱点</h1>
      <p class="page-lead">交卷后自己勾的对照项，按破题五阶段归拢。哪一步反复漏，就先练哪一步。</p>
      ${stats.offline ? '<p class="offline-note">当前是离线模式，练习数据未计入画像。</p>' : ''}
      ${sample < 3 ? `<p class="profile-warn">目前只有 ${sample} 次带勾选明细的练习，样本太少，比例仅供参考。</p>` : ''}
      ${legacy ? `<p class="profile-warn">另有 ${legacy} 条较早记录没有勾选明细，未计入画像（记录仍在）。</p>` : ''}
      <div class="pf-overview" aria-label="五阶段覆盖概览">
        ${rows.map(r => {
          const pct = r.total ? Math.round(r.covered / r.total * 100) : 0;
          return `<div class="pf-ov ${r.id === stats.weakestStage ? 'is-weak' : ''}">
            <span class="pf-ov-pct">${r.total ? pct + '%' : '—'}</span>
            <div class="pf-ov-col"><i style="height:${Math.max(pct, 3)}%"></i></div>
            <span class="pf-ov-no">${esc(r.no)}</span>
            <span class="pf-ov-name">${esc(shortNames[r.id] || (r.name || '').slice(0, 2))}</span>
          </div>`;
        }).join('')}
      </div>
      <div class="profile-list">
        ${rows.map(r => {
          const pct = r.total ? Math.round(r.covered / r.total * 100) : 0;
          const isWeak = r.id === stats.weakestStage;
          return `<section class="pf-row ${isWeak ? 'is-weak' : ''}">
            <div class="pf-head">
              <span class="pf-no">${esc(r.no)}</span>
              <h2 class="pf-name">${esc(r.name)}${isWeak ? '<em class="pf-badge">最薄弱</em>' : ''}</h2>
              <span class="pf-num">${r.covered} / ${r.total} 条${r.total ? ' · 漏 ' + Math.round((r.missRate || 0) * 100) + '%' : ' · 暂无样本'}</span>
            </div>
            <div class="pf-bar"><i style="width:${pct}%"></i></div>
            <p class="pf-hint">${esc(r.hint || '')}</p>
            ${isWeak && r.advice ? `<p class="pf-advice"><strong>先练这一步：</strong>${esc(r.advice)}</p>` : ''}
          </section>`;
        }).join('')}
      </div>
      ${!sample ? '<div class="end-row"><button class="btn" data-nav="bank">去题库挑一道</button></div>' : ''}
      <p class="source-note">比例 = 勾中的对照项 / 遇到过的对照项；早期无明细的记录不计入。</p>
    </div>`;
  }

  /* ---------- 关于 / 开源 ---------- */
  function renderAbout(cats, qs) {
    const total = qs.reduce((s, q) => s + (q.checklist || []).length, 0);
    const repo = 'https://github.com/mczhenzhen-a11y/group-interview-lab';
    const docList = [
      ['01', 'README.md', '快速开始、目录结构与部署形态', 'README.md'],
      ['02', 'PORTFOLIO.md', '项目档案：数据范围、工作流、交付物与复盘', 'PORTFOLIO.md'],
      ['03', 'PRODUCT.md', '用户、题型、五阶段与关键设计取舍', 'docs/PRODUCT.md'],
      ['04', 'ARCHITECTURE.md', '分层、接口、三种部署形态与云通道', 'docs/ARCHITECTURE.md'],
      ['05', 'OPC.md', '一人公司式开源项目的生产与维护方式', 'docs/OPC.md'],
      ['06', 'CONTRIBUTING.md', '加题流程、字段规范与内容原则', 'CONTRIBUTING.md'],
      ['07', 'CHANGELOG.md', '版本沿革与版本约定', 'CHANGELOG.md'],
      ['08', 'ROADMAP.md', '近期可做、长期方向与明确不做', 'ROADMAP.md']
    ];
    const docLinks = docList.map(([no, name, desc, path]) =>
      `<a class="about-doc" href="${repo}/blob/main/${path}" target="_blank" rel="noopener noreferrer">` +
      `<span class="doc-no">${no}</span><span class="doc-name">${name}</span>` +
      `<span class="doc-desc">${desc}</span></a>`).join('');
    return `<div class="main-inner about-wrap">
      <h1 class="page-title">关于这个开源项目</h1>
      <p class="page-lead">群面拆解台是一个开源、免费、非营利的产品岗校招群面练习项目。没有付费墙、没有订阅、没有广告，也不做 AI 现场打分点评。</p>
      <div class="about-badge">代码 MIT · 内容 CC BY-SA 4.0</div>
      <span class="about-ver">v0.11.1 · ${qs.length} 题 / ${total} 条对照项</span>

      <section class="about-sec">
        <h2>它解决什么问题</h2>
        <p>难点不是题做得少，而是拿到题没有框架。先自己写，交卷后才展开预置拆解与逐条对照；拆解写死、可审校，没有会漂移的现场打分。</p>
        <figure class="viz-figure">
          <img class="viz-img" src="assets/viz-stages.svg" alt="破题五阶段：读题、立标准、给结论、撑论据、收敛" loading="lazy">
          <figcaption class="viz-cap">${qs.length} 题 · ${cats.length} 类题型 · ${total} 条对照项，每条都标了框架阶段。</figcaption>
        </figure>
      </section>

      <section class="about-sec">
        <h2>开源与许可</h2>
        <ul class="about-list">
          <li><strong>代码</strong>：MIT License，可自由使用、修改、再发布，保留版权声明即可。</li>
          <li><strong>题库与拆解内容</strong>：本项目原创改写与编撰部分按 CC BY-SA 4.0 提供；每题原始出处写在 <code>source</code> 字段里，权利归原作者。原作者若不希望被收录，提 issue 即可移除。</li>
          <li><strong>题库真源</strong>：<code>server/data/questions.json</code>；<code>src/data.js</code> 是自动生成的离线兜底，请勿手改。</li>
        </ul>
      </section>

      <section class="about-sec">
        <h2>一个人怎么做出来的</h2>
        <p>按 <strong>OPC（One Person Company，一人公司）</strong> 方式维护：1 人 + AI 辅助 + 自动化脚本 + 开源协作，把资料归纳、题库扩写、体检、部署与文档做成可复现、可交接的流水线。OPC 是生产方式，不是收费理由。</p>
        <figure class="viz-figure">
          <img class="viz-img" src="assets/viz-opc.svg" alt="OPC 四层结构：内容资产、生产流水线、产品与交付、治理与协作" loading="lazy">
          <figcaption class="viz-cap">入库内容都经人工审校；CI 每次提交跑语法、题库体检与离线兜底一致性。</figcaption>
        </figure>
      </section>

      <section class="about-sec">
        <h2>项目档案与文档</h2>
        <p>项目全貌看 <code>PORTFOLIO.md</code>，技术实现看 <code>ARCHITECTURE.md</code>，全部文档在公开仓库可复核。</p>
        <div class="about-docs">${docLinks}</div>
        <p class="about-docs-note">另有 <code>SECURITY.md</code>（密钥与隐私素材）、<code>CODE_OF_CONDUCT.md</code>（协作约定）、<code>docs/README.md</code>（完整文档索引）。</p>
      </section>

      <section class="about-sec">
        <h2>怎么贡献</h2>
        <p>补题、修错、改文案都欢迎：改真源 → 打阶段标签 → 同步兜底 → 跑体检。字段规范与内容原则见 <code>CONTRIBUTING.md</code>；不编造题目、链接与企业名，题干改写不照抄，逐题标注出处与证据强度。</p>
      </section>

      <section class="about-sec">
        <h2>明确不做的事</h2>
        <div class="no-tags">
          <span>不收费</span><span>不订阅</span><span>不做通行证</span><span>不按校授权</span>
          <span>不接广告</span><span>不做 AI 打分</span><span>不承诺包过</span>
          <span>不做虚拟队友</span><span>不做计时模拟</span><span>不做打分报告</span>
        </div>
      </section>

      <section class="about-sec">
        <h2>数据与隐私</h2>
        <p>匿名可完整练习，记录按设备隔离；登录凭据由平台托管，云端记录按本人隔离、换设备可读，本机匿名历史可一键迁云。</p>
      </section>

      <section class="about-sec">
        <h2>本地运行</h2>
        <p>零依赖、无构建：<code>npm start</code> 起服务，<code>npm run check</code> 体检题库。目录说明见 <code>README.md</code>。</p>
      </section>

      <div class="end-row">
        <button class="btn" data-nav="bank">去题库挑一道</button>
        <button class="btn btn-ghost" data-nav="home">回题型地图</button>
      </div>
      <p class="source-note">本页数字随题库自动更新；许可证见 LICENSE，完整文档索引见 docs/README.md。</p>
    </div>`;
  }

  /* ---------- 渲染入口 ---------- */
  function render() {
    /* 首页保持 hp- 版式；其余页面统一用 v0.11 蓝白色块视觉层（见 styles.css 末尾） */
    document.body.classList.toggle('is-home', state.view === 'home');
    const cats = window.GMRepo.categories();
    const qs = window.GMRepo.questions();
    const shell = $('#shell');
    let body = '';

    if (state.view === 'category') {
      const cat = cats.find(c => c.id === state.catId);
      body = cat ? renderCategory(cat, qs) : renderHome(cats, qs);
    } else if (state.view === 'question') {
      const q = qs.find(x => x.id === state.qId);
      const cat = q && cats.find(c => c.id === q.categoryId);
      if (q && cat) {
        if (state.submitted[q.id]) state.unlocked[q.id] = q.steps.length;
        body = renderQuestion(q, cat);
      } else body = renderHome(cats, qs);
    }     else if (state.view === 'records') body = renderRecords();
    else if (state.view === 'bank') body = renderBank(cats, qs);
    else if (state.view === 'analysis') body = renderAnalysis(state.stats, cats);
    else if (state.view === 'account') body = renderAccount();
    else if (state.view === 'profile') body = renderProfile(state.stats);
    else if (state.view === 'about') body = renderAbout(cats, qs);
    else body = renderHome(cats, qs);

    shell.innerHTML = railHtml(cats, qs) +
      `<main class="main${state.view === 'home' ? ' main-home' : ''}">${body}</main>`;
    updateTopbar();
    if (state.view === 'records') fillRecords();
    if ((state.view === 'analysis' || state.view === 'profile') && !state.stats) loadStats();
  }

  function updateTopbar() {
    const el = $('#connStatus');
    if (el) {
      el.textContent = state.sessionExpired ? '会话已过期 · 请重新登录'
        : state.user ? '已同步到云端'
          : state.online ? '练习可保存' : '离线 · 仅存本机';
      el.className = 'conn ' + (state.online && !state.sessionExpired ? 'is-on' : 'is-off');
    }
    const acct = $('#accountArea');
    if (!acct) return;
    acct.innerHTML = state.user
      ? `<span class="acct-name" title="已登录">${esc(state.user.username)}</span><button class="link-btn" data-action="logout">退出</button>`
      : `<button class="acct-btn" data-nav="account">登录</button>`;
  }

  /* 题库里标出「练过」：记录可能来自本机 localStorage 或云端，统一在需要时读一次 */
  function loadPracticed() {
    return window.GMRepo.getRecords().then(records => {
      const map = {};
      (records || []).forEach(r => {
        if (!r.questionId) return;
        const cur = map[r.questionId] || { count: 0, covered: 0 };
        cur.count += 1;
        cur.covered = Math.max(cur.covered, Number(r.covered) || 0);
        map[r.questionId] = cur;
      });
      state.practiced = map;
      if (['home', 'bank', 'category'].indexOf(state.view) !== -1) render();
    }).catch(() => {});
  }

  function loadStats(retry) {
    window.GMRepo.getStats()
      .then(s => { state.stats = s; if (state.view === 'analysis' || state.view === 'profile') render(); })
      .catch(() => {
        // 会话过期时仓库层已清 token 并派发事件；用匿名身份重取一次，避免分析页卡在「正在读取」
        if (!retry) return loadStats(true);
        state.stats = {
          byCategory: [], totalCategories: 0, totalQuestions: 0,
          totalChecklist: 0, distinctPracticed: 0, offline: true
        };
        if (state.view === 'analysis' || state.view === 'profile') render();
      });
  }

  function updateScore() {
    const line = $('#scoreLine');
    if (!line) return;
    const boxes = document.querySelectorAll('[data-checklist] input[type=checkbox]');
    const checked = [];
    Array.prototype.forEach.call(boxes, (b, i) => { if (b.checked) checked.push(i); });
    const n = checked.length;
    line.innerHTML = '覆盖 <strong>' + n + '</strong> / ' + boxes.length + ' 条' +
      '<span class="cover-meter"><i style="width:' + (boxes.length ? Math.round(n / boxes.length * 100) : 0) + '%"></i></span>';
    const mine = $('#mineScore');
    if (mine) mine.textContent = String(n);
    window.GMRepo.updateCovered(n, checked);
    if (!state.online) {
      try {
        const key = 'gm.records';
        const all = JSON.parse(localStorage.getItem(key) || '[]');
        if (all.length) {
          all[all.length - 1].covered = n;
          all[all.length - 1].checked = checked;
          localStorage.setItem(key, JSON.stringify(all));
        }
      } catch (e) { /* ignore */ }
    }
  }

  /* ---------- 事件委托 ---------- */
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      const type = nav.dataset.nav;
      if (type === 'home') go('#/');
      else if (type === 'category') go('#/category/' + nav.dataset.id);
      else if (type === 'question') go('#/question/' + nav.dataset.id);
      else go('#/' + type);
      return;
    }

    const act = e.target.closest('[data-action]');
    if (!act) return;

    if (act.dataset.action === 'filter') {
      state.bankFilter = act.dataset.id;
      render();
      const s = $('#bankSearch'); if (s) s.focus();
      return;
    }
    if (act.dataset.action === 'role') {
      state.bankRole = act.dataset.id;
      render();
      return;
    }
    if (act.dataset.action === 'oauth') {
      const provider = act.dataset.provider;
      if (!provider || state.authBusy) return;
      state.authBusy = true;
      state.authError = '';
      render();
      window.GMRepo.authSignIn(provider)
        .catch(err => {
          state.authBusy = false;
          state.authError = (err && err.message) || '登录未能发起，请重试';
          render();
        });
      return;
    }
    if (act.dataset.action === 'logout') {
      window.GMRepo.authLogout().then(() => {
        state.user = null;
        state.authProvider = '';
        state.authError = '';
        state.authNotice = '';
        state.stats = null;             // 归属变了，统计要重取
        render();
      });
      return;
    }
    if (act.dataset.action === 'migrate') {
      if (state.migBusy || !state.user) return;
      state.migBusy = true;
      fillRecords();                    // 立即把按钮置为「正在迁移…」
      window.GMRepo.migrateLocalRecords()
        .then(res => {
          state.migBusy = false;
          const msg = res && res.migrated
            ? '已把 ' + res.migrated + ' 条本机记录迁入云端' +
              (res.failed ? '，' + res.failed + ' 条失败，可稍后重试（成功过的不重复迁移）' : '')
            : '没有待迁移的本机记录';
          window.dispatchEvent(new CustomEvent('gm:notice', { detail: { message: msg } }));
          state.stats = null;            // 记录归属变了，统计与画像要重取
          render();
          fillRecords();
          loadPracticed();
        })
        .catch(err => {
          state.migBusy = false;
          window.dispatchEvent(new CustomEvent('gm:notice', {
            detail: { message: '迁移未完成：' + ((err && err.message) || '请重试') }
          }));
          fillRecords();
        });
      return;
    }

    const q = window.GMRepo.questions().find(x => x.id === state.qId);
    if (!q) return;

    if (act.dataset.action === 'next' || act.dataset.action === 'ready') {
      const n = Number(act.dataset.n);
      const ta = document.querySelector('.ask-area[data-step="' + n + '"]');
      state.answers[q.id] = state.answers[q.id] || [];
      state.answers[q.id][n - 1] = ta ? ta.value.trim() : '';
      if (act.dataset.action === 'next') {
        state.unlocked[q.id] = Math.max(state.unlocked[q.id] || 1, n + 1);
        render();
        const nextTa = document.querySelector('.ask-area[data-step="' + (n + 1) + '"]');
        if (nextTa) nextTa.focus();
      } else {
        state.ready[q.id] = true;
        render();
        scrollToEl(document.querySelector('[data-action="submit"]'));
      }
    }

    if (act.dataset.action === 'submit') {
      state.answers[q.id] = state.answers[q.id] || [];
      document.querySelectorAll('.ask-area').forEach(ta => {
        state.answers[q.id][Number(ta.dataset.step) - 1] = ta.value.trim();
      });
      state.submitted[q.id] = true;
      state.unlocked[q.id] = q.steps.length;
      const prev = state.practiced[q.id] || { count: 0, covered: 0 };
      state.practiced[q.id] = { count: prev.count + 1, covered: prev.covered };
      window.GMRepo.saveRecord({
        questionId: q.id, categoryId: q.categoryId,
        answers: state.answers[q.id], covered: 0, checked: []
      }).then(loadPracticed).catch(() => {});
      render();
      scrollToEl($('.review'));
    }

    if (act.dataset.action === 'retry') {
      delete state.submitted[q.id];
      delete state.ready[q.id];
      state.answers[q.id] = [];
      state.unlocked[q.id] = 1;
      render();
      window.scrollTo(0, 0);
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'bankSearch') {
      state.bankKeyword = e.target.value;
      const cats = window.GMRepo.categories(), qs = window.GMRepo.questions();
      const list = filterQs(qs);
      const box = $('#bankList'), cnt = $('#bankCount');
      if (box) box.innerHTML = bankListHtml(list, cats);
      if (cnt) cnt.textContent = '当前 ' + list.length + ' 道';
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.matches('[data-checklist] input[type=checkbox]')) {
      const item = e.target.closest('.check-item');
      if (item) item.classList.toggle('is-checked', e.target.checked);
      updateScore();
    }
  });

  /* 登录改由 OAuth 按钮发起（见 data-action="oauth"），不再有用户名密码表单；
     旧的表单提交入口已退役，账号视图仍由 renderAccount() 提供。 */

  /* 云会话变化：登录 / 退出后归属变了，统计与顶栏都要重取 */
  window.addEventListener('gm:auth-changed', (e) => {
    state.user = (e && e.detail && e.detail.user) || null;
    state.authProvider = (e && e.detail && e.detail.provider) || '';
    state.stats = null;
    state.sessionExpired = false;
    state.authBusy = false;
    if (state.user) {
      state.authError = '';
      state.authNotice = '登录成功，之后的练习会保存到云端。';
    } else {
      state.authNotice = '';
    }
    render();
    loadPracticed();
  });

  /* 轻量全局提示：云端读写失败等场景，避免静默失败 */
  let noticeTimer = null;
  function showNotice(msg) {
    if (!msg) return;
    let el = document.getElementById('gmNotice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'gmNotice';
      el.className = 'gm-notice';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-on');
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { el.classList.remove('is-on'); }, 4200);
  }
  window.addEventListener('gm:notice', (e) => {
    showNotice(e && e.detail && e.detail.message);
  });

  /* ---------- 启动：先处理 OAuth 回调 / 恢复云会话 / 连题库，再渲染 ---------- */
  const r = parseHash();
  Object.assign(state, { view: r.view, catId: r.catId || null, qId: r.qId || null });
  window.GMRepo.init().then(({ online, user, authProvider, authError, cloudUsable }) => {
    state.online = online;
    state.user = user || null;
    state.authProvider = authProvider || '';
    state.cloudUsable = !!cloudUsable;
    state.authError = authError || '';
    state.sessionExpired = false;
    render();
    loadPracticed();
  });
})();
