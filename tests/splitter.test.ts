import { describe, expect, it } from "vitest";

import {
  createFenceRegistry,
  defineCustomFence,
  splitStreamingMarkdown,
} from "../src/index.js";

describe("splitStreamingMarkdown", () => {
  it("空输入返回空数组，流式状态正确识别未闭合与嵌套围栏", () => {
    expect(splitStreamingMarkdown("", { isStreaming: true })).toEqual([]);

    const nestedDoc = [
      "说明文档",
      "",
      "````markdown",
      "内嵌示例：",
      "```sql",
      "SELECT 1;",
      "```",
      "````",
      "",
      "```mermaid layout=elk",
      "flowchart LR",
      "  A --> B",
    ].join("\n");

    const streamingSegs = splitStreamingMarkdown(nestedDoc, {
      isStreaming: true,
      fenceClassifiers: [{ kind: "mermaid", match: "mermaid", behavior: "extract" }],
    });

    expect(streamingSegs.map((s) => `${s.type}:${s.status}`)).toEqual([
      "markdown:settled",
      "fence:settled",
      "fence:streaming",
    ]);
    const mermaidSeg = streamingSegs[2];
    expect(mermaidSeg?.type === "fence" && mermaidSeg.kind).toBe("mermaid");
    expect(mermaidSeg?.type === "fence" && mermaidSeg.meta.flags["layout"]).toBe("elk");
    expect(mermaidSeg?.type === "fence" && mermaidSeg.closed).toBe(false);

    // 同一文本在 isStreaming=false 时，所有段均干净收口为 settled
    const finalSegs = splitStreamingMarkdown(nestedDoc, { isStreaming: false });
    expect(finalSegs.every((s) => s.status === "settled")).toBe(true);
  });

  it("支持 extract-matched-only 策略：自定义围栏拆出，普通代码留在 markdown 段；反引号信息行含反引号不误判为围栏", () => {
    const registry = createFenceRegistry([
      defineCustomFence<{ items: number[] }>({
        kind: "kpi-card",
        match: "kpi-card",
        behavior: "extract",
        parse: (body) => JSON.parse(body) as { items: number[] },
      }),
      defineCustomFence({
        kind: "sql",
        match: "sql",
        behavior: "inline",
      }),
    ]);

    const doc = [
      "```bad`info",
      "前缀段落",
      "",
      "```sql",
      "SELECT count(*) FROM t;",
      "```",
      "",
      "```kpi-card title=\"核心指标\"",
      '{"items":[10,20]}',
      "```",
      "",
      "末尾 **进行中",
    ].join("\r\n");

    const segs = splitStreamingMarkdown(doc, {
      isStreaming: true,
      fenceStrategy: "extract-matched-only",
      fenceRegistry: registry,
    });

    expect(segs.map((s) => `${s.type}:${s.status}`)).toEqual([
      "markdown:settled",
      "fence:settled",
      "markdown:streaming",
    ]);
    expect(segs[0]?.type === "markdown" && segs[0].raw).toContain("SELECT count(*) FROM t;");
    expect(segs[1]?.type === "fence" && segs[1].parsed).toEqual({ items: [10, 20] });
    expect(segs[2]?.type === "markdown" && segs[2].renderSource).toBe("\n末尾 **进行中**");
  });

  it("支持自定义围栏 parse 错误记录、throw 透传与 parseWhileStreaming", () => {
    const badSrc = "```broken\n{invalid json";

    const recorded = splitStreamingMarkdown(badSrc, {
      isStreaming: true,
      fenceClassifiers: [
        {
          kind: "broken",
          match: "broken",
          parseWhileStreaming: true,
          onParseError: "record",
          parse: (body) => JSON.parse(body),
        },
      ],
    });
    expect(recorded[0]?.type === "fence" && recorded[0].parseError).toBeTruthy();

    const nonErrorVal = splitStreamingMarkdown(badSrc, {
      isStreaming: false,
      fenceClassifiers: [
        {
          kind: "broken",
          match: "broken",
          parse: () => {
            throw "文本异常";
          },
        },
      ],
    });
    expect(nonErrorVal[0]?.type === "fence" && nonErrorVal[0].parseError).toBe("文本异常");

    expect(() =>
      splitStreamingMarkdown(badSrc, {
        isStreaming: false,
        fenceClassifiers: [
          {
            kind: "broken",
            match: "broken",
            onParseError: "throw",
            parse: (body) => JSON.parse(body),
          },
        ],
      }),
    ).toThrow();
  });

  it("支持 AnchorMatcher（完整匹配、extract 分组与末行半截前缀暂隐）与 extractTables", () => {
    const anchorMatchers = [
      {
        anchorType: "chart-ref",
        pattern: /^\[\[chart:([a-zA-Z0-9_-]+)\]\]$/u,
        partialPattern: /^\[\[chart:[a-zA-Z0-9_-]*\]?$/u,
      },
      {
        anchorType: "artifact",
        pattern: /^\[\[artifact:([a-z0-9_-]+)\s+mode=([a-z]+)\]\]$/u,
        extract: (m: RegExpMatchArray) => ({
          targetId: m[1]!,
          params: { mode: m[2]! },
        }),
      },
      {
        anchorType: "fallback-anchor",
        pattern: /^\[\[raw\]\]$/u,
      },
    ];

    const half = splitStreamingMarkdown("分析结果如下：\n[[chart:ch_1", {
      isStreaming: true,
      anchorMatchers,
    });
    expect(half.map((s) => `${s.type}:${s.status}`)).toEqual([
      "markdown:settled",
      "anchor:streaming",
    ]);

    const full = splitStreamingMarkdown(
      "[[chart:ch_1]]\n[[artifact:doc_2 mode=pdf]]\n[[raw]]\n\n| 指标 | 值 |\n| --- | --- |\n| 活跃率 | 92% |",
      {
        isStreaming: true,
        anchorMatchers,
        extractTables: true,
      },
    );
    expect(full.map((s) => s.type)).toEqual(["anchor", "anchor", "anchor", "table"]);
    expect(full[0]?.type === "anchor" && full[0].targetId).toBe("ch_1");
    expect(full[1]?.type === "anchor" && full[1].params).toEqual({ mode: "pdf" });
    expect(full[2]?.type === "anchor" && full[2].targetId).toBe("[[raw]]");
    expect(full[3]?.type === "table" && full[3].status).toBe("streaming");
    expect(full[3]?.type === "table" && full[3].alignments).toEqual(["left", "right"]);

    // 未闭合围栏默认不触发 parseWhileStreaming，以及文档开头即命中 inline 围栏的场景
    const deferredSegs = splitStreamingMarkdown("```sql\nSELECT 1;\n```\n\n```kpi\n{\"a\":1}", {
      isStreaming: true,
      fenceStrategy: "extract-matched-only",
      fenceClassifiers: [
        { kind: "sql", match: "sql", behavior: "inline" },
        { kind: "kpi", match: "kpi", parse: (body) => JSON.parse(body) },
      ],
    });
    expect(deferredSegs[0]?.type).toBe("markdown");
    expect(deferredSegs[1]?.type === "fence" && deferredSegs[1].parsed).toBeUndefined();

    // 校验 custom extract 未传 params、无 partialPattern 锚点跳过及无匹配半截行
    const customNoParams = splitStreamingMarkdown("[[artifact:doc_3 mode=web]]\n\n[[wait_for_it\n", {
      isStreaming: true,
      anchorMatchers: [
        {
          anchorType: "no-partial",
          pattern: /^NEVER$/u,
        },
        {
          anchorType: "artifact",
          pattern: /^\[\[artifact:([a-z0-9_-]+)\s+mode=([a-z]+)\]\]$/u,
          extract: (m: RegExpMatchArray) => ({ targetId: m[1]! }),
        },
        {
          anchorType: "partial-only",
          pattern: /^NEVER_TOO$/u,
          partialPattern: /^\[\[wait/u,
        },
      ],
    });
    expect(customNoParams[0]?.type === "anchor" && customNoParams[0].params).toEqual({});
    expect(customNoParams[1]?.type === "anchor" && customNoParams[1].status).toBe("streaming");
  });
});
