import { describe, expect, it, vi } from "vitest";
import {
  computeCompactColumns,
  computeNoWrapColumns,
  createFenceRegistry,
  createStreamingMarkdownPipeline,
  isSafeInlineHref,
  parseInlineTokens,
  pruneTableColumns,
  remendStreamingMarkdown,
  stripInlineMarkdown,
} from "../src/index.js";
import { createChatStreamParser } from "../src/chat.js";

describe("inline.ts 行内解析、安全链接校验、剥离与表格列分析", () => {
  it("支持解析各种行内 Token、括号平衡 URL 并拦截高危 XSS 协议", () => {
    expect(parseInlineTokens("")).toEqual([]);
    const tokens = parseInlineTokens(
      "普通 **加粗** *斜体* `code` ~~删除~~ [维基](https://en.wikipedia.org/wiki/Foo_(bar)) [转义括号](https://a.cn/x\\)y) \\*转义\\",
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
      "link:维基",
      "text: ",
      "link:转义括号",
      "text: *转义\\",
    ]);
    expect(tokens.find((t) => t.text === "维基")?.href).toBe(
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    );

    // 支持 unsafeLinkFallback='raw' 保留高危链接原始文本
    const rawUnsafe = parseInlineTokens("前后 [点击](javascript:alert(1)) 结尾", {
      unsafeLinkFallback: "raw",
    });
    expect(rawUnsafe).toEqual([{ type: "text", text: "前后 [点击](javascript:alert(1)) 结尾" }]);

    // 高危协议与混淆绕过应降级为纯文本，不产出 link token
    const xss = parseInlineTokens(
      "[js](javascript:alert(1)) [data](DATA:text/html,x) [ctrl](java\tscript:1) [rel](//evil.com) [bs](/\\evil) [empty]()",
    );
    expect(xss.some((t) => t.type === "link")).toBe(false);
    expect(xss.map((t) => t.text).join("")).toBe("js data ctrl rel bs empty");

    // 合法协议与相对路径/锚点放行，拦截尖括号包裹协议及引号破坏字符
    expect(isSafeInlineHref("https://example.com")).toBe(true);
    expect(isSafeInlineHref("http://example.com")).toBe(true);
    expect(isSafeInlineHref("mailto:hi@example.com")).toBe(true);
    expect(isSafeInlineHref("#section-1")).toBe(true);
    expect(isSafeInlineHref("/reports/1")).toBe(true);
    expect(isSafeInlineHref("\\\\unc\\share")).toBe(false);
    expect(isSafeInlineHref("/%5cevil.com")).toBe(false);
    expect(isSafeInlineHref("/%5Cevil.com")).toBe(false);
    expect(isSafeInlineHref("%5cevil.com")).toBe(false);
    expect(isSafeInlineHref("%5Cevil.com")).toBe(false);
    expect(isSafeInlineHref("/search?q=%5C")).toBe(true);
    expect(isSafeInlineHref("<javascript:alert(1)>")).toBe(false);
    expect(isSafeInlineHref('https://example.com"onclick=alert(1)')).toBe(false);

    // 支持自定义 validateHref 覆写
    const customOnly = parseInlineTokens("[ok](custom://app) [bad](https://b.cn)", {
      validateHref: (href) => href.startsWith("custom://"),
    });
    expect(customOnly.filter((t) => t.type === "link").map((t) => t.href)).toEqual(["custom://app"]);

    // 跨行未闭合链接及未闭合定界符回退普通文本
    expect(stripInlineMarkdown("**未闭合 `code [a](b ~~del *it")).toBe(
      "**未闭合 `code [a](b ~~del *it",
    );
    expect(stripInlineMarkdown("关键 **结论** 与 [详情](https://x) 及 [跨行](https://a\nb) [残缺](url [方括号]")).toBe(
      "关键 结论 与 详情 及 [跨行](https://a\nb) [残缺](url [方括号]",
    );
  });

  it("computeCompactColumns / pruneTableColumns 与 computeNoWrapColumns 协同工作", () => {
    expect(pruneTableColumns).toBe(computeCompactColumns);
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

    // rowCount=0 且 dropEmptyColumns=true 也保留全列；测试 minNonEmptyRatio > 0
    expect(computeCompactColumns(["C1", "C2"], []).keptIndices).toEqual([0, 1]);
    expect(
      computeCompactColumns(["C1", "C2"], [["a", ""], ["", "1"], ["", "2"]], {
        minNonEmptyRatio: 0.6,
      }).keptIndices,
    ).toEqual([1]);

    // computeNoWrapColumns 视觉宽度判定（含默认参数与缺失列兼容）
    expect(computeNoWrapColumns(["状态", "代码"], [["正常"]])).toEqual([true, true]);
    const nowrap = computeNoWrapColumns(
      ["状态", "金额", "说明描述很长的列头", "详情", ""],
      [
        ["**正常**", "12,345", "a", "这是一段较长的说明文字需要允许折行", ""],
        ["异常", "99", "b", "短", ""],
      ],
      { maxVisualWidth: 10, maxSampleRows: 2 },
    );
    expect(nowrap).toEqual([true, true, false, false, false]);

    // 测试 alignments（右对齐数值列强制 nowrap）与 onlyWhenWideColumnExists（无超宽列时不锁定窄表）
    expect(
      computeNoWrapColumns(
        ["日期", "状态", "金额（即便标题比较长）"],
        [["2026-01", "正常", "100"]],
        { maxVisualWidth: 10, alignments: ["left", "left", "right"] },
      ),
    ).toEqual([true, true, true]);

    expect(
      computeNoWrapColumns(
        ["A", "B", "金额"],
        [["1", "2", "3"]],
        { maxVisualWidth: 14, alignments: ["left", "left", "right"], onlyWhenWideColumnExists: true },
      ),
    ).toEqual([false, false, false]);

    // 窄表无超宽列但开启 alwaysNoWrapRightAligned 时，右对齐数值列仍锁定不折行
    expect(
      computeNoWrapColumns(
        ["A", "B", "金额"],
        [["1", "2", "3"]],
        {
          maxVisualWidth: 14,
          alignments: ["left", "left", "right"],
          onlyWhenWideColumnExists: true,
          alwaysNoWrapRightAligned: true,
        },
      ),
    ).toEqual([false, false, true]);

    expect(
      computeNoWrapColumns(
        ["状态", "说明", "金额"],
        [["正常", "这是一段明显超过十四视觉宽度限制的长文本说明", "100"]],
        { maxVisualWidth: 14, alignments: ["left", "left", "right"], onlyWhenWideColumnExists: true },
      ),
    ).toEqual([true, false, true]);

    // 测试 alignments 长度不足及含 null / undefined 边界
    expect(
      computeNoWrapColumns(
        ["短列", "宽列头超过十个字需要折行", "金额"],
        [["正常", "很长的文本很长的文本", "100"]],
        { maxVisualWidth: 10, alignments: ["right"] },
      ),
    ).toEqual([true, false, true]);

    expect(
      computeNoWrapColumns(
        ["状态", "长标题超过了最大宽度限制", "金额（即便很长也强制不折行）"],
        [["正常", "正文", "100"]],
        { maxVisualWidth: 10, alignments: [null, undefined, "right"] },
      ),
    ).toEqual([true, false, true]);
  });
});

describe("remend 边界修复与自然段 LRU", () => {
  it("忽略未闭合或已闭合行内代码内部的 ** / ~~ / $，支持安全单 * 斜体与嵌套半截链接", () => {
    expect(remendStreamingMarkdown("示例 `foo **bar")).toBe("示例 `foo **bar`");
    expect(remendStreamingMarkdown("完成 `a **b` 外部 **加粗")).toBe(
      "完成 `a **b` 外部 **加粗**",
    );
    expect(remendStreamingMarkdown("重要 *指标")).toBe("重要 *指标*");
    expect(remendStreamingMarkdown("* 列表项")).toBe("* 列表项");
    expect(remendStreamingMarkdown("公式 *x 与 y * z")).toBe("公式 *x 与 y * z*");
    expect(remendStreamingMarkdown("半截 *x * ")).toBe("半截 *x * *");
    expect(remendStreamingMarkdown("半截 *x\t*")).toBe("半截 *x\t**");
    expect(remendStreamingMarkdown("***重要提示***")).toBe("***重要提示***");
    expect(remendStreamingMarkdown("参考 [章节 [v1]](https://ex")).toBe("参考 章节 [v1]");
    expect(remendStreamingMarkdown("普通 a[0](b) 文本")).toBe("普通 a[0](b) 文本");
    expect(remendStreamingMarkdown("断开\n行](")).toBe("断开\n行](");
    expect(remendStreamingMarkdown("孤立 ](")).toBe("孤立 ](");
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

describe("@tidaltolabs/markdown-stream/chat 单趟聊天流式门面", () => {
  it("支持 append / update / finish / reset / getStats 全生命周期，且 segments 与 renderedSegments 单趟同源", () => {
    const renderMarkdown = vi.fn((src: string) => `<div>${src}</div>`);
    const parser = createChatStreamParser({
      renderMarkdown,
      maxCacheSize: 10,
      customFences: [{ kind: "sql", match: "sql", behavior: "extract" }],
    });

    const snap1 = parser.append("第一段\n\n");
    expect(snap1.isStreaming).toBe(true);
    expect(snap1.renderedSegments).toHaveLength(1);
    expect(renderMarkdown).toHaveBeenCalledTimes(1);

    const snap2 = parser.append("第二段\n\n```echarts\nversion: 1\n```\n");
    expect(snap2.stats.cacheHits).toBeGreaterThanOrEqual(1);
    // 单趟保证：segments 与 renderedSegments 均识别到 echarts 围栏
    expect(snap2.segments.some((s) => s.type === "echarts")).toBe(true);
    expect(snap2.renderedSegments.some((s) => s.type === "fence" && s.kind === "echarts")).toBe(true);

    const doneSnap = parser.finish();
    expect(doneSnap.isStreaming).toBe(false);

    const replaced = parser.update("完整替换段落", false);
    expect(replaced.source).toBe("完整替换段落");

    // CJK 标点紧接圈码/数字/汉字的流式半闭合与闭合解析
    const cjkStream = parser.update("**建议关注：", true);
    expect(cjkStream.segments[0]?.type).toBe("markdown");
    if (cjkStream.segments[0]?.type === "markdown") {
      expect(cjkStream.segments[0].renderSource).toBe("**建议关注：**");
    }
    expect(parseInlineTokens("**建议关注优先级：**① 重点人群").map((t) => `${t.type}:${t.text}`)).toEqual([
      "bold:建议关注优先级：",
      "text:① 重点人群",
    ]);
    expect(parseInlineTokens("*备注：*①").map((t) => `${t.type}:${t.text}`)).toEqual([
      "italic:备注：",
      "text:①",
    ]);

    parser.reset();
    expect(parser.getStats().cacheSize).toBe(0);

    // 默认无参构造 + 全可选透传配置
    const simpleParser = createChatStreamParser();
    expect(simpleParser.update("hello").renderedSegments[0]?.type).toBe("markdown");

    const customReg = createFenceRegistry([{ kind: "vega", match: "vega", behavior: "extract" }]);
    const fullParser = createChatStreamParser({
      fenceRegistry: customReg,
      includeDefaultFences: false,
      splitParagraphs: false,
      extractTables: true,
      fenceStrategy: "extract-all",
      anchorMatchers: [{ anchorType: "mention", pattern: /^@([a-z]+)$/u }],
      autoAlignNumericColumns: true,
      numericCellPattern: /^\d+人次$/u,
      idHeaderPattern: /^编号$/u,
      remend: false,
    });
    const customSnap = fullParser.update("```vega\n{}\n```\n\n| 编号 | 人数 |\n| --- | --- |\n| 100 | 12人次 |\n\n@alice\n", false);
    expect(customSnap.segments.some((s) => s.type === "custom_fence" && s.fenceKind === "vega")).toBe(true);
    expect(customSnap.segments.some((s) => s.type === "table" && s.alignments[1] === "right")).toBe(true);
    expect(customSnap.segments.some((s) => s.type === "anchor" && s.anchorKind === "mention")).toBe(true);

    // 验证即使 includeDefaultFences=true，fenceRegistry 仍可覆写默认 echarts 分类器
    const overrideReg = createFenceRegistry([{ kind: "echarts", match: "echarts", behavior: "inline" }]);
    const overrideParser = createChatStreamParser({ fenceRegistry: overrideReg });
    const overrideSnap = overrideParser.update("```echarts\noption: {}\n```\n", false);
    expect(overrideSnap.segments.map((s) => s.type)).toEqual(["markdown"]);
  });
});
