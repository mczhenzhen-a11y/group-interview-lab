'use strict';
/* 题库同步：server/data/questions.json（唯一真源） -> src/data.js（离线兜底）
 * 每次扩充题库后运行：node scripts/sync-data.js
 * 前端联网时走 /api/v1/bootstrap；断网或后端未启动时才用 data.js 兜底。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const src = path.join(ROOT, 'server', 'data', 'questions.json');
const dest = path.join(ROOT, 'src', 'data.js');

const bank = JSON.parse(fs.readFileSync(src, 'utf8'));
if (!Array.isArray(bank.categories) || !Array.isArray(bank.questions)) {
  throw new Error('questions.json 格式不合法');
}

const header = `/* 群面拆解台 — 离线兜底题库（自动生成，请勿手改）
 * 真源：server/data/questions.json
 * 重新生成：node scripts/sync-data.js
 * 联网时前端走 /api/v1/bootstrap，此文件仅用于后端不可达时兜底。
 */
`;
const body = 'window.GM_DATA = ' + JSON.stringify(bank, null, 2) + ';\n';
fs.writeFileSync(dest, header + body, 'utf8');

console.log('已同步 src/data.js：' + bank.categories.length + ' 类 / ' + bank.questions.length + ' 题');
