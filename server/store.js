'use strict';
/* 群面拆解台 — 后端数据层
 * 题库真源：server/data/questions.json（唯一数据源，前端 data.js 由脚本同步生成）
 * 练习记录：server/data/records.json（运行时自动创建，原子写入）
 * 归属规则（账号体系 v0.4）：
 *   - 已登录：记录按 userId 归属，换设备登录同一账号即可看到全部记录。
 *   - 未登录：记录按浏览器匿名 clientId 隔离，且只匹配「尚未绑定账号」的记录。
 *   - 登录瞬间可把本机匿名记录认领到账号（claimRecords），不会丢历史。
 */
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, 'data');
const QUESTIONS_FILE = path.join(DATA_DIR, 'questions.json');
const RECORDS_FILE = path.join(DATA_DIR, 'records.json');
const MAX_RECORDS = 2000;

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw new Error('数据文件损坏：' + path.basename(file) + ' — ' + e.message);
  }
}

function writeJSONAtomic(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function loadBank() {
  const bank = readJSON(QUESTIONS_FILE, { categories: [], questions: [] });
  if (!Array.isArray(bank.categories) || !Array.isArray(bank.questions)) {
    throw new Error('题库格式不合法：需要 categories 与 questions 数组');
  }
  return bank;
}

function loadRecords() {
  const r = readJSON(RECORDS_FILE, []);
  return Array.isArray(r) ? r : [];
}

/* 匿名客户端标识：只接受安全字符；非法或缺失归到公共 anon 桶 */
function clientKey(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[A-Za-z0-9_-]{6,64}$/.test(s) ? s : 'anon';
}

/* 归属判定：owner = { userId, clientId }
 * 登录态只看 userId（跨设备）；匿名态只看 clientId，且记录不能已绑定账号。
 * filter 保留原对象引用，便于就地更新。 */
function mine(records, owner) {
  const o = owner || {};
  const uid = String(o.userId || '');
  if (uid) return records.filter(r => r && r.userId === uid);
  const c = clientKey(o.clientId);
  return records.filter(r => r && !r.userId && clientKey(r.clientId) === c);
}

/* 能力画像：把每次交卷后自己勾的对照项，按框架阶段聚合。
 * 只有带 checked 明细的记录参与；旧记录（仅 covered）显式排除，不拿「勾了几条」反推。 */
function profileOf(records, bank) {
  const stages = bank.stages || [];
  const usable = records.filter(r => Array.isArray(r.checked));
  const cells = stages.map(s => ({
    id: s.id, no: s.no, name: s.name, hint: s.hint, advice: s.advice,
    total: 0, covered: 0, missRate: 0
  }));
  const pos = {};
  cells.forEach((c, i) => { pos[c.id] = i; });
  usable.forEach(r => {
    const q = bank.questions.find(x => x.id === r.questionId);
    if (!q || !q.checklist) return;
    q.checklist.forEach((c, i) => {
      const k = pos[c.stage];
      if (k === undefined) return;
      cells[k].total += 1;
      if (r.checked.indexOf(i) !== -1) cells[k].covered += 1;
    });
  });
  cells.forEach(c => { c.missRate = c.total ? +(1 - c.covered / c.total).toFixed(2) : 0; });
  /* 至少 3 条对照项落到该阶段才参与「最薄弱」判定，避免单条样本误判 */
  const ranked = cells.filter(c => c.total >= 3).sort((a, b) => b.missRate - a.missRate);
  return {
    byStage: cells,
    weakestStage: ranked.length ? ranked[0].id : null,
    profileSample: usable.length,
    legacyRecords: records.length - usable.length
  };
}

const store = {
  /* ---- 题库（只读） ---- */
  categories() {
    return loadBank().categories;
  },

  questions(filter) {
    const f = filter || {};
    let list = loadBank().questions;
    if (f.category) list = list.filter(q => q.categoryId === f.category);
    if (f.q) {
      const kw = String(f.q).toLowerCase();
      list = list.filter(q =>
        (q.title || '').toLowerCase().includes(kw) ||
        (q.prompt || '').toLowerCase().includes(kw) ||
        (q.source || '').toLowerCase().includes(kw)
      );
    }
    return list;
  },

  question(id) {
    return loadBank().questions.find(q => q.id === id) || null;
  },

  bank() {
    return loadBank();
  },

  /* ---- 汇总分类 + 对应分析（练习数据只看当前归属） ---- */
  stats(owner) {
    const bank = loadBank();
    const records = mine(loadRecords(), owner);
    const byCategory = bank.categories.map(c => {
      const qs = bank.questions.filter(q => q.categoryId === c.id);
      const rs = records.filter(r => r.categoryId === c.id);
      const avgCovered = rs.length
        ? +(rs.reduce((s, r) => s + (Number(r.covered) || 0), 0) / rs.length).toFixed(1)
        : 0;
      const checklistTotal = qs.reduce((s, q) => s + (q.checklist ? q.checklist.length : 0), 0);
      return {
        id: c.id,
        no: c.no,
        name: c.name,
        en: c.en,
        examPoint: c.examPoint,
        gist: c.gist,
        framework: c.framework,
        pitfalls: c.pitfalls,
        sourceNote: c.sourceNote,
        questionCount: qs.length,
        checklistTotal,
        questions: qs.map(q => ({ id: q.id, title: q.title, source: q.source, type: q.reference && q.reference.type })),
        practiceCount: rs.length,
        avgCovered
      };
    });
    return {
      totalQuestions: bank.questions.length,
      totalCategories: bank.categories.length,
      totalChecklist: byCategory.reduce((s, c) => s + c.checklistTotal, 0),
      totalRecords: records.length,
      distinctPracticed: new Set(records.map(r => r.questionId)).size,
      byCategory,
      ...profileOf(records, bank),
      owner: owner && owner.userId ? 'account' : 'device',
      generatedAt: new Date().toISOString()
    };
  },

  /* ---- 练习记录 ---- */
  records(limit, owner) {
    const all = mine(loadRecords(), owner);
    const n = Math.min(Math.max(Number(limit) || 100, 1), 500);
    return all.slice(-n).reverse();
  },

  createRecord(input) {
    const bank = loadBank();
    const q = bank.questions.find(x => x.id === input.questionId);
    if (!q) {
      const err = new Error('题目不存在：' + input.questionId);
      err.status = 400;
      throw err;
    }
    const uid = String(input.userId || '');
    const record = {
      id: 'rec_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8),
      savedAt: new Date().toISOString(),
      clientId: clientKey(input.clientId),
      questionId: q.id,
      categoryId: q.categoryId,
      title: q.title,
      answers: Array.isArray(input.answers) ? input.answers.slice(0, 20).map(String) : [],
      covered: Math.max(0, Number(input.covered) || 0),
      checklistTotal: q.checklist ? q.checklist.length : 0
    };
    /* 登录态写入 userId；匿名记录刻意不写该字段，便于认领时精确识别 */
    if (uid) record.userId = uid;
    /* 勾选明细：交卷时传空数组也有效（表示一条都没勾），与无此字段的旧记录区分开 */
    if (Array.isArray(input.checked)) {
      record.checked = input.checked
        .filter(n => Number.isInteger(n) && n >= 0 && n < (q.checklist ? q.checklist.length : 0))
        .slice(0, 50);
    }
    const all = loadRecords();
    all.push(record);
    writeJSONAtomic(RECORDS_FILE, all.length > MAX_RECORDS ? all.slice(-MAX_RECORDS) : all);
    return record;
  },

  updateLastCovered(covered, checked, owner) {
    const all = loadRecords();
    const myRecords = mine(all, owner);
    if (!myRecords.length) {
      const err = new Error('暂无练习记录可更新');
      err.status = 404;
      throw err;
    }
    const last = myRecords[myRecords.length - 1];
    last.covered = Math.max(0, Math.min(Number(covered) || 0, last.checklistTotal || 99));
    if (Array.isArray(checked)) {
      last.checked = checked
        .filter(n => Number.isInteger(n) && n >= 0 && n < (last.checklistTotal || 99))
        .slice(0, 50);
    }
    last.updatedAt = new Date().toISOString();
    writeJSONAtomic(RECORDS_FILE, all);
    return last;
  },

  /* 登录时把本机匿名记录并入账号：只认领「未绑定账号且 clientId 匹配」的记录。
   * 重复调用是幂等的（已认领的记录带 userId，不会再被匹配）。 */
  claimRecords(userId, clientId) {
    const uid = String(userId || '');
    if (!uid) {
      const err = new Error('未登录，无法认领记录');
      err.status = 401;
      throw err;
    }
    const all = loadRecords();
    const c = clientKey(clientId);
    let claimed = 0;
    all.forEach(r => {
      if (r && !r.userId && clientKey(r.clientId) === c) {
        r.userId = uid;
        r.claimedAt = new Date().toISOString();
        claimed += 1;
      }
    });
    if (claimed) writeJSONAtomic(RECORDS_FILE, all);
    return { claimed, userId: uid };
  }
};

module.exports = store;
