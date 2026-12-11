import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_ANCHOR_MATCHERS,
  DEFAULT_AGENT_FENCE_CLASSIFIERS,
  defineCustomFence,
  parseRichStreamSegments,
  type RichStreamSegment,
} from "../src/index.js";

describe("parseRichStreamSegments 富流式分段解析", () => {
  it("应拆解普通文本、ECharts、Mermaid、GFM 表格以及 chart/artifact 锚点", () => {
    const markdown = [
      "## 诊断汇总",
      "",
      "| 区域 | 异常数 |",
      "| --- | --- |",
      "| 一采油厂 | 12 |",
      "",
      "[[chart:ch_bp_trend]]",
      "",
      "[[artifact:canvas:doc_1|title=血压专题报告||pinned|editable]]",
      "",
      "```echarts title=指标趋势",
      "series:",
      "  - type: bar",
      "```",
      "",
      "```mmd layout=elk",
      "flowchart LR",
      "  A --> B",
      "```",
      "",
      "```sql",
      "SELECT 1;",
      "```",
    ].join("\n");

    const segments = parseRichStreamSegments(markdown);
    expect(segments.map((s) => s.type)).toEqual([
      "markdown",
      "table",
      "anchor",
      "anchor",
      "echarts",
      "mermaid",
      "markdown",
    ]);

    const tableSeg = segments[1]!;
    expect(tableSeg.type).toBe("table");
    if (tableSeg.type === "table") {
      expect(tableSeg.headers).toEqual(["区域", "异常数"]);
      expect(tableSeg.alignments).toEqual(["left", "right"]);
      expect(tableSeg.rows).toEqual([["一采油厂", "12"]]);
    }

    const chartAnchor = segments[2]!;
    expect(chartAnchor.type).toBe("anchor");
    if (chartAnchor.type === "anchor") {
      expect(chartAnchor.anchorKind).toBe("chart");
      expect(chartAnchor.targetId).toBe("ch_bp_trend");
      expect(chartAnchor.artifactType).toBeUndefined();
    }

    const artAnchor = segments[3]!;
    expect(artAnchor.type).toBe("anchor");
    if (artAnchor.type === "anchor") {
      expect(artAnchor.anchorKind).toBe("artifact");
      expect(artAnchor.artifactType).toBe("canvas");
      expect(artAnchor.targetId).toBe("doc_1");
      expect(artAnchor.params).toEqual({
        title: "血压专题报告",
        pinned: "true",
        editable: "true",
      });
    }

    const echartsSeg = segments[4]!;
    expect(echartsSeg.type).toBe("echarts");
    if (echartsSeg.type === "echarts") {
      expect(echartsSeg.closed).toBe(true);
      expect(echartsSeg.code).toContain("type: bar");
      expect(echartsSeg.meta.flags["title"]).toBe("指标趋势");
    }

    const mermaidSeg = segments[5]!;
    expect(mermaidSeg.type).toBe("mermaid");
    if (mermaidSeg.type === "mermaid") {
      expect(mermaidSeg.closed).toBe(true);
      expect(mermaidSeg.meta.flags["layout"]).toBe("elk");
    }
  });

  it("支持自定义围栏、追加锚点、流式半截防闪烁与关闭表格抽取", () => {
    const segs = parseRichStreamSegments(
      [
        "前缀 [[cite:doc_42]] 见下文：",
        "",
        "[[cite:doc_42]]",
        "",
        "| A | B |",
        "| --- | --- |",
        "| 1 | 2 |",
        "",
        "```kpi-card",
        '{"value":99}',
        "```",
        "",
        "[[artifact:code_diff:patch_1",
      ].join("\n"),
      {
        isStreaming: true,
        extractTables: false,
        customFences: [
          defineCustomFence({
            kind: "kpi-card",
            match: "kpi-card",
            behavior: "extract",
            parse: (body) => JSON.parse(body),
          }),
        ],
        extraAnchorMatchers: [
          {
            anchorType: "cite",
            pattern: /^\[\[cite:([A-Za-z0-9_-]+)\]\]$/u,
          },
        ],
      },
    );

    expect(segs.some((s) => s.type === "table")).toBe(false);
    const citeSeg = segs.find(
      (s): s is Extract<RichStreamSegment, { type: "anchor" }> =>
        s.type === "anchor" && s.anchorKind === "cite",
    );
    expect(citeSeg?.targetId).toBe("doc_42");

    const customSeg = segs.find((s) => s.type === "custom_fence");
    expect(customSeg?.type).toBe("custom_fence");
    if (customSeg?.type === "custom_fence") {
      expect(customSeg.fenceKind).toBe("kpi-card");
      expect(customSeg.parsed).toEqual({ value: 99 });
    }

    const lastSeg = segs[segs.length - 1];
    expect(lastSeg?.type).toBe("anchor");
    if (lastSeg?.type === "anchor") {
      expect(lastSeg.status).toBe("streaming");
      expect(lastSeg.anchorKind).toBe("artifact");
      expect(lastSeg.artifactType).toBeUndefined();
    }

    // 验证不带参数的简单 artifact 锚点，以及 parseError 与 remend: false 分支
    const simpleArtifact = parseRichStreamSegments(
      "[[artifact:mindmap:m_01]]\n\n```kpi-card\n{bad json\n```",
      {
        remend: false,
        customFences: [
          defineCustomFence({
            kind: "kpi-card",
            match: "kpi-card",
            behavior: "extract",
            parse: (body) => JSON.parse(body),
          }),
        ],
      },
    );
    expect(simpleArtifact).toHaveLength(2);
    const first = simpleArtifact[0]!;
    if (first.type === "anchor") {
      expect(first.artifactType).toBe("mindmap");
      expect(first.targetId).toBe("m_01");
      expect(first.params).toEqual({});
    }
    const second = simpleArtifact[1]!;
    if (second.type === "custom_fence") {
      expect(second.parsed).toBeUndefined();
      expect(second.parseError).toBeTruthy();
    }

    expect(DEFAULT_AGENT_FENCE_CLASSIFIERS.length).toBe(2);
    expect(DEFAULT_AGENT_ANCHOR_MATCHERS.length).toBe(2);
  });
});
