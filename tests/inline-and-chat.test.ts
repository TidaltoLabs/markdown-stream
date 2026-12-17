import { describe, expect, it, vi } from "vitest";
import {
  computeCompactColumns,
  createStreamingMarkdownPipeline,
  parseInlineTokens,
  remendStreamingMarkdown,
  stripInlineMarkdown,
} from "../src/index.js";
import { createChatStreamParser } from "../src/chat.js";

describe("inline.ts 行内解析、剥离与紧凑列筛选", () => {
  it("支持解析各种行内 Token 并安全回退未闭合与反斜杠转义", () => {
    expect(parseInlineTokens("")).toEqual([]);
    const tokens = parseInlineTokens(
      String.raw`普通 **加粗** *斜体* ` + "`code` ~~删除~~ [文档](https://a.cn) \\*转义\\",
    );
    expect(tokens.map((t) => `${t.type}:${t.text}`)).toEqual([
      "text:普通 ",
      "bold:加粗",
      "text: ",
      "italic:斜体",
      "text: ",
      "code:code",
      "text: ",
      "strike:删除",
      "text: ",
      "link:文档",
      "text: *转义\\",
    ]);
    expect(tokens.find((t) => t.type === "link")?.href).toBe("https://a.cn");

    // 未闭合定界符应安全退回普通文本（含缺 ')' 的半截链接）
    expect(stripInlineMarkdown("**未闭合 `code [a](b ~~del *it")).toBe(
      "**未闭合 `code [a](b ~~del *it",
    );
    expect(stripInlineMarkdown("关键 **结论** 与 [详情](https://x) 及 [残缺](url [方括号]")).toBe(
      "关键 结论 与 详情 及 [残缺](url [方括号]",
    );
  });

  it("computeCompactColumns 正确剔除全空列、限列截断并兜底全空表", () => {
    expect(computeCompactColumns([], [[], ["x"]])).toEqual({
      headers: [],
      rows: [[], []],
      keptIndices: [],
    });

    const compact = computeCompactColumns(
      ["稀疏列", "空列", "B", "A"],
      [
        ["", "", "10", "1"],
        ["", "—", "20"],
        ["v", "", "30", "3"],
      ],
      { maxColumns: 2 },
    );
    expect(compact.headers).toEqual(["B", "A"]);
    expect(compact.keptIndices).toEqual([2, 3]);
    expect(compact.rows[1]).toEqual(["20", ""]);

    // 同非空率按原始列序号升序打破平局
    const tied = computeCompactColumns(
      ["C1", "C2", "C3"],
      [
        ["a", "b", ""],
        ["c", "d", "1"],
      ],
      { maxColumns: 2 },
    );
    expect(tied.keptIndices).toEqual([0, 1]);

    // 全空时保底保留首列
    const allEmpty = computeCompactColumns(["Col1", "Col2"], [["", ""], ["-", ""]]);
    expect(allEmpty.keptIndices).toEqual([0]);

    // dropEmptyColumns=false 且无行时保留全部列
    const keepAll = computeCompactColumns(["Col1", "Col2"], [], { dropEmptyColumns: false });
    expect(keepAll.keptIndices).toEqual([0, 1]);

    // rowCount=0 且 dropEmptyColumns=true 也保留全列
    expect(computeCompactColumns(["C1", "C2"], []).keptIndices).toEqual([0, 1]);
  });
});

describe("remend 边界修复与自然段 LRU", () => {
  it("忽略未闭合或已闭合行内代码内部的 ** / ~~ / $，支持安全单 * 斜体与嵌套半截链接", () => {
    // 内部含 ** 不误补 **
    expect(remendStreamingMarkdown("示例 `foo **bar")).toBe("示例 `foo **bar`");
    expect(remendStreamingMarkdown("完成 `a **b` 外部 **加粗")).toBe(
      "完成 `a **b` 外部 **加粗**",
    );
    // 安全斜体
    expect(remendStreamingMarkdown("重要 *指标")).toBe("重要 *指标*");
    // 列表标记 * 不误补斜体
    expect(remendStreamingMarkdown("* 列表项")).toBe("* 列表项");
    // 乘号 * 不误补（开标后空格或制表符 * 不误作闭合）
    expect(remendStreamingMarkdown("公式 *x 与 y * z")).toBe("公式 *x 与 y * z*");
    expect(remendStreamingMarkdown("半截 *x * ")).toBe("半截 *x * *");
    expect(remendStreamingMarkdown("半截 *x\t*")).toBe("半截 *x\t**");
    expect(remendStreamingMarkdown("***重要提示***")).toBe("***重要提示***");
    // 嵌套方括号半截链接
    expect(remendStreamingMarkdown("参考 [章节 [v1]](https://ex")).toBe("参考 章节 [v1]");
    // 有未闭合孤立 '[' 无 '](' 或跨行时不变
    expect(remendStreamingMarkdown("普通 a[0](b) 文本")).toBe("普通 a[0](b) 文本");
    expect(remendStreamingMarkdown("断开\n行](")).toBe("断开\n行](");
    expect(remendStreamingMarkdown("孤立 ](")).toBe("孤立 ](");
    // 禁用 italic
    expect(remendStreamingMarkdown("重要 *指标", { unclosedItalic: false })).toBe("重要 *指标");
  });

  it("splitParagraphs=true 时将纯文本长文按空行拆段并命中段落级 LRU 缓存", () => {
    const renderMarkdown = vi.fn((s: string) => `<p>${s}</p>`);
    const pipe = createStreamingMarkdownPipeline({
      renderMarkdown,
      splitParagraphs: true,
      maxCacheSize: 8,
    });
    const s1 = pipe.process("第一段正文\n\n第二段流式 **生成", true);
    expect(s1).toHaveLength(2);
    expect(s1[0]?.status).toBe("settled");
    expect(s1[1]?.status).toBe("streaming");

    const s2 = pipe.process("第一段正文\n\n第二段流式 **生成** 完成", true);
    expect(s2[0]?.hash).toBe(s1[0]?.hash);
    expect(pipe.getStats().cacheHits).toBe(1);
  });
});

describe("@tidaltolabs/markdown-stream/chat 聊天流式门面", () => {
  it("支持 append / update / finish / reset / getStats 全生命周期", () => {
    const renderMarkdown = vi.fn((src: string) => `<div>${src}</div>`);
    const parser = createChatStreamParser({
      renderMarkdown,
      maxCacheSize: 10,
      customFences: [{ kind: "sql", match: "sql", behavior: "extract" }],
    });

    const snap1 = parser.append("第一段\n\n");
    expect(snap1.isStreaming).toBe(true);
    expect(snap1.renderedSegments).toHaveLength(1);

    const snap2 = parser.append("第二段\n\n```echarts\nversion: 1\n```\n");
    expect(snap2.stats.cacheHits).toBeGreaterThanOrEqual(1);
    expect(snap2.segments.some((s) => s.type === "echarts")).toBe(true);

    const doneSnap = parser.finish();
    expect(doneSnap.isStreaming).toBe(false);

    const replaced = parser.update("完整替换段落", false);
    expect(replaced.source).toBe("完整替换段落");

    parser.reset();
    expect(parser.getStats().cacheSize).toBe(0);

    // 默认无参构造
    const simpleParser = createChatStreamParser();
    expect(simpleParser.update("hello").renderedSegments[0]?.type).toBe("markdown");
  });
});
