import { describe, expect, it } from "vitest";

import { remendStreamingMarkdown } from "../src/index.js";

describe("remendStreamingMarkdown", () => {
  it("为空文本或完整语法保持原样不变", () => {
    expect(remendStreamingMarkdown("")).toBe("");
    const clean = "完整 **加粗** 与 ~~删除线~~ 和 `代码` 与 [链接](https://example.com)";
    expect(remendStreamingMarkdown(clean)).toBe(clean);
  });

  it("自动补全末行未闭合粗体、删除线、单反引号及暂隐半截链接与图片", () => {
    expect(remendStreamingMarkdown("核心结论：**增长明显")).toBe("核心结论：**增长明显**");
    expect(remendStreamingMarkdown("**建议关注：")).toBe("**建议关注：**");
    expect(remendStreamingMarkdown("**建议关注：*")).toBe("**建议关注：**");
    expect(remendStreamingMarkdown(String.raw`**建议关注：\*`)).toBe(String.raw`**建议关注：\***`);
    expect(remendStreamingMarkdown(String.raw`**建议关注：\\*`)).toBe(String.raw`**建议关注：\\**`);
    expect(remendStreamingMarkdown("**建议关注：")).not.toBe("**建议关注：***");
    expect(remendStreamingMarkdown("对比 ~~旧口径")).toBe("对比 ~~旧口径~~");
    expect(remendStreamingMarkdown("字段名 `org_code")).toBe("字段名 `org_code`");
    expect(remendStreamingMarkdown("第一行已完\n详情见 [报表文档](https://example.com/a")).toBe(
      "第一行已完\n详情见 报表文档",
    );
    expect(remendStreamingMarkdown("附图 ![趋势](https://example.com/img")).toBe("附图 ");
  });

  it("正确跳过转义反斜杠与成对多反引号，并支持行内数学公式及 customRules", () => {
    expect(remendStreamingMarkdown(String.raw`转义 \** 不触发`)).toBe(String.raw`转义 \** 不触发`);
    expect(remendStreamingMarkdown(String.raw`转义 \` 不触发`)).toBe(String.raw`转义 \` 不触发`);
    expect(remendStreamingMarkdown("双反引号 ``code`` 正常")).toBe("双反引号 ``code`` 正常");
    expect(remendStreamingMarkdown("双反引号包裹 ``a ` b`` 正常")).toBe("双反引号包裹 ``a ` b`` 正常");
    expect(remendStreamingMarkdown("未闭合行内公式 $E=mc^2", { unclosedInlineMath: true })).toBe(
      "未闭合行内公式 $E=mc^2$",
    );
    expect(remendStreamingMarkdown(String.raw`块 $$a+b$$ 与 \$100`, { unclosedInlineMath: true })).toBe(
      String.raw`块 $$a+b$$ 与 \$100`,
    );

    expect(
      remendStreamingMarkdown("**半截", {
        trailingHalfLink: false,
        unclosedBold: false,
        unclosedStrikethrough: false,
        unclosedInlineCode: false,
        customRules: [{ name: "trim-end", apply: (s) => `${s}!` }],
      }),
    ).toBe("**半截!");
  });
});
