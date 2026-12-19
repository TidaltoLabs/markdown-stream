# @tidaltolabs/markdown-stream

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

框架无关的 Markdown 流式增量分块、尾部语法防闪烁修补与**可扩展自定义围栏**渲染引擎（当前锁步版本 `0.8.1`，**零第三方运行时依赖**），专为 AI Agent（SSE / WebSocket）长回答与实时预览场景打造。

## 核心特性

- **确定性时间分块（`splitStreamingMarkdown`）**：将流式全文拆分为已闭合稳定段（`settled`）与末尾进行中段（`streaming`），配合 32 位 FNV-1a 哈希生成稳定主键 `key`，让 Vue `v-memo` / React `React.memo` 对已闭合历史段落做到**零重绘**。
- **高阶富流式解析（`parseRichStreamSegments`，`0.2.0` 新增）**：不强绑定 `markdown-it`，直接输出强类型联合段（`markdown` / `echarts` / `mermaid` / `custom_fence` / `table` / `anchor`），原生内置 `[[chart:id]]` 与 `[[artifact:type:id]]` 锚点匹配及结构化 GFM 表格提取。
- **一等公民自定义围栏（`createFenceRegistry` / `defineCustomFence`）**：支持 `priority` 优先级调度、结构化 `info` 参数解析、抽离独立渲染（`extract`）或内联（`inline`），以及仅抽取匹配围栏（`extract-matched-only`）将普通代码块留给 `@tidaltolabs/markdown-block-styler`。
- **尾部防闪烁修补（`remendStreamingMarkdown`）**：仅作用于流式末尾片段，自动闭合未配对的加粗 `**`、删除线 `~~`、行内代码 `` ` ``、链接文本与 URL 占位 `[text](url)`（当仅闭合文本时自动补全 URL 占位）（以及可选行内公式 `$`）。
- **有界 LRU 增量管线（`createStreamingMarkdownPipeline`）**：内置默认 500 条 LRU 缓存，只缓存 `settled` 段落。

## 安装

```bash
pnpm add @tidaltolabs/markdown-stream
```

## 快速上手

### 1. 富流式分段解析（推荐配合 Vue/React 分组件渲染，如 `agent-web-demo`）

```ts
import { parseRichStreamSegments } from "@tidaltolabs/markdown-stream";

const richSegments = parseRichStreamSegments(sseFullText, {
  isStreaming: true,
  extractTables: true,
});
// 输出类型涵盖: "markdown" | "echarts" | "mermaid" | "table" | "anchor" | "custom_fence"
```

### 2. 结合 `markdown-it` 的增量 HTML 缓存管线

```ts
import MarkdownIt from "markdown-it";
import {
  createFenceRegistry,
  createStreamingMarkdownPipeline,
  defineCustomFence,
} from "@tidaltolabs/markdown-stream";

const md = new MarkdownIt({ html: false, breaks: true });

const fenceRegistry = createFenceRegistry([
  defineCustomFence({ kind: "echarts", match: "echarts", behavior: "extract" }),
  defineCustomFence({ kind: "mermaid", match: ["mermaid", "mmd"], behavior: "extract" }),
  defineCustomFence({
    kind: "kpi-card",
    match: /^kpi(?:-grid)?$/i,
    behavior: "extract",
    parse: (body) => JSON.parse(body),
  }),
]);

const pipeline = createStreamingMarkdownPipeline({
  renderMarkdown: (source) => md.render(source),
  fenceStrategy: "extract-matched-only",
  fenceRegistry,
  extractTables: true,
  autoAlignNumericColumns: true,
});

const segments = pipeline.process(sseFullText, isStreaming);
```

## 文档导航

| 文档 | 内容摘要 | 适用读者 |
|---|---|---|
| [使用指南](docs/guide.md) | 增量分块、尾部 Remend 防抖、自定义围栏及与组件框架协同最佳实践 | 前端流式渲染开发者 |
| [完整 API 与参数参考](docs/api-reference.md) | `parseRichStreamSegments`、`createStreamingMarkdownPipeline`、`splitStreamingMarkdown`、`remendStreamingMarkdown` 全参数与类型 | 深入定制与封装作者 |
| [跨仓对接契约](docs/integration.md) | 与 `agent-protocol` 占位符、`markdown-block-styler`、`markdown-mermaid`、`table-export` 集成方案 | 全栈研发 |
| [架构决策与里程碑](docs/decisions/D1-custom-fence-architecture.md) | 既有工程设计与演进决策存档 | 架构维护者 |

## 本地验证

```bash
pnpm run verify   # typecheck + test:coverage (100% gate) + build
```

## 开源协议

[Apache-2.0](LICENSE)
