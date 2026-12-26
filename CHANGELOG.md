---
title: 变更记录
type: changelog
status: active
updated: 2026-12-06
related:
  - "[[ROADMAP]]"
---

# CHANGELOG · @tidaltolabs/markdown-stream

## [0.9.2] - 2026-12-26

### 变更
- 随 `markdown-kit v0.9.2` 全 15 仓严格锁步对齐发布（无功能行为变更）。

## [0.9.1] - 2026-12-26

### 新增

- 新增零运行时依赖同源插件 `cjkEmphasisPlugin`、`isCjkEmphasisPunctuation` 及结构化兼容类型 `CjkEmphasisPluginOptions`、`MarkdownItLike`、`MarkdownItInlineStateLike`（严格 O(n) 线性复杂度、零 `\u200B` 污染、内置数学/HTML/裸 URL 三道防误改护栏）。

### 修复

- 修复 `remendStreamingMarkdown` 对流式末尾恰好吐到闭合粗体首个星号（如 `**建议关注：*`）时多补成 `***` 的闪烁边界（兼容转义 `\*` 与 `\\*`）。
- 新增 `tests/cjk-emphasis.test.ts` 并补充 CJK 流式半闭合、行内解析与契约类型测试（12 文件 / 30 测试，保持逐文件 100% 覆盖率）。

## [0.9.0] - 2026-12-23

### 变更
- 随 `markdown-kit v0.9.0` 全 15 仓严格锁步对齐发布（无功能行为变更）。

## [0.8.2] - 2026-12-19

### 变更
- 随 `markdown-kit v0.8.2` 全 14 仓严格锁步对齐发布。

## [0.8.1] - 2026-12-19

- 全 14 仓锁步对齐 `v0.8.1`（无功能行为变更）。

## [0.8.0] - 2026-12-19

### 新增
- 闭合表格段新增 LRU 派生缓存（`noWrapColumns` / 强类型 `InlineToken`），支持 `transformSettledSegment` 与 `cacheTableDerived`。

### 优化与修复
- 保持 `splitParagraphs` 默认值为 `false` 以 100% 向后兼容（长文档流式聊天场景请显式传 `splitParagraphs: true`）。
- 重复内容段的自定义缓存命中时保留当前段 `key` 与 `range`，无附加分类器时避免重复 `fenceRegistry.clone()`。

## [0.7.4] - 2026-12-18

- 补齐 `"sideEffects": false` 声明并完成 `publint` 打包校验；
- 随 `markdown-kit` 全生态锁步统一升版至 `0.7.4`。

## [0.7.3] - 2026-12-18

- `parseInlineTokens` 新增 `unsafeLinkFallback?: "label" | "raw"` 安全降级策略配置；
- `computeNoWrapColumns` 新增 `alwaysNoWrapRightAligned?: boolean`，支持窄表右对齐数值列始终防折行；
- 随 `markdown-kit` 全生态锁步统一升版至 `0.7.3`。

## [0.7.2] - 2026-12-17

- `isSafeInlineHref` 补拦 `/%5c` 与 `%5c`（大小写不敏感）URL 编码反斜杠协议相对路径绕过；
- `computeNoWrapColumns` 新增 `alignments`（右对齐数值列默认不折行）与 `onlyWhenWideColumnExists`（窄表不全部锁死），并在表头超宽时跳过无效样本行扫描。

## [0.7.1] - 2026-12-17

- `parseInlineTokens` 默认拦截 `javascript:` / `data:` / `vbscript:` 等危险协议并支持 URL 平衡括号匹配，同时允许自定义 `validateHref`；
- 新增视觉宽单位防折行计算 `computeNoWrapColumns` 与 `pruneTableColumns` 别名；
- 重构 `./chat` `createChatStreamParser` 为单趟管线解析，补齐默认内置栅栏注册并完整透传 `StreamingPipelineOptions`。

## [0.7.0] - 2026-12-17

- 增强 `remendStreamingMarkdown`（行内代码掩码防污染、安全单 `*` 斜体与嵌套半截链接）、`Splitter` `splitParagraphs` 模式、导出行内解析器（`parseInlineTokens`、`stripInlineMarkdown`、`computeCompactColumns`）与 `./chat` 对话流式助手。
- 随 `markdown-kit` 全生态锁步统一升版至 `0.7.0`。

## [0.6.0] - 2026-12-15

- 随 `markdown-kit` 全生态锁步统一升级版本号至 `0.6.0`（无接口破坏性变更）。

## [0.2.0] - 2026-12-11

### 新增
- 新增框架无关的高阶富流式分段解析入口 `parseRichStreamSegments()` 与 `DEFAULT_AGENT_FENCE_CLASSIFIERS`、`DEFAULT_AGENT_ANCHOR_MATCHERS`
- 统一拆解普通 Markdown 文本（`markdown`）、ECharts（`echarts`）、Mermaid/mmd（`mermaid`）、结构化 GFM 表格（`table`，含 `headers`/`alignments`/`rows`）、自定义围栏（`custom_fence`）及 `[[chart:<id>]]`、`[[artifact:<type>:<id>]]` 锚点（`anchor`），同步补齐流式半截防闪烁能力
- 新增 GitHub Actions OIDC npm Trusted Publishing 自动化发布任务（附带 `--provenance` 溯源签名）

## [0.1.0] - 2026-12-06

### 新增
- 发布 `@tidaltolabs/markdown-stream` 初始正式版，零运行时第三方依赖，同时支持浏览器与 Node.js
- 提供线性状态机 `splitStreamingMarkdown()`：支持 `settled` / `streaming` 生命周期、CommonMark 多重反引号与波浪线嵌套围栏匹配、行级 `AnchorMatcher`（含 `partialPattern` 流式半截防闪烁）、可选 GFM `extractTables` 与 ID 列排除的数值列右对齐识别
- 将自定义围栏（`echarts`、`mermaid` 或任意业务卡片围栏）作为一等公民设计：新增 `createFenceRegistry()` 与 `defineCustomFence()`，支持优先级路由、`extract-all` / `extract-matched-only` 双策略、结构化 `info` 参数解析以及可选流式/落定自定义负载解析与错误记录
- 提供尾部未闭合语法防闪烁修补器 `remendStreamingMarkdown()`（支持半截链接/图片、`unclosedBold`、`unclosedStrikethrough`、`unclosedInlineCode`、可选行内 `$` 与自定义扩展规则）
- 提供带 `FNV-1a` 哈希与有界 LRU 缓存的增量管线 `createStreamingMarkdownPipeline()`（仅缓存 `settled` Markdown 段，避免流式高频抖动）
