# @tidaltolabs/markdown-stream

框架无关的 Markdown 流式增量分块、尾部语法防闪烁修补与**可扩展自定义围栏**渲染引擎，专为 AI Agent（SSE / WebSocket）长回答与实时预览场景打造，零运行时第三方依赖。

## 核心特性

- **时间维度增量分块（`splitStreamingMarkdown`）**：将流式全文确定性地拆分为已闭合稳定段（`settled`）与末尾进行中段（`streaming`），配合 32 位 FNV-1a 哈希与稳定主键 `key`，让 Vue `v-memo` 或 React `React.memo` 对已闭合历史段落零重绘。
- **可扩展自定义围栏一等公民（`createFenceRegistry` / `defineCustomFence`）**：
  - 使用者可自由定义 `mermaid`、`echarts`、`kpi-card` 或任意自定义围栏；
  - 支持优先级调度（`priority`）、结构化 `info` 参数解析（例如 ```` ```mermaid layout=elk title="架构图" ````）、抽出为独立组件或保留在正文（`behavior: 'extract' | 'inline'`），以及自带 `parse(body, ctx)`（可选只在闭合时解析或流式实时解析）。
- **`extract-matched-only` 与 Block Styler 无缝衔接**：只抽出注册的重量级自定义围栏，普通代码块（`sql`/`ts`/`json`）继续留在 Markdown 段交由 `@tidaltolabs/markdown-block-styler` 统一美化。
- **尾部防闪烁修补（`remendStreamingMarkdown`）**：仅作用于末尾进行中的 Markdown 段，消除 `**未闭合`、`~~未闭合`、`` `未闭合 `` 与 `[半截](url` 闪烁。
- **有界 LRU 增量渲染管线（`createStreamingMarkdownPipeline`）**：内置默认 500 条 LRU 缓存，只缓存已闭合 `settled` 段落，流式末段不占用缓存预算。

## 快速上手

```ts
import MarkdownIt from "markdown-it";
import {
  createFenceRegistry,
  createStreamingMarkdownPipeline,
  defineCustomFence,
} from "@tidaltolabs/markdown-stream";

const md = new MarkdownIt({ html: false, breaks: true });

// 1. 注册任意自定义围栏（例如 echarts、mermaid 或业务指标卡）
const fenceRegistry = createFenceRegistry([
  defineCustomFence({
    kind: "echarts",
    match: "echarts",
    behavior: "extract",
  }),
  defineCustomFence({
    kind: "mermaid",
    match: ["mermaid", "mmd"],
    behavior: "extract",
  }),
  defineCustomFence({
    kind: "kpi-card",
    match: /^kpi(?:-grid)?$/i,
    behavior: "extract",
    parse: (body) => JSON.parse(body),
  }),
]);

// 2. 创建增量流式管线
const pipeline = createStreamingMarkdownPipeline({
  renderMarkdown: (source) => md.render(source),
  fenceStrategy: "extract-matched-only",
  fenceRegistry,
  anchorMatchers: [
    {
      anchorType: "chart-ref",
      pattern: /^\[\[chart:([a-zA-Z0-9_-]+)\]\]$/,
      partialPattern: /^\[\[chart:[a-zA-Z0-9_-]*\]?$/,
    },
  ],
  extractTables: true,
  autoAlignNumericColumns: true,
});

// 3. 在每次 SSE 增量抵达时调用
const segments = pipeline.process(sseFullText, isStreaming);
```

## 工程门禁命令

```bash
pnpm run typecheck      # 严格 TS 编译检查与契约类型测试
pnpm run test:coverage  # vitest 逐文件 100% 覆盖率门禁
pnpm run build          # 产出 ESM JS 与 .d.ts 声明
pnpm run verify         # 依次执行以上三项全量门禁
```

## 高阶富流式解析 (`parseRichStreamSegments`, 0.2.0+)

当宿主不直接对接 `markdown-it` HTML 管线（如 React/Vue 分组件渲染、Canvas 交互或拆分结构化表格）时，可直接调用 `parseRichStreamSegments(source, { isStreaming })` 一次性产出强类型片段数组（覆盖 `markdown` / `echarts` / `mermaid` / `table` / `anchor` / `custom_fence`）：

```ts
import { parseRichStreamSegments } from "@tidaltolabs/markdown-stream";

const richSegments = parseRichStreamSegments(sseFullText, { isStreaming: true });
```
