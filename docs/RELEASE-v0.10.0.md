# v0.10.0 改动说明 — 笔记本答题底板与左右对照

> 一次**呈现层专项**：改的是「怎么写」和「怎么对照」，不改题库真源，不改交卷流程，不改任何预置内容。

## 1. 版本速览

| 项 | 值 |
|---|---|
| 版本 | v0.10.0 |
| 日期 | 2026-12-29 |
| 提交 | `5d2076f`（`feat: v0.10.0 笔记本答题底板与交卷后左右对照`） |
| 上一版 | v0.9.1（框架参考收纳为可展开区块） |
| 类型 | 内容类之外的 UI / 交互专项，小版本递增 |
| 变更规模 | 6 个文件，+113 / −16 行 |
| 线上 | GitHub Pages `https://mczhenzhen-a11y.github.io/group-interview-lab/`（v0.10.0） |
| 数据规模 | 52 题 / 365 条对照项 / 4 类题型 / 5 个框架阶段（与 v0.8.0 起一致） |

**需求来源（用户原话）**：「答题部分用笔记本样式的底板图，答题完后对照卡部分用左右对照的方式对比答题思路」。
v0.10.0 把这两句拆成三个可验收的改动：答题底板、交卷后左右对照、左右两侧的覆盖数联动。

---

## 2. 改动一：答题区改为笔记本纸底板

### 2.1 结构变化（`src/app.js`）

```html
<!-- 改前 -->
<div id="asks">${askHtml}</div>

<!-- 改后 -->
<div class="ask-paper" id="asks">
  <div class="ask-paper-cap"><span>拆题草稿</span><span>共 ${q.steps.length} 问 · 只写自己的思路</span></div>
  ${askHtml}
</div>
```

`askHtml` 的生成逻辑完全没动：仍是三步追问逐问展开、写完一问才解锁下一问。只是在外面套了一层纸页容器，并在顶部加了一行页眉（宋体「拆题草稿」+ 无衬线小字说明）。

### 2.2 纸纹实现（`assets/styles.css`）

用**可伸缩的 CSS 渐变**而不是固定位图，这是本次的关键取舍：textarea 可拉伸、窄屏宽度不固定，位图会拉伸失真或露白边。

| 视觉元素 | 实现 |
|---|---|
| 淡蓝横线，28px 行距 | `linear-gradient(to bottom, transparent 0, transparent 27px, #e8eef2 27px, #e8eef2 28px)`，`background-size: 100% 28px`，`repeat` |
| 朱砂装订线（36–37px 处） | 第二层 `linear-gradient(to right, ...)`，色 `var(--vermilion-rule)`，`no-repeat`，撑满整页高度 |
| 一列装订孔 | `.ask-paper::before`，`radial-gradient` 画孔 + 描边，`background-size: 38px 84px`，`repeat-y`，`pointer-events: none` |
| 纸底色 | `#fffefb`，1px `var(--rule)` 边框 |
| 页眉 | 下细线 `var(--rule-2)`，左侧宋体墨蓝，右侧说明小字 `var(--ink-3)` |

### 2.3 输入框贴合横线

```css
.ask-paper .ask-q   { line-height: 28px; margin-bottom: 0; }
.ask-paper .ask-area {
  display: block; background: transparent; border: 0; border-radius: 0;
  padding: 0 6px; line-height: 28px; font-size: 14px; min-height: 84px;
}
.ask-paper .ask-area:focus { outline: 2px solid var(--blue-soft); background: transparent; }
```

`line-height: 28px` 与横纹周期严格对齐，`min-height: 84px` 正好三行；去掉原有的底色、圆角、边框，聚焦态只给一圈墨蓝淡描边，视觉上是「直接写在纸上」而不是「往输入框里填字」。`.ask-block` 去掉 `border-top`、`padding` 改为 `14px 0 28px`，让每问之间由横线自然分隔。

### 2.4 窄屏

820px 以下 `padding` 从 `0 26px 26px 50px` 收为 `0 16px 22px 44px`，保留装订孔列宽，正文不被挤窄。

---

## 3. 改动二：交卷后改为左右对照

### 3.1 结构变化（`src/app.js` 的 `renderReview()`）

```html
<!-- 改前：上下堆叠 -->
<div class="reveal">
  <div class="answer-card">…你刚才写的…</div>
  <div class="review">…对照卡…</div>
</div>

<!-- 改后：左右两栏 -->
<div class="reveal">
  <div class="compare">
    <div class="compare-col compare-mine">
      <div class="compare-sticky">
        <div class="compare-head">…我的思路…</div>
        <div class="answer-body">${answerHtml}</div>
        <div class="compare-score">…覆盖 <strong id="mineScore">0</strong> / ${q.checklist.length} 条…</div>
      </div>
    </div>
    <div class="compare-col compare-ref">
      <div class="review">…原有对照卡全部内容…</div>
    </div>
  </div>
  <div class="end-row">…回到题型页…</div>
</div>
```

右侧 `.review` 内部**一个字段都没动**：题目埋了哪些限制、框架阶段印章、对照清单、易踩的坑、一句示范思路，全部原样搬进右栏。左栏的 `answerHtml` 也仍是交卷前写下的原文 `esc()` 转义后展示。

### 3.2 栅格与视觉层级（`assets/styles.css`）

| 规则 | 作用 |
|---|---|
| `.compare { display: grid; grid-template-columns: minmax(0, .82fr) minmax(0, 1.18fr); }` | 左窄右宽，右栏要放长对照卡；`minmax(0, …)` 防长内容撑破栅格 |
| `border-top: 3px solid var(--vermilion)` + `margin-top: 40px` | 顶部朱砂线贯通两栏，明确「交卷后」的分界 |
| `.compare-ref { border-left: 1px solid var(--rule); }` | 中间细线分隔，不抢朱砂线 |
| `.compare-mine { padding: 22px 26px 28px 0 }` / `.compare-ref { padding: 22px 0 28px 30px }` | 两栏贴线但不挤字 |
| `.compare-sticky { position: sticky; top: 20px; }` | 滚动右侧长对照卡时，自己的答案始终可见 —— 这是「左右对照」真正解决的问题 |
| `.compare-tag`（墨蓝宋体 17px） / 右栏 `.review-title`（朱砂） | 左右两栏用产品既有的双色区分「我写的」与「预置的」 |
| `.compare-mine .answer-body` | `var(--paper-2)` 底 + 1px 边框 + **2px 墨蓝左边线** |
| `.compare-ref .review { margin-top: 0; border-top: 0; padding-top: 0 }` | 抵消原上下结构里的分隔线，避免两栏顶部出现双线 |

### 3.3 截图审计后的两处修正

首版在浏览器里截图复核时发现两个问题，已在本次提交内一并修掉：

1. **右栏「对照卡」标题被挤成两行** → `.compare-ref .review-title { white-space: nowrap; }` 配 `.compare-ref .review-head { flex-wrap: wrap; }` 与 `.compare-ref .review-sub { min-width: 0; }`，标题不折行、副标题可换行。
2. **左栏横线纸纹压住答案文字** → 左栏答案卡**不复用纸纹**，改为 `--paper-2` 素底 + 墨蓝左边线。纸纹只属于答题区，属于「写」；对照区属于「比」，视觉语言分开。

### 3.4 820px 以下回退为上下堆叠

```css
@media (max-width: 820px) {
  .compare { grid-template-columns: 1fr; }
  .compare-mine { padding: 20px 0 22px; }
  .compare-ref { padding: 22px 0 28px; border-left: 0; border-top: 1px solid var(--rule); }
  .compare-sticky { position: static; }
}
```

窄屏下左右并排会让两栏都太窄，因此改单列、分隔线由竖线换横线，并关闭 sticky（单列里 sticky 会把左栏固定在屏顶挡住内容）。

---

## 4. 改动三：左右覆盖数联动

`updateScoreLine()` 原来只更新右侧对照清单底部的 `#scoreLine`（覆盖 N / 总数 + 覆盖刻度条）并写记录。本次加两行：

```js
const mine = $('#mineScore');
if (mine) mine.textContent = String(n);
window.GMRepo.updateCovered(n, checked);
```

效果：勾选右侧任一对照项，左栏底部的「覆盖 N / 总条数」实时同步，朱砂数字与右侧刻度条指向同一个 `n`，形成「看对照 → 勾自检 → 看自己的思路还差多少」的闭环。

**边界**：这只是用户手工勾选的计数镜像，不是评分。产品约定「不做 AI 现场打分点评」不变，系统不判断答案好坏、不给分数、不排序。

---

## 5. 版本号同步清单

按 `CHANGELOG.md` 的版本约定，版本号同时写在 4 类位置，本次全部从 `0.9.1` 更新为 `0.10.0`：

| 文件 | 位置 |
|---|---|
| `package.json` | `version` |
| `server/index.js` | 文件头注释、`/api/v1/bootstrap` 的 `meta.version`、`/api/v1/health` 的 `version`、启动日志 |
| `src/app.js` | 文件头注释、关于页 `.about-ver` 展示文案 |
| `src/repository.js` | 文件头注释 |

另在 `CHANGELOG.md` 新增 `[0.10.0]` 条目（调整 4 条 + 不变 2 条）。

---

## 6. 变更文件清单

| 文件 | 变化 |
|---|---|
| `src/app.js` | +32 / −8：纸页容器与页眉、`renderReview()` 两栏重写、`#mineScore` 联动、版本号 |
| `assets/styles.css` | +70：`.ask-paper` 系列、`.compare` 系列、820px 断点 |
| `server/index.js` | 4 处版本号 |
| `src/repository.js` | 文件头版本号 |
| `package.json` | 版本号 |
| `CHANGELOG.md` | 新增 v0.10.0 条目 |

---

## 7. 明确不变的部分

- 题库唯一真源 `server/data/questions.json` 未改一行，`src/data.js` 离线兜底无需重新生成。
- 三步追问的解锁逻辑、交卷按钮、交卷前不暴露 `reference` / `checklist` / `traps` / `sample` 的规则不变。
- 预置对照卡字段、每条对照项的五阶段标签（`read / frame / core / support / close`）不变。
- `GMRepo.updateCovered()`、练习记录写入与云端同步链路不变，记录数据结构无迁移。
- 开源、免费、非营利；代码 MIT、内容 CC BY-SA 4.0；不收费、不订阅、不接广告、不做按次 AI 打分、不承诺包过。

---

## 8. 验证与发布状态

| 检查 | 结果 |
|---|---|
| `npm run check`（题库体检） | 通过：4 类 / 52 题 / 365 条对照项，5 阶段分布 61 / 94 / 43 / 105 / 62；字段完整、出处已标注、题型归属有效 |
| GitHub Actions `Check` | success |
| GitHub Actions `Pages` | success，Pages 站点已更新到 v0.10.0 |
| 线上浏览器复验 | 答题纸纹、两栏对照、勾选联动、820px 以下堆叠均正常，0 console error |
| 静态资源版本号 | 沿用 `?v=$V` 提交号注入，无 CDN 旧缓存问题 |
| `workbuddy.host` 发布链接 | 仍停留在 **v0.9.0**（v0.9.1 / v0.10.0 未覆盖）；如需覆盖需按约定先备份线上练习记录并重新授权 |

> 提醒：Pages 域名下云登录 / 跨设备同步 / 匿名记录迁云仍为设计内降级；host 覆盖发布不会自动带上 v0.10.0 的改动。

---

## 9. 与前后版本的关系

- **v0.9.1**：把题型页与分析页近 2000 字的「框架参考」收成点击展开的 `<details>`，减少静态长文。
- **v0.10.0**：继续「减少冗余文本、强化视觉结构」的方向，但作用在**练习主路径**上 —— 写答案时有纸页载体，交卷后能把自己的思路与预置对照卡并排看，而不是上下滚动来回翻。
- **后续**：本次未新增题目、未新增文档治理项、未调整 OPC 四层结构；如需继续扩题库，按 `CONTRIBUTING.md` 与 `npm run expand:*` 流程走内容版本。

详细版本沿革见 [CHANGELOG.md](../CHANGELOG.md)，文档总索引见 [docs/README.md](README.md)。
