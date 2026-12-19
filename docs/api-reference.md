# markdown-stream 完整 API 与参数参考

本文档列出 `@tidaltolabs/markdown-stream@0.8.1` 的全部函数、配置接口、默认规则与返回值结构（含 `./chat` 单趟缓存解析与 `computeNoWrapColumns`）。

---

## 1. 高阶富流式解析 (`rich-segments.ts`)

### `parseRichStreamSegments(source: string, options?: RichStreamParseOptions): RichStreamSegment[]`

| 配置项 (`RichStreamParseOptions`) | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `isStreaming` | `boolean` | `false` | 是否处于流式追加状态（影响 `settled`/`streaming` 判定与尾部修补） |
| `extractTables` | `boolean` | `true` | 是否将 GFM 表格提取为独立 `RichTableSegment` |
| `fenceStrategy` | `"extract-all" \| "extract-matched-only"` | `"extract-matched-only"` | 默认只抽出 `DEFAULT_AGENT_FENCE_CLASSIFIERS`（`echarts` / `mermaid`）与 `customFences` |
| `customFences` | `readonly CustomFenceDefinition[]` | `[]` | 追加自定义围栏（`kind`, `match`, `behavior`, `parse?`, `priority?`, `parseWhileStreaming?`） |
| `extraAnchorMatchers` | `readonly AnchorMatcher[]` | `[]` | 追加行级自定义锚点（自动叠加 `DEFAULT_AGENT_ANCHOR_MATCHERS`） |
| `remend` | `false \| RemendOptions` | 默认开启 | 传 `false` 可彻底关闭尾部未闭合语法自动补全 |

输出 `RichStreamSegment` 联合类型：
- `RichMarkdownSegment` (`type: "markdown"`, `renderSource`)
- `RichEchartsSegment` (`type: "echarts"`, `code`, `closed`, `info`, `meta`)
- `RichMermaidSegment` (`type: "mermaid"`, `code`, `closed`, `info`, `meta`)
- `RichCustomFenceSegment<TData>` (`type: "custom_fence"`, `fenceKind`, `code`, `closed`, `lang`, `info`, `meta`, `parsed?`, `parseError?`)
- `RichTableSegment` (`type: "table"`, `headers`, `rows`, `alignments`)
- `RichAnchorSegment` (`type: "anchor"`, `anchorKind`, `targetId`, `raw`, `artifactType?`, `params: Record<string, string>`)

*(另导出常量：`DEFAULT_AGENT_FENCE_CLASSIFIERS`、`DEFAULT_AGENT_ANCHOR_MATCHERS`。)*

---

## 2. 底层流式切分与管线 (`splitter.ts`, `pipeline.ts`, `fence-registry.ts`, `remend.ts`, `table-parser.ts`)

| 函数 / 接口 | 核心签名与默认值 | 说明 |
|---|---|---|
| `splitStreamingMarkdown(source, options)` | `options: SplitStreamingOptions`（`isStreaming` 必填；`fenceStrategy` 默认 `"extract-all"`；`extractTables` 默认 `false`；`autoAlignNumericColumns` 默认 `true`） | 返回基础 `StreamSegment[]`（`markdown` / `fence` / `anchor` / `table`） |
| `createStreamingMarkdownPipeline(options)` | `options: StreamingPipelineOptions`（`renderMarkdown` 必填，`maxCacheSize = 500`） | 返回 `{ process(source, isStreaming), clearCache(), getStats() }` |
| `defineCustomFence(def)` / `createFenceRegistry(defs?)` | 注册/合并/按 `priority` 匹配自定义围栏 | `behavior`: `"extract" \| "inline"`；`match`: 字符串/数组/正则/谓词 |
| `remendStreamingMarkdown(raw, options?)` | `unclosedStrikethrough = true`、`unclosedInlineCode = true`、`unclosedInlineMath = false` 等 | 仅修补末尾未闭合行内格式符号 |
| `parseFenceInfo(rawInfo)` / `fnv1aHash(input)` | 提取围栏语言、`flags` 键值对与稳定 32 位哈希 | — |
| `tryConsumeTableBlock` / `isTableLine` / `splitTableCells` / `parseTableSeparator` | 增量 GFM 表格行解析器 | 附默认正则 `DEFAULT_NUMERIC_CELL_PATTERN`、`DEFAULT_ID_HEADER_PATTERN` |
