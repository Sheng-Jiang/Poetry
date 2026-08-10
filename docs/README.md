# 文档索引

| 位置 | 内容 | 何时该看 |
|---|---|---|
| [`DATA-INVENTORY.md`](./DATA-INVENTORY.md) | **数据清单** —— 全部持久化数据资产：两套 RAG 语料、HITL 日志、配额计数、对象存储桶、凭据；谁在读、能不能删 | 动任何数据、语料或存储之前 |
| [`deployment/DEPLOY.md`](./deployment/DEPLOY.md) | Firebase flavor 部署（Hosting + Functions + Firestore） | 部署 Web 版 |
| [`deployment/DEPLOY-CLOUDBASE.md`](./deployment/DEPLOY-CLOUDBASE.md) | 知识库控制台入口与**语料更新流程**；小程序后端云函数部署。（混元 Web flavor 部分已于 2026-08-10 退役，仅存历史） | 更新 RAG 语料、部署 `battle-*` 云函数 |
| [`deployment/SETUP.md`](./deployment/SETUP.md) | 小程序本地开发环境搭建、云函数与集合创建 | 首次搭小程序环境 |
| [`release/PUBLISH.md`](./release/PUBLISH.md) | 小程序提审与发布清单 | 发版 |
| [`vision/`](./vision/) | 产品愿景规划 | 想清楚要做什么 |
| [`design/`](./design/) | 各功能的设计文档（spec）**历史记录** | 想知道某功能当初为什么这么设计 |
| [`plans/`](./plans/) | 各功能的实施计划**历史记录** | 想知道某功能是分几步做出来的 |
| [`progress/`](./progress/) | 分阶段执行的进度台账 | 承接一个做到一半的任务 |
| [`test/strategy.md`](./test/strategy.md) | 测试策略：测什么、为什么这么组织 | 加测试之前 |

仓库整体布局见 [`CLAUDE.md`](../CLAUDE.md) 的 Repo layout 一节；
`../archive/` 存放已被取代的材料，**不要据此做决策**。

## 给 agent 的两条提醒

1. **`design/` 与 `plans/` 是历史档案。** 里面写的路径反映的是文档撰写当时的仓库状态，
   2026-08-10 的重组之后**没有回改**（回改会篡改历史记录）。以 `CLAUDE.md` 和本索引为准。
2. **新的 spec 请写到 `docs/design/`，计划写到 `docs/plans/`。** superpowers 技能默认会往
   `docs/superpowers/specs|plans/` 写，那是旧位置 —— 写完请移到此处。
