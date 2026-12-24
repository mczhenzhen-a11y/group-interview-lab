## 改了什么

<!-- 一句话说明范围；涉及题库请列出题 id -->

## 改动类型

- [ ] 题库内容（新增 / 修正题目或拆解）
- [ ] 前端视图或样式
- [ ] 后端接口或数据层
- [ ] 脚本 / 工作流 / 自动化
- [ ] 文档或治理

## 关联

<!-- 关联 issue，如 Closes #12；没有可写「无」 -->

## 提交前自检

- [ ] `npm run check` 通过，题数 / 岗位分布 / 阶段分布符合预期
- [ ] 题库改动已运行 `npm run sync`（或 `expand:N` → `tag-stages.js` → `sync-data.js`）重新生成 `src/data.js`
- [ ] `src/data.js` 与 `server/data/questions.json` 深比较一致
- [ ] `node --check` 遍历改动过的 JS 无语法错误
- [ ] 新增题目的 `source` 写清出处与改写说明，标注证据强度，没有编造链接或企业名
- [ ] 交卷前不暴露 `reference` / `checklist` / `traps` / `sample`
- [ ] 交卷 → 对照卡 → 勾选覆盖 → 练习记录 → 能力画像全链路可用
- [ ] 390px 窄屏无横向溢出，控制台无报错
- [ ] 没往项目里加付费墙、订阅、广告、按校按届授权或按次 AI 打分
- [ ] 文档 / 变更记录 / 路线图与改动保持一致（若涉及）

内容原则与字段规范见 [CONTRIBUTING.md](../CONTRIBUTING.md)，协作约定见 [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md)。
