'use strict';
/* 题库体检：node scripts/check-bank.js
 * 校验每类题数、每题必填字段、出处标注、id 唯一、题型归属有效。
 */
const fs = require('fs');
const path = require('path');
const bank = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'server', 'data', 'questions.json'), 'utf8'));

const errors = [];
const catIds = new Set(bank.categories.map(c => c.id));
const stageIds = new Set((bank.stages || []).map(s => s.id));
const ids = new Set();

if (!bank.stages || bank.stages.length < 3) errors.push('题库缺少框架阶段定义 stages');

bank.questions.forEach(q => {
  const tag = q.id || '(无 id)';
  if (ids.has(q.id)) errors.push(tag + ': id 重复');
  ids.add(q.id);
  if (!catIds.has(q.categoryId)) errors.push(tag + ': 题型归属无效 ' + q.categoryId);
  ['title', 'source', 'duration', 'prompt'].forEach(k => {
    if (!q[k] || !String(q[k]).trim()) errors.push(tag + ': 缺 ' + k);
  });
  if (!['pm', 'ops', 'both'].includes(q.role)) errors.push(tag + ': 岗位标签 role 无效（应为 pm / ops / both）');
  if (!q.constraints || q.constraints.length < 3) errors.push(tag + ': 隐含约束少于 3 条');
  if (!q.steps || q.steps.length !== 3) errors.push(tag + ': 分步追问不是 3 步');
  q.steps && q.steps.forEach((s, i) => {
    if (!s.hint || !s.placeholder) errors.push(tag + ': 第 ' + (i + 1) + ' 问缺 hint/placeholder');
  });
  if (!q.reference || !q.reference.reallyAsking || !q.reference.sample) errors.push(tag + ': 标准拆解缺字段');
  if (!q.reference || !q.reference.outline || q.reference.outline.length < 5) errors.push(tag + ': 标准拆解少于 5 步');
  if (!q.checklist || q.checklist.length < 5) errors.push(tag + ': 对照清单少于 5 条');
  q.checklist && q.checklist.forEach((c, i) => {
    if (!c.label || !c.detail) errors.push(tag + ': 对照项 ' + (i + 1) + ' 缺 label/detail');
    if (!stageIds.has(c.stage)) errors.push(tag + ': 对照项 ' + (i + 1) + ' 缺合法框架阶段 stage');
  });
  if (!q.traps || q.traps.length < 3) errors.push(tag + ': 翻车点少于 3 条');
  if (!/面经|专栏|牛客|公开|B 站|文章|改写|复盘/.test(q.source)) errors.push(tag + ': 出处未标注来源');
});

bank.categories.forEach(c => {
  if (!c.framework || c.framework.length < 5) errors.push(c.id + ': 通用架构少于 5 步');
  if (!c.pitfalls || c.pitfalls.length < 3) errors.push(c.id + ': 翻车点少于 3 条');
  if (!c.examPoint || !c.sourceNote) errors.push(c.id + ': 缺考点或出处说明');
});

console.log('题库：' + bank.categories.length + ' 类 / ' + bank.questions.length + ' 题');
bank.categories.forEach(c => {
  const n = bank.questions.filter(q => q.categoryId === c.id).length;
  console.log('  ' + c.no + ' ' + c.name + '：' + n + ' 题');
});
console.log('对照项合计：' + bank.questions.reduce((s, q) => s + q.checklist.length, 0) + ' 条');
['pm', 'ops', 'both'].forEach(r => {
  console.log('  岗位 ' + (r === 'pm' ? '产品经理' : r === 'ops' ? '产品运营' : '通用') + '：' + bank.questions.filter(q => q.role === r).length + ' 题');
});
if (bank.stages) {
  const dist = {};
  bank.questions.forEach(q => q.checklist.forEach(c => { dist[c.stage] = (dist[c.stage] || 0) + 1; }));
  console.log('框架阶段：' + bank.stages.length + ' 阶段 / ' +
    bank.stages.map(s => s.name + ' ' + (dist[s.id] || 0) + ' 条').join(' · '));
}

if (errors.length) {
  console.error('\n发现 ' + errors.length + ' 个问题：');
  errors.forEach(e => console.error('  - ' + e));
  process.exit(1);
}
console.log('\n体检通过：所有题目字段完整、出处已标注、题型归属有效。');
