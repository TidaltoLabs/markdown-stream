# markdown-stream 跨仓对接与集成契约

`@tidaltolabs/markdown-stream` 作为前端渲染流水线的最前端分词/分块引擎，承上衔接 `agent-protocol` 与 `agent-state`，启下向 `markdown-block-styler`、`markdown-echarts`、`markdown-mermaid` 与 `table-export` 分发标准化分段。

---

## 1. 上下游协作拓扑

```mermaid
flowchart LR
    SSE["@tidaltolabs/agent-state (TurnViewState.content)"] --> MS["@tidaltolabs/markdown-stream (parseRichStreamSegments)"]
    MS -- "RichMarkdownSegment" --> BS["markdown-it + @tidaltolabs/markdown-block-styler"]
    MS -- "RichEchartsSegment" --> EC["@tidaltolabs/markdown-echarts/browser"]
    MS -- "RichMermaidSegment" --> MM["@tidaltolabs/markdown-mermaid/loader-elk"]
    MS -- "RichTableSegment" --> TE["@tidaltolabs/table-export"]
    MS -- "RichAnchorSegment ([[chart:]] / [[artifact:]])" --> Host["宿主图表与 CustomArtifact 组件"]
```

---

## 2. 跨仓核心契约对齐

1. **与 `agent-protocol` 占位符格式同源**：
   - `DEFAULT_AGENT_ANCHOR_MATCHERS` 解析的正文锚点 `[[chart:<id>]]` 与 `[[artifact:<type>:<id>|label]]` 与 `agent-protocol` 的 `placeholders.py` / `placeholders.ts` 正则边界完全对齐。
2. **与 `markdown-block-styler` 分工协作**：
   - 组合使用时建议在 `markdown-stream` 设置 `fenceStrategy: "extract-matched-only"`（仅抽 `echarts` 与 `mermaid`），让常规代码块（`python`/`sql`/`bash`）、Callout（`[!NOTE]`）与装饰表格交由 `markdown-block-styler` 统一包装样式。
3. **与 `markdown-mermaid` / `table-export` 联动**：
   - `agent-web-demo` 的 `StreamingMarkdownView.vue` 即为标准参考实现：按 `seg.type` 直接分发给对应渲染组件或表格导出按钮。
