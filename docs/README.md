# 文档索引

不知道该看哪份文件时，从这里开始。**想先看整体方案与阶段路线，读 [OPC-PLAN.md](OPC-PLAN.md)。**

## 想快速上手

| 需求 | 文件 |
|---|---|
| 30 秒了解这是什么、怎么跑起来 | [README.md](../README.md) |
| 加一道题、改文案、改字段 | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| 项目全貌、数据边界、可核验指标 | [PORTFOLIO.md](../PORTFOLIO.md) |

## 想理解设计与实现

| 需求 | 文件 |
|---|---|
| 整体方案：四层架构、分工、运营闭环、里程碑 | [OPC-PLAN.md](OPC-PLAN.md) |
| 用户是谁、练什么、为什么不做 AI 打分 | [PRODUCT.md](PRODUCT.md) |
| 分层、API、三种部署形态、云通道与隐私 | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 一个人怎么靠脚本与自动化维护这个项目 | [OPC.md](OPC.md) |
| OPC 创新设计报告（定位 / 创新 / 验证 / 第三方合规） | [OPC-INNOVATION-REPORT.md](OPC-INNOVATION-REPORT.md) |
| 评审视频策划与分镜脚本（六要点 / 26 镜 / 逐字旁白） | [REVIEW-VIDEO-SCRIPT.md](REVIEW-VIDEO-SCRIPT.md) |

## 治理与协作

| 需求 | 文件 |
|---|---|
| 许可、素材权利、非商业化声明 | [LICENSE](../LICENSE) |
| 版本沿革 | [CHANGELOG.md](../CHANGELOG.md) |
| v0.10.0 改动细节（笔记本答题底板、左右对照） | [RELEASE-v0.10.0.md](RELEASE-v0.10.0.md) |
| 做什么 / 不做什么 | [ROADMAP.md](../ROADMAP.md) |
| 协作约定 | [CODE_OF_CONDUCT.md](../CODE_OF_CONDUCT.md) |
| 密钥、隐私素材与报告方式 | [SECURITY.md](../SECURITY.md) |
| 模板与自动化检查 | [.github/](../.github) |

## 站内对应入口

网页顶栏「关于开源」对应 `#/about`，内容与这里的 `README.md`、`LICENSE`、`CONTRIBUTING.md`、`PORTFOLIO.md` 对齐；站内数字（题数 / 对照项数）随题库自动更新，不需要手改。

## 维护约定

- 题库唯一真源是 `server/data/questions.json`，任何文档里的题数、对照项数都以 `npm run check` 输出为准。
- 改产品定位或「明确不做的事」，需同步 `README.md`、`LICENSE`、`ROADMAP.md`、`PRODUCT.md` 与站内关于页。
- 新增文档请同时更新本索引与 `README.md` 的文档章节。
