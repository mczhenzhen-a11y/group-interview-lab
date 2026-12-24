# 安全与隐私说明

## 仓库里没有密钥

- `index.html` 中的 `GM_PUBLIC_CONFIG` 是**公开配置**：`endpoint`、`oauthRelayBaseUrl`、`publishableKey` 都是设计上可公开的客户端值，不是 AppSecret、不是密码，也不用于服务端权限判断。请勿「出于好意」把它们改成环境变量或删掉后又塞进其它文件。
- 微信 / WorkBuddy 账号 OAuth 的凭据由平台托管，本项目**不保存密码、不持有 AppID / AppSecret**。
- 服务端的匿名练习记录落在 `server/data/records.json`，该文件已被 `.gitignore` 排除，不随仓库分发；`store.js` 在文件缺失时会自建空文件。
- 登录态记录写云数据库 `practice_records`，`owner_id` 默认 `auth.uid()`，由 RLS 策略按本人隔离；前端不自行拼装越权查询。

## 数据边界

| 数据 | 存放位置 | 谁能读 |
|---|---|---|
| 匿名练习记录 | 浏览器 localStorage / 服务端 `records.json` | 本机 `clientId` 隔离，未绑定账号 |
| 登录态练习记录 | 云数据库 `practice_records` | 仅本人（RLS） |
| 题库与拆解内容 | `server/data/questions.json`、`src/data.js` | 所有人（CC BY-SA 4.0 原创改写部分） |

题库素材只允许来自**公开发布的资料**：公开面经、专栏、讨论区、整理文档、公开文章与视频标题信息。不应收录个人隐私、未授权内部资料、付费课程内容、账号密码或联系方式。详见 [CONTRIBUTING.md](CONTRIBUTING.md) 的内容原则与 [PORTFOLIO.md](PORTFOLIO.md) 的数据范围。

## 报告问题

本仓库没有单独的私有报告通道，请通过 **issue** 提交，并遵守两点：

1. **不要贴密钥、令牌、他人的个人信息或完整的隐私数据**；给出可复现的最小描述即可。
2. 涉及**素材权利或隐私内容**的移除请求，写明具体题 id 或文件路径与依据，核实后会移除或重新改写，流程见 [LICENSE](LICENSE)。

关于覆盖发布：平台发布域名的**覆盖发布会重置随包的本地 `records.json`**，登录态云端记录不受影响。这是部署行为而非安全问题，操作前需要维护者明确确认，见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
