# 技术架构

## 总览

无构建、零第三方运行时依赖：原生 HTML/CSS/JS 前端 + Node 内置 `http` 的后端服务。前端可以脱离后端作为纯静态站点运行，后端可以脱离前端单独提供 `/api/v1` 接口。

```
index.html
  ├── assets/styles.css        视觉层
  ├── src/data.js             自动生成的离线兜底题库（window.GM_DATA）
  ├── src/repository.js       数据访问层：题库 / 记录 / 账号 / 云
  └── src/app.js              hash 路由、状态机、视图渲染、交卷流程

server/index.js               零依赖 HTTP 服务 + 静态托管 + /api/v1
server/store.js               题库读取、匿名记录落盘、统计、能力画像聚合
server/data/questions.json    ★ 题库唯一真源
server/data/records.json      匿名练习记录（运行时生成，已 gitignore）

scripts/                      扩题、打标、同步、体检（离线工具，不参与运行时）
.github/workflows/            CI 体检 + Pages 自动部署
```

## 数据层与单一真源

`server/data/questions.json` 是唯一真源。`scripts/sync-data.js` 由它生成 `src/data.js`（`window.GM_DATA`）；两者必须 VM 深比较一致，这是 CI 与本地验证的固定检查项。

`src/repository.js` 的 `init()` 决定数据来源：

- 静态站点由构建注入 `window.GM_STATIC`，**跳过 `/api/v1` 探测**，直接 `fallback()` 用 `src/data.js`；
- 否则请求 `/api/v1/bootstrap`，成功则 `online = true` 并缓存返回数据；
- 请求不可达则 `online = false` 并回落到 `window.GM_DATA`。

`categories()` / `questions()` / `stages()` / `meta()` 都从 `cache || fallback()` 读，视图层不直接碰真源或 fetch。

## REST 接口

前缀 `/api/v1`，全部为 JSON。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/health` | 健康检查，含 `meta.version` |
| GET | `/bootstrap` | 一次性取分类、题目、阶段、元信息 |
| GET | `/categories` | 分类列表 |
| GET | `/questions` | 题目列表（支持筛选参数） |
| GET | `/questions/:id` | 单题 |
| GET | `/stats` | 分类统计与五阶段能力画像 |
| GET / POST | `/practice-records` | 读 / 写匿名练习记录 |
| PATCH | `/practice-records/last/covered` | 更新最近一条记录的覆盖明细 |
| POST | `/auth/*` | 自建账号兼容端点（前端已退役，保留兼容） |

`/server/`、`/scripts/`、`/api/v1` 之外的敏感路径按 403 处理；`OPTIONS` 直接 204。产品会话 token 走 `X-GM-Token` 头——平台反代会注入自己的 `Authorization`，早期用 `Bearer` 判定会误伤，故服务端优先读 `x-gm-token`，仅在没有时才兼容解析 `Authorization` 里的 64 位十六进制串。

## 状态与交卷流程

`src/app.js` 用 hash 路由（`#/`、`#/category/:id`、`#/question/:id`、`#/bank`、`#/records`、`#/profile`、`#/analysis`、`#/about`）加一个集中的 `state` 对象；`render()` 按 `state.view` 分发到各 `renderXxx()`。

关键不变量：**`reference` / `checklist` / `traps` / `sample` 只在 `state.submitted[q.id]` 为真后才渲染**。三步追问按 `state.unlocked` 逐问放开，全部完成才能交卷。交卷时 `saveRecord()` 落一条记录，交卷后勾选对照项会 `updateCovered()` 更新 `checked` 索引数组；早期无明细的记录由 `legacyRecords` 排除在画像之外。

能力画像 `stats()` 返回 `byStage` / `weakestStage` / `profileSample` / `legacyRecords`；服务端 `store.js` 的 `profileOf()` 只用 `Array.isArray(r.checked)` 的记录，且 `total >= 3` 才参与 `weakestStage`。静态站点下 `getStats()` 改为读本机记录算 `localStats()`，不会显示空画像。

## 云通道与登录

`index.html` 通过 CDN 加载云 SDK 全局脚本，并用 `GM_PUBLIC_CONFIG`（`endpoint` / `oauthRelayBaseUrl` / `publishableKey`）**只初始化一次** `window.GMCloud`。

```
cloudUsable() = GMCloud 存在
             && GM_PUBLIC_CONFIG.endpoint 存在
             && new URL(endpoint).origin === location.origin
```

Origin 必须一致：`publishableKey` 由服务端做精确匹配、OAuth 回跳域名需在平台注册。不一致时云通道显式关闭，匿名练习不受影响。

- `authSignIn(provider)` 调 `signInWithOAuth({ provider, redirectTo })`，同标签页跳转以保留 PKCE；启动时先分发回调，按 `provider` 调 `handleWechatWebCallback()` 或 `handleWorkBuddyCallback()`，成功后清 `code` / `state` / `provider` / `error*`，保留 `sharecode` 与 hash。回调签发的会话优先，避免随后 `getSession()` 把刚登录用户覆盖成 `null`。
- 登录态记录写云数据库 `practice_records`，`owner_id TEXT NOT NULL DEFAULT auth.uid()`，配 4 条 owner-only RLS 策略。
- `migrateLocalRecords()` 逐条插入本机匿名记录，成功后把 id 记入 `gm.migratedRecordIds`（上限 500）实现幂等，`allRecords()` 过滤已迁移的匿名副本。

## 三种部署形态

| 形态 | 入口 | 题库来源 | 练习记录 | 云能力 |
|---|---|---|---|---|
| 本地 Node 服务 | `npm start`（`0.0.0.0` + `PORT`，默认 8787） | `/api/v1/bootstrap` | 服务端 `records.json` | 关闭（Origin 不匹配） |
| 平台发布域名 | `node server/index.js`，`PORT` 由平台注入 | `/api/v1/bootstrap` | 服务端 `records.json` | **可用**（登录、云端记录、迁云） |
| GitHub Pages | `.github/workflows/pages.yml` 产物 | `src/data.js` 离线兜底 | 浏览器 localStorage（上限 50 条） | **不可用**（设计内降级） |

平台发布域名 `https://group-interview-lab-75454.app.workbuddy.host` 的完整分享链接需带 `?sharecode=`，否则平台会判「链接不完整」。

**静态构建**：工作流只把 `index.html`、`assets/`、`src/` 打进 `_site`，不暴露 `server/`、`scripts/`、`docs/`。构建时注入 `<script>window.GM_STATIC = true;</script>`，并给 CSS 与三个 JS 加 `?v=<commit>`；每次部署 URL 变化，避免 Pages CDN 缓存旧脚本导致浏览器执行旧逻辑。

**覆盖发布**会重置随包的本地 `records.json`（登录态云端记录不受影响），执行前需维护者明确授权。

## 验证体系

| 层次 | 检查 |
|---|---|
| 语法 | `node --check` 遍历 `src/*.js`、`scripts/*.js`、`server/*.js` |
| 内容 | `npm run check`（`scripts/check-bank.js`）：id 唯一、题型与岗位、出处标注、字段完整、`stage` 合法、分布统计 |
| 一致性 | VM 深比较 `src/data.js` 与 `questions.json` |
| 自动化 | `.github/workflows/ci.yml`，push / PR 时跑上述三项 |
| 人工 | 真实浏览器走完三步 → 交卷 → 对照卡 → 勾选覆盖 → 记录 → 画像；390px 窄屏无横向溢出；控制台 0 报错 |

部署后另做线上复验（静态标记生效、无 `/api/v1` 请求、题库数量正确），并清理验证产生的练习记录与截图。

## 已知边界

- GitHub Pages 域名下云登录、云端记录、跨设备同步、匿名记录迁云不可用；匿名练习、统计、能力画像可用。
- `server/auth.js` 为早期自建账号模块，前端已退役，仅保留兼容。
- 前端不做 AI 现场打分，云 SDK 只用于账号与数据库，不用于生成题解。

更多见 [PRODUCT.md](PRODUCT.md)、[SECURITY.md](../SECURITY.md)、[PORTFOLIO.md](../PORTFOLIO.md)。
