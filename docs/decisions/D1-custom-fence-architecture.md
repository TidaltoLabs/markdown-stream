---
title: D1 · 自定义围栏扩展架构设计
type: decision
status: accepted
updated: 2026-12-06
related:
  - "[[AGENTS]]"
  - "[[ROADMAP]]"
---

# D1：以可插拔注册表（`FenceRegistry`）承载自定义围栏扩展

## 背景
早期的流式分块方案将 `"echarts"` 等语言名称硬编码在状态机内，随着 `mermaid`、`kpi-card`、`sql-preview` 等新型交互式块不断涌现，硬编码无法满足多宿主（AI 工作台 / MorphDoc 预览）按需接入与独立扩展需求。

## 选项
1. 继续通过散落的字符串数组参数传递围栏名；
2. 设计 `CustomFenceDefinition` + `createFenceRegistry()` + `parseFenceInfo()` + 通用类型参数 `FenceStreamSegment<TData>`。

## 决定
采用选项 2，同时保留轻量数组参数 `fenceClassifiers` 作为语法糖，底层统一规整为 `FenceRegistry` 路由。

## 理由
- 支持宿主通过 `defineCustomFence()` 为特定语言绑定优先级（`priority`）、提取策略（`extract` / `inline`）与自定义正文解析器（`parse`），`echarts`、`mermaid` 与业务自定义块完全平等；
- 结合 `fenceStrategy: 'extract-matched-only'`，只有命中注册表的重量级自定义围栏才会拆成独立 `FenceStreamSegment` 延迟渲染，普通代码块留在 `markdown` 段内交由 `@tidaltolabs/markdown-block-styler` 统一套壳美化。

## 代价与边界
- `splitStreamingMarkdown` 不负责把自定义围栏直接渲染成 HTML/Vue/React 节点，而是输出携带 `kind`、`meta`、`closed` 与可选 `parsed` 的纯数据描述对象交由宿主渲染。
