# markdown-stream 使用指南

本指南介绍 `@tidaltolabs/markdown-stream`（`0.2.0`）的两种消费模式（无头 `parseRichStreamSegments` vs HTML 缓存 `createStreamingMarkdownPipeline`）与性能防闪烁调优建议。

---

## 1. 模式一：`parseRichStreamSegments`（多组件拆分渲染，零 HTML 拼接）

当使用 Vue / React 按块挂载独立组件（如交互式 ECharts、Mermaid SVG、带一键导出的表格、业务卡片锚点 `[[chart:...]]` / `[[artifact:...]]`）时，直接调用：

```ts
const segs = parseRichStreamSegments(content, {
  isStreaming,
  extractTables: true,
  fenceStrategy: "extract-matched-only", // 仅抽出 echarts/mermaid/custom，普通代码留在 markdown 段
});
```

- 每个段都带唯一确定性 `key` 与 `status: "settled" | "streaming"`；
- `markdown` 段已经过 `remendStreamingMarkdown` 修补，可以直接交给 `markdown-it` / `marked` / 安全渲染组件；
- `echarts` / `mermaid` 段自带 `closed: boolean`，**务必只在 `closed === true`（或整轮结束）时再调用重量级图表/SVG 渲染引擎**，流式打字过程中可先展示代码预览或骨架屏；
- `anchor` 段原生识别 ``[[chart:<id>]]`` 与 ``[[artifact:<type>:<id>]]``（支持 `|label` 后缀），直接映射 `targetId` 到图表或自定义交付物数据。

---

## 2. 模式二：`createStreamingMarkdownPipeline`（有界 LRU 增量 HTML）

适合直接需要输出 `RenderedMarkdownSegment`（含 `html` 字段）且文档超长（数百段落）的工作台或阅读器：

1. 使用 `fenceStrategy: "extract-matched-only"` + `fenceRegistry` 注册少量需要单独挂载组件的重量围栏，把 `sql` / `python` / `json` 代码块留在 Markdown 段交给 `@tidaltolabs/markdown-block-styler` 增强渲染。
2. 管线自动以段文本 FNV-1a 哈希做 key，仅对 `status === "settled"` 段落写入 LRU 缓存（默认上限 `maxCacheSize = 500`）。
3. 切换整体主题（或注册新的 `markdown-it` 插件）后，调用 `pipeline.clearCache()` 清除缓存并调用 `pipeline.getStats()` 监控命中率。

---

## 3. 表格数字对齐与锚点局部拦截注意事项

- 默认开启 `autoAlignNumericColumns: true`，但通过 `idHeaderPattern`（`DEFAULT_ID_HEADER_PATTERN`）自动把**ID / 工号 / 编码 / 年份**列排除在右对齐之外，防止工号变成数字对齐造成视觉误读。
- 在配置自定义 `anchorMatchers` 时，必须提供 `partialPattern`（用于匹配打字途中还没输出完 `]]` 的半截行，如 `/^\[\[chart:[a-zA-Z0-9_-]*\]?$/`），否则前端会短暂闪烁原始占位文本 `[[chart:rev` 后再突然消失变成图表卡片。
