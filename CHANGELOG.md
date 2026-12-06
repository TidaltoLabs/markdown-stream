---
title: 变更记录
type: changelog
status: active
updated: 2026-12-06
related:
  - "[[ROADMAP]]"
---

# CHANGELOG · @tidaltolabs/markdown-stream

## [0.1.0] - 2026-12-06

### 新增
- 发布 `@tidaltolabs/markdown-stream` 初始正式版，零运行时第三方依赖，同时支持浏览器与 Node.js
- 提供线性状态机 `splitStreamingMarkdown()`：支持 `settled` / `streaming` 生命周期、CommonMark 多重反引号与波浪线嵌套围栏匹配、行级 `AnchorMatcher`（含 `partialPattern` 流式半截防闪烁）、可选 GFM `extractTables` 与 ID 列排除的数值列右对齐识别
- 将自定义围栏（`echarts`、`mermaid` 或任意业务卡片围栏）作为一等公民设计：新增 `createFenceRegistry()` 与 `defineCustomFence()`，支持优先级路由、`extract-all` / `extract-matched-only` 双策略、结构化 `info` 参数解析以及可选流式/落定自定义负载解析与错误记录
- 提供尾部未闭合语法防闪烁修补器 `remendStreamingMarkdown()`（支持半截链接/图片、`unclosedBold`、`unclosedStrikethrough`、`unclosedInlineCode`、可选行内 `$` 与自定义扩展规则）
- 提供带 `FNV-1a` 哈希与有界 LRU 缓存的增量管线 `createStreamingMarkdownPipeline()`（仅缓存 `settled` Markdown 段，避免流式高频抖动）
