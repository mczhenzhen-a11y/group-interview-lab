'use strict';
/* 能力画像 — 给全库对照项打「框架阶段」标签（幂等）
 *
 * 为什么用显式映射而不是关键词匹配：对照项文案是给人看的，措辞各不相同，
 * 关键词很容易把「回扣目标」误判成「验证指标」。这里按「题 id + 条目序号」
 * 逐条人工归类，每条都可复核；脚本只负责校验长度、写字段、打印分布。
 *
 * 五个阶段是跨题型可比的抽象（不是某类题的专属步骤），
 * 这样方案设计 / 排序 / 辩论 / 商业分析的练习才能汇总到同一张画像上。
 *
 * 运行：node scripts/tag-stages.js && node scripts/sync-data.js
 */
const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', 'server', 'data', 'questions.json');

const STAGES = [
  {
    id: 'read', no: '01', name: '读题与锁定交付物',
    hint: '圈出硬约束、确认指标口径、看清到底要交付几样东西、识别题目里的机制变化',
    advice: '练的时候先花 30 秒把题目逐句拆成「要我给什么 / 不能踩什么 / 有什么隐藏前提」，写在纸上再开口。这一步漏了，后面答得再漂亮也是答另一道题。'
  },
  {
    id: 'frame', no: '02', name: '立标准与拆维度',
    hint: '先定统一标准或比较口径，再拆用户分层、原因维度、候选分类；不立标准就逐个争论是最常见的翻车点',
    advice: '每次开口前先说「我们按哪 2–3 个维度来判断」，并坚持用同一套标准量完所有选项。维度先立住，讨论才收得了口。'
  },
  {
    id: 'core', no: '03', name: '给出核心结论',
    hint: '定位、立场、优先级顺序、选型、具体数字——要给出一个别人能接着往下搭的结论，而不是「看情况」',
    advice: '别把结论留到最后。先亮一句能被反驳的判断（定位 / 立场 / 选哪个），再用后面的论据去撑它；结论先行也方便小组分工。'
  },
  {
    id: 'support', no: '04', name: '论据、方案与验证',
    hint: '论据彼此不重叠、方案与原因一一对应、每条挂可衡量指标、补反方视角与风险',
    advice: '给每条理由编号并检查是否重叠；每个方案后面跟一句「怎么知道它有效」。补一句反方视角再化解，会明显更稳。'
  },
  {
    id: 'close', no: '05', name: '收敛、取舍与回扣',
    hint: '说明不做什么及为什么、推动一致结论、留汇报时间、回扣题目最初的目标',
    advice: '讨论过半就主动收口：「我们按这个标准，结论是……，砍掉的是……，理由是……」。最后一定回扣题目问的那个目标，别让结论飘走。'
  }
];

/* 每条对照项的阶段：顺序与 questions.json 中该题 checklist 顺序一一对应 */
const MAP = {
  // 方案设计类（119 条）
  d1:  ['read','frame','core','close','frame','support'],
  d2:  ['read','frame','frame','support','support'],
  d3:  ['frame','frame','core','read','close','support'],
  d4:  ['read','frame','frame','frame','support','support'],
  d5:  ['read','frame','core','support','support','support','close'],
  d6:  ['read','frame','frame','frame','support','support','close'],
  d7:  ['read','frame','frame','close','close','support','support','read'],
  d8:  ['read','frame','core','close','read','support','support','close'],
  d9:  ['core','frame','core','support','support','support','frame','support'],
  d10: ['read','frame','read','close','support','support','support','close'],
  d11: ['read','frame','frame','core','support','support','close'],
  d12: ['read','read','frame','frame','core','support','close'],
  d13: ['read','frame','core','frame','support','support','close'],
  d14: ['read','frame','read','core','support','support','close'],
  d15: ['read','frame','core','support','support','support','close'],
  d16: ['read','frame','core','support','support','support','close'],
  d17: ['read','frame','frame','frame','core','support','support','close'],
  d18: ['read','frame','frame','core','support','support','close'],
  d19: ['read','frame','frame','core','support','support','close'],
  d20: ['read','frame','frame','support','support','support','close'],

  // 优先级排序类
  p1: ['frame','frame','read','core','close','close'],
  p2: ['frame','frame','read','frame','frame'],
  p3: ['frame','frame','frame','core','support','close','close'],
  p4: ['read','frame','frame','read','close','frame','close'],
  p5: ['read','frame','core','frame','read','support','support','close'],
  p6: ['read','frame','frame','frame','frame','read','close','close'],
  p7: ['read','frame','frame','core','support','support','support','close'],
  p8: ['read','frame','core','support','support','close','close'],
  p9: ['read','frame','frame','core','support','support','close'],
  p10: ['read','read','frame','frame','core','support','close'],

  // 两难辩论类
  m1: ['read','frame','support','support','close','close'],
  m2: ['read','read','frame','core','close','support'],
  m3: ['read','frame','support','support','close','close'],
  m4: ['read','read','core','support','support','read','close'],
  m5: ['read','frame','support','core','support','support','close','close'],
  m6: ['read','read','core','support','support','support','support','close'],
  m7: ['read','read','frame','core','support','support','close'],
  m8: ['read','frame','core','support','support','support','close'],
  m9: ['read','frame','frame','core','support','support','close'],
  m10: ['read','read','frame','core','support','support','close'],

  // 商业分析类
  b1: ['frame','frame','support','support','support','close'],
  b2: ['read','frame','frame','core','close','support'],
  b3: ['frame','frame','support','support','core','support','close'],
  b4: ['read','core','core','support','close','support','close'],
  b5: ['read','core','frame','support','support','frame','support','close'],
  b6: ['frame','frame','core','support','frame','frame','support','close'],
  b7: ['frame','close','support','frame','support','support','support','close'],
  b8: ['core','frame','frame','support','frame','core','close','core'],
  b9: ['read','frame','core','support','support','close','close'],
  b10: ['read','frame','frame','core','support','support','close'],
  b11: ['read','frame','frame','core','support','support','close'],
  b12: ['read','read','frame','support','core','support','close']
};

/* 第七轮后共 365 条：方案设计 140 / 排序 70 / 辩论 69 / 商业 86。
   按框架阶段：read 61 / frame 94 / core 43 / support 105 / close 62。
   数值以 node scripts/check-bank.js 的实际输出为准；这里只作人工复核提示。 */

const bank = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const valid = new Set(STAGES.map(s => s.id));
const errors = [];
const seen = new Set();

bank.questions.forEach(q => {
  if (seen.has(q.id)) errors.push(q.id + ': id 重复');
  seen.add(q.id);
  const arr = MAP[q.id];
  if (!arr) { errors.push(q.id + ': 缺少阶段映射'); return; }
  if (arr.length !== q.checklist.length) {
    errors.push(q.id + ': 映射 ' + arr.length + ' 条，但对照项有 ' + q.checklist.length + ' 条');
    return;
  }
  arr.forEach((s, i) => {
    if (!valid.has(s)) errors.push(q.id + ' 第 ' + (i + 1) + ' 条: 非法阶段 ' + s);
  });
});
Object.keys(MAP).forEach(id => {
  if (!seen.has(id)) errors.push('映射表里有题库中不存在的题: ' + id);
});

if (errors.length) {
  console.error('阶段映射校验未通过：');
  errors.forEach(e => console.error('  - ' + e));
  process.exit(1);
}

bank.stages = STAGES;
bank.questions.forEach(q => {
  q.checklist.forEach((c, i) => { c.stage = MAP[q.id][i]; });
});
fs.writeFileSync(FILE, JSON.stringify(bank, null, 2) + '\n', 'utf8');

const dist = {};
let total = 0;
bank.questions.forEach(q => q.checklist.forEach(c => {
  dist[c.stage] = (dist[c.stage] || 0) + 1;
  total += 1;
}));
console.log('已给 ' + total + ' 条对照项打上框架阶段标签');
STAGES.forEach(s => console.log('  ' + s.no + ' ' + s.name + '：' + (dist[s.id] || 0) + ' 条'));
console.log('阶段定义已写入 questions.json 顶层 stages；请接着运行 node scripts/sync-data.js');
