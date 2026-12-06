---
title: markdown-stream 项目开发规约
type: agents-guide
status: active
updated: 2026-12-06
applies_to: 全仓库
---

# AGENTS.md · markdown-stream 开发规约

> 本文件对仓库内所有 Agent 会话具有强制约束力。与用户全局规约叠加生效；冲突时以本文件为准。

---

## 一、项目定位（不可漂移）

为流式 Markdown（AI Agent SSE / WebSocket、长文档实时编辑预览）提供**框架无关、零 DOM 依赖、确定性高缓存命中率**的增量分块、尾部未闭合语法修补与**可扩展自定义围栏**渲染管线。

### 设计公理

1. **框架与 DOM 无关** —— 不依赖 Vue、React、DOM 或文件系统；`renderMarkdown` 与自定义围栏解析器均通过显式契约注入，可在 Node.js、Worker 与浏览器无缝运行。
2. **自定义围栏为一等公民** —— `echarts`、`mermaid` 或任何宿主业务围栏均不硬编码在分块内核里；通过 `FenceRegistry` 与 `defineCustomFence()` 统一接入匹配、提取/内联行为、流式状态判定与负载解析。
3. **历史已闭合块确定性稳定** —— 在 `isStreaming === true` 追加后续 token 时，先前已闭合（`settled`）分段的位置 `key` 与内容 `hash` 严禁发生漂移。
4. **流结束零残留收口** —— `isStreaming` 切换为 `false` 时，所有分段（含未闭合围栏与半截锚点）必须确定性转换为 `settled`，不残留任何加载态。

---

## 二、技术栈约束（硬性）

| 项 | 规定 | 理由 |
|---|---|---|
| 语言 | TypeScript `^5.9.3`，Node.js ≥ 22，ESM（`"type": "module"`） | 与主仓与兄弟包 `@tidaltolabs/markdown-echarts` 统一 |
| 运行时依赖 | **零依赖**（`dependencies` 为空） | 保持超轻体积与零供应链传递风险 |
| 包管理 | `pnpm@11.5.0`（`packageManager` 锁定） | 与 TidaltoLabs 兄弟仓保持一致 |
| 禁止引入 | 任何 DOM / UI 框架 / 网络 / 文件系统运行时依赖 | 违反纯计算引擎与多端同构边界 |

---

## 三、测试与覆盖率门禁

| 层级 | 目标 |
|---|---|
| `src/**/*.ts` 全部源码 | **逐文件 100%** 语句、分支、函数及行（`vitest.config.ts` 强制） |
| `tests/types/` 类型契约 | `tsc --noEmit` 零错误 |

### 必须具备的测试层级

1. **单元测试**：FNV-1a 哈希、围栏 `info` 参数解析、自定义围栏注册表优先级与错误隔离、`remend` 边界、GFM 表格数值列对齐推算。
2. **状态机与集成测试**：Nested 围栏长度匹配、`extract-all` / `extract-matched-only`、`AnchorMatcher` 半截防闪烁与完整匹配、有界 LRU 缓存淘汰。
3. **SSE 随机切片模糊测试（Fuzzing）**：对混合文档按 1~7 字符随机步长模拟逐帧 SSE 喂入，断言零异常、历史块哈希零漂移、终帧结构与全量调用等价。

---

## 四、代码与文档规范

1. **注释与文档字符串一律简体中文**，标识符采用标准英文。
2. 公共函数与模块头部必须提供清晰的中文注释，说明职责、边界与注意事项。
3. 线形时间复杂度约束：所有行扫描与 `remend` 正则禁止引入指数级回溯（ReDoS）。
