---
title: markdown-stream 演进路线图
type: roadmap
status: active
updated: 2026-12-06
related:
  - "[[AGENTS]]"
  - "[[CHANGELOG]]"
  - "[[M01-initial-release]]"
---

# ROADMAP · @tidaltolabs/markdown-stream

## 当前版本与里程碑状态

| 里程碑 | 目标版本 | 状态 | 核心交付 |
|---|---|---|---|
| [[M01-initial-release]] | `0.1.0` | `completed` | 增量状态机分块、尾部 `remend` 修补、有界 LRU 渲染缓存、可扩展 `FenceRegistry` 自定义围栏与 `AnchorMatcher` 契约 |
| M02 多格式与工作台接入 | `0.2.0` | `planned` | 补充更多内置围栏适配预设与增量差分统计钩子 |

## 决策索引

- [[D1-custom-fence-architecture]]：自定义围栏扩展架构（`FenceRegistry`、`defineCustomFence` 与双策略分流）
