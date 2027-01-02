# 群面拆解台 · Group Interview Workbench

面向**产品岗校招同学**的群面练习项目。按题型拆解群面题目：先自己搭架构，交卷之后才展开预置拆解与逐条对照。

> **开源 · 免费 · 非营利**
> 没有付费墙、没有订阅 / 通行证、没有按校按届授权、不接广告、不做按次 AI 打分点评、不承诺「包过」。
> 代码 MIT，题库与拆解内容（原创改写部分）CC BY-SA 4.0，详见 [LICENSE](LICENSE)。
> 按 OPC（One Person Company，一人公司）方式维护：AI 辅助 + 自动化脚本 + 开源协作，见 [docs/OPC.md](docs/OPC.md)。

---

## 它解决什么问题

校招群面真正的痛点不是「题做得少」，而是**拿到题没有系统的思维框架**。所以这里不提供标准答案背诵，而是「陪练做骨架、示范库做底座」：

1. 只给题，不给答案；
2. 三步分步追问，逼出自己的思路；
3. 交卷前**绝不暴露** `reference` / `checklist` / `traps` / `sample`；
4. 交卷后展开标准拆解与逐条对照，自己勾选「覆盖 N / 总项」；
5. 回到题型页看同类题，对照项按五个框架阶段归拢成能力画像。

所有拆解内容写死、可审校，没有会漂移的 AI 现场打分。

**当前规模**：4 类题型 / 52 道题 / 365 条对照项 / 5 个框架阶段。
题型：方案设计、优先级排序、两难辩论、商业分析；岗位标签：产品经理 / 产品运营 / 通用。

---

## 快速开始

零依赖、无构建步骤，只需要 Node.js（建议 18+）。

```bash
npm start          # 启动本地服务，默认 http://127.0.0.1:8787
npm run check      # 题库体检（字段、出处、题型归属、阶段标签、岗位分布）
```

服务同时托管静态页面与 `/api/v1` REST 接口；监听 `PORT` 环境变量，绑定 `0.0.0.0`，适合直接部署到单端口容器 / PaaS。
push 或 PR 时 `.github/workflows/ci.yml` 会自动跑 JS 语法检查、题库体检与离线兜底一致性，不需要本地安装任何依赖。

---

## 目录结构

```
prototype/
├── index.html                 前端入口（云 SDK 与公开配置在这里初始化）
├── assets/styles.css          视觉：一张被红笔批注过的拆题草稿
├── assets/viz-*.svg           4 张站内信息图（练习闭环 / 题型破题口 / 五阶段 / OPC 四层）
├── src/
│   ├── app.js                 Hash 路由、状态机、各视图渲染、交卷流程
│   ├── repository.js          数据访问层：题库 /api/v1 + 离线兜底 + 云账号与记录
│   └── data.js                自动生成的离线兜底题库（请勿手改）
├── server/
│   ├── index.js               零依赖 Node HTTP 服务 + REST API
│   ├── store.js               题库读取、匿名记录落盘、统计、能力画像聚合
│   ├── auth.js                自建账号模块（前端已退役，保留兼容）
│   └── data/
│       ├── questions.json     ★ 题库唯一真源
│       └── records.json        匿名练习记录（本地）
├── scripts/
│   ├── sync-data.js           真源 → src/data.js
│   ├── check-bank.js          题库体检
│   ├── tag-stages.js          给对照项打「框架阶段」标签（显式映射，幂等）
│   └── expand-bank*.js        历次扩题脚本（可复核的素材与改写留档）
├── docs/                      产品说明、技术架构、OPC 实践说明与文档索引
├── .github/                   issue / PR 模板、CI 与 Pages 工作流
├── PORTFOLIO.md               作品集式项目档案（数据范围、工作流、交付物、复盘）
├── CODE_OF_CONDUCT.md         协作约定
├── SECURITY.md                密钥、隐私素材与报告方式
├── CHANGELOG.md               版本沿革
├── ROADMAP.md                 近期可做、长期方向与明确不做的事
├── LICENSE
├── README.md
└── CONTRIBUTING.md
```

**单一真源**：`server/data/questions.json` 是题库唯一真源。前端联网时走 `/api/v1/bootstrap`，后端不可达时用 `window.GM_DATA`（`src/data.js`）离线兜底。改完真源必须运行 `npm run sync`（或对应的 `expand:N` 脚本）重新生成兜底文件。

---

## 五个框架阶段

能力画像把跨题型可比的拆题动作归成五段，所有题型汇总到同一张画像上：

| 阶段 | 含义 |
|---|---|
| `read` | 读题与锁定交付物 |
| `frame` | 立标准与拆维度 |
| `core` | 给出核心结论 |
| `support` | 论据、方案与验证 |
| `close` | 收敛、取舍与回扣 |

打标方式刻意不用关键词猜测：`scripts/tag-stages.js` 用「题 id + 条目序号」的显式映射表逐条归类，可人工复核。

---

## 数据与隐私

- **不登录也能完整练习**，匿名记录按浏览器 `clientId` 隔离，只存本机 / 本地匿名通道。
- 登录方式为微信 / WorkBuddy 账号 OAuth，凭据由平台托管，本项目不保存密码、不持有 AppID / AppSecret。
- 登录态记录写云数据库 `practice_records`，`owner_id` 默认 `auth.uid()`，RLS 按本人隔离；换设备可读。
- 登录后可在「练过的题」页把本机匿名历史**一键迁云**（逐条插入、幂等、失败可重试）。
- 重新发布 / 覆盖部署会重置随包的本地 `records.json`，登录态云端记录不受影响。

---

## 域名与部署

- 已发布的在线域名（平台分配）：`https://group-interview-lab-75454.app.workbuddy.host`
  完整分享链接需带 `?sharecode=`，否则校验会出现 403。
- 部署入口是 `node server/index.js`；`HOST` 默认 `0.0.0.0`，`PORT` 由平台注入。
- 自定义域名需要自行在注册商完成注册、实名与解析，并在应用管理页确认是否支持绑定；
  本项目不代为注册域名、不涉及任何付费服务。

### 发布到 GitHub / GitHub Pages

**可以，而且是零配置可用的静态站点**：前端是无构建的原生 HTML/CSS/JS + hash 路由
（`#/about`、`#/records` 等），`src/data.js` 已内置完整题库作为离线兜底，
不需要 npm install、不需要构建、不需要后端。

以 `prototype/` 作为仓库根目录即可：

```bash
cd prototype
git init && git add . && git commit -m "init: 群面拆解台"
git remote add origin https://github.com/<你的账号>/<仓库名>.git
git push -u origin main
```

然后在仓库 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**；
仓库自带的 `.github/workflows/pages.yml` 会在每次 push 到 `main` 时自动部署，
只把 `index.html`、`assets/`、`src/` 打包成静态产物，不会把 `server/`、`scripts/` 暴露出去。
静态产物会注入 `GM_STATIC` 标记，前端据此跳过 `/api/v1` 探测、直接用 `src/data.js` 兜底。

本项目当前的公开仓库与 Pages 站点：

- 仓库：<https://github.com/mczhenzhen-a11y/group-interview-lab>
- 站点：<https://mczhenzhen-a11y.github.io/group-interview-lab/>

静态部署下的能力边界（这是设计内的降级，不是故障）：

| 能力 | GitHub Pages | 自建 Node 服务 / 平台发布域名 |
|---|---|---|
| 题库 52 题、题型拆解、交卷前不泄答案 | 可用 | 可用 |
| 预置对照卡、逐条自检 | 可用 | 可用 |
| 练过的题、练习记录 | 可用（存浏览器 localStorage，最多 50 条） | 可用（服务端 `records.json`） |
| 分类统计、五阶段能力画像 | 可用（按本机记录计算） | 可用 |
| 微信 / WorkBuddy 账号登录 | 不可用 | 可用 |
| 云端练习记录、换设备同步、匿名记录迁云 | 不可用 | 可用 |

云登录不可用的原因是 `publishableKey` 由服务端做精确 Origin 匹配、OAuth 回跳域名需在平台注册；
`src/repository.js` 的 `cloudUsable()` 会检测当前域名，不一致时显式关闭云通道并给出提示，
匿名练习完全不受影响。若需要跨设备同步，请部署 `node server/index.js` 并配套自己的云服务，
或直接使用上面平台分配的发布域名。

---

## 项目文档与治理

项目按 [OPC 方式](docs/OPC.md) 维护：一个人借助 AI 辅助、自动化脚本与开源协作网络完成资料归纳、题库扩写、体检、部署与文档，重点是把流程做成可复现、可审校、可交接的系统，而不是堆生成结果。完整的项目全貌、数据边界与已知限制见 [PORTFOLIO.md](PORTFOLIO.md)。

| 想了解 | 看 |
|---|---|
| 文档总索引 | [docs/README.md](docs/README.md) |
| 用户、题型、五阶段、为什么不做 AI 打分 | [docs/PRODUCT.md](docs/PRODUCT.md) |
| 分层、API、三种部署形态、云通道与隐私 | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| 版本沿革与版本约定 | [CHANGELOG.md](CHANGELOG.md) |
| v0.10.0 呈现层改动说明 | [docs/RELEASE-v0.10.0.md](docs/RELEASE-v0.10.0.md) |
| OPC 创新设计报告 | [docs/OPC-INNOVATION-REPORT.md](docs/OPC-INNOVATION-REPORT.md) |
| 评审视频策划与分镜脚本 | [docs/REVIEW-VIDEO-SCRIPT.md](docs/REVIEW-VIDEO-SCRIPT.md) |
| 做什么 / 不做什么 | [ROADMAP.md](ROADMAP.md) |
| 加题流程、字段规范、内容原则 | [CONTRIBUTING.md](CONTRIBUTING.md) |
| 协作约定 / 密钥与隐私素材 | [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [SECURITY.md](SECURITY.md) |
| 许可与非商业化声明 | [LICENSE](LICENSE) |

站内顶栏的「关于开源」（`#/about`）与这些文档对齐，题数、对照项数随题库自动更新。

---

## 参与贡献

补题、修错、改文案都欢迎。加题流程、字段规范与内容原则见 [CONTRIBUTING.md](CONTRIBUTING.md)。

核心原则先说在前面：

- **不编造**题目、链接、企业名；
- 面经中的企业标注一律视为**作者自述**，不宣称是企业官方真题；
- 题干**改写不照抄**，逐题标注出处与证据强度；
- 每道题都要有完整的预置对照卡（`constraints` / `steps` / `reference` / `checklist` / `traps`）。

---

## 明确不做的事

不收费、不订阅、不接广告、不做 AI 现场打分、不承诺包过；也不做虚拟队友、计时模拟和打分报告。练的始终是拆题与表达结构。

---

## 许可

见 [LICENSE](LICENSE)：代码 MIT；题库与拆解内容的原创改写部分 CC BY-SA 4.0，原始素材权利归各自作者，出处见每题 `source` 字段。
