import { describe, expect, it } from "vitest";
import {
  cjkEmphasisPlugin,
  isCjkEmphasisPunctuation,
  type MarkdownItInlineStateLike,
  type MarkdownItLike,
} from "../src/index.js";

type InlineRuleFn = (state: MarkdownItInlineStateLike, silent: boolean) => boolean;

function createMockMd() {
  const calls: Array<{ beforeName: string; ruleName: string; fn: InlineRuleFn }> = [];
  const md: MarkdownItLike = {
    inline: {
      ruler: {
        before(beforeName, ruleName, fn) {
          calls.push({ beforeName, ruleName, fn });
        },
      },
    },
  };
  return { md, calls };
}

function createState(
  src: string,
  pos: number,
  scanResult: { can_open: boolean; can_close: boolean; length: number },
  env?: unknown,
): MarkdownItInlineStateLike {
  const state: MarkdownItInlineStateLike = {
    src,
    env,
    pos,
    posMax: src.length,
    tokens: [],
    delimiters: [],
    scanDelims: () => scanResult,
    push: (_type, _tag, _nesting) => {
      const tok = { content: "" };
      state.tokens.push(tok);
      return tok;
    },
  };
  return state;
}

describe("cjkEmphasisPlugin (markdown-stream 零依赖同源版)", () => {
  it("标点集合识别准确并排除全角空格与 ASCII 标点", () => {
    expect(isCjkEmphasisPunctuation("：".codePointAt(0)!)).toBe(true);
    expect(isCjkEmphasisPunctuation("。".codePointAt(0)!)).toBe(true);
    expect(isCjkEmphasisPunctuation("）".codePointAt(0)!)).toBe(true);
    expect(isCjkEmphasisPunctuation("℃".codePointAt(0)!)).toBe(true);
    expect(isCjkEmphasisPunctuation(0x3000)).toBe(false);
    expect(isCjkEmphasisPunctuation(0x20)).toBe(false);
    expect(isCjkEmphasisPunctuation(":".codePointAt(0)!)).toBe(false);
  });

  it("覆盖正例、开闭放宽、幂等注册与三级开关优先级", () => {
    const { md, calls } = createMockMd();
    cjkEmphasisPlugin(md);
    // 重复调用仅更新默认开关，不重复注册
    cjkEmphasisPlugin(md, { enabled: false });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.beforeName).toBe("emphasis");
    expect(calls[0]!.ruleName).toBe("cjk_emphasis");
    const rule = calls[0]!.fn;

    // 1. silent / 非 * 字符直接放行
    expect(rule(createState("**提示：**①", 0, { can_open: true, can_close: false, length: 2 }), true)).toBe(false);
    expect(rule(createState("_x_", 0, { can_open: true, can_close: false, length: 1 }), false)).toBe(false);

    // 2. 默认关闭时不生效；htmlPolicy.fixCjkEmphasis=true 与 env.cjkEmphasis=true 可覆写
    expect(rule(createState("**提示：**①", 5, { can_open: false, can_close: false, length: 2 }), false)).toBe(false);

    const policyOnState = createState(
      "**提示：**①",
      5,
      { can_open: false, can_close: false, length: 2 },
      { htmlPolicy: { fixCjkEmphasis: true } },
    );
    expect(rule(policyOnState, false)).toBe(true);
    expect(policyOnState.pos).toBe(7);
    expect(policyOnState.delimiters).toHaveLength(2);
    expect(policyOnState.delimiters[0]).toMatchObject({ open: false, close: true, length: 2 });

    // env.cjkEmphasis 优先级最高
    const envOffState = createState(
      "**提示：**①",
      5,
      { can_open: false, can_close: false, length: 2 },
      { cjkEmphasis: false, htmlPolicy: { fixCjkEmphasis: true } },
    );
    expect(rule(envOffState, false)).toBe(false);

    const envOnState = createState(
      "结论**（测试）**①",
      2,
      { can_open: false, can_close: true, length: 2 },
      { cjkEmphasis: true },
    );
    expect(rule(envOnState, false)).toBe(true);
    expect(envOnState.delimiters[0]).toMatchObject({ open: true, close: true });

    // 已同时可开可闭直接跳过；覆盖 (true, false) 短路分支
    expect(
      rule(createState("a**b**c", 1, { can_open: true, can_close: true, length: 2 }, { cjkEmphasis: true }), false),
    ).toBe(false);
    expect(
      rule(createState("**提示：**①", 5, { can_open: true, can_close: false, length: 2 }, { cjkEmphasis: true }), false),
    ).toBe(true);

    // 无需放宽场景（左右非标点/为空白）
    expect(
      rule(createState("a**b**c", 1, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(false);

    // 再次切换默认开启，验证行首/行尾/ASCII 标点紧接 CJK 与 UTF-16 代理对边界
    cjkEmphasisPlugin(md, { enabled: true });
    expect(
      rule(createState("**提示：**", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(false);
    expect(
      rule(createState("**Note:**①", 7, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("①**:**", 1, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("**提示：**😀", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    // 合法前导代理对与孤立代理码元
    expect(
      rule(createState("😀**（测）**①", 2, { can_open: false, can_close: true, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("\udc00**（测）**①", 1, { can_open: false, can_close: true, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("a\udc00**（测）**①", 2, { can_open: false, can_close: true, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("\ud800**（测）**①", 1, { can_open: false, can_close: true, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("**提示：**\ud800", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("**提示：**\ud800a", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    expect(
      rule(createState("**提示：**\udc00", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
    // 行首 start===0、非 ASCII 空白（U+2003 em space）、ASCII 标点接普通英文不放宽
    expect(
      rule(createState("**（注）**①", 0, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(false);
    expect(
      rule(createState("**提示：**\u2003①", 5, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(false);
    expect(
      rule(createState("**a:**b", 4, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(false);
  });

  it("完整覆盖数学公式、HTML 标签属性与裸 URL 三道防误改护栏及缓存命中", () => {
    const { md, calls } = createMockMd();
    cjkEmphasisPlugin(md, { enabled: true });
    const rule = calls[0]!.fn;

    // 1. 行内数学 $...$、块级 $$...$$、反引号、反斜杠与未闭合公式
    const mathSrc = "\\$a ``$`$`` `b` ``c`` `unclosed **x：**1 $x = **a：**1$ $$y = **b：**2$$ **mid：**① $$unclosed $ bad $ \\$100 and **ok：**① $trail **c：**2$";
    const mathState = createState(mathSrc, mathSrc.indexOf("：**1$ ") + 1, { can_open: false, can_close: false, length: 2 });
    // pos 在 $x = **a：**1$ 内 → false（同时建立 cache）
    expect(rule(mathState, false)).toBe(false);
    // 再次复用同一 state 命中 MATH_RANGE_CACHE；落在 $$y = **b：**2$$ 内 → false
    mathState.pos = mathSrc.indexOf("：**2$$") + 1;
    expect(rule(mathState, false)).toBe(false);
    // 落在区间左侧（二分 hi 分支）、两个区间之间、以及末尾合法区间外 → true
    mathState.pos = mathSrc.indexOf("：**1 $x") + 1;
    expect(rule(mathState, false)).toBe(true);
    mathState.pos = mathSrc.indexOf("：**① $$") + 1;
    expect(rule(mathState, false)).toBe(true);
    mathState.pos = mathSrc.indexOf("：**① $trail") + 1;
    expect(rule(mathState, false)).toBe(true);
    // 落在 $trail **c：**2$ 内 → false
    mathState.pos = mathSrc.indexOf("：**2$") + 1;
    expect(rule(mathState, false)).toBe(false);
    // 无数学区间但含单个 $（走未闭合分支、prevIsWs / nextIsDigit / nextIsDollar 跳过分支）
    const s1 = "$ 1 + **提示：**①";
    expect(rule(createState(s1, s1.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);
    const s2 = "$a\\$ $1 $2$$ + **提示：**①";
    expect(rule(createState(s2, s2.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);
    const s2b = "$a b $ + **提示：**①";
    expect(rule(createState(s2b, s2b.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);

    // 2. HTML 标签与属性（跳过引号内 '>'、忽略 '1 < 2' 与未闭合 '<div'、支持 '</span>'）
    const htmlSrc = `1 < 2 <span title="a>**a：**1" data='x>y'></span> **外：**① <div attr=unclosed`;
    const htmlState = createState(htmlSrc, htmlSrc.indexOf("：**1\"") + 1, { can_open: false, can_close: false, length: 2 });
    expect(rule(htmlState, false)).toBe(false);
    // 复用 HTML_TAG_RANGE_CACHE，落在标签外部 → true
    htmlState.pos = htmlSrc.indexOf("：**①") + 1;
    expect(rule(htmlState, false)).toBe(true);
    // 覆盖空标签、未闭合 '<a' 与行尾孤立 '<' 边界
    const s3 = "<b></b> **提示：**① <";
    expect(rule(createState(s3, s3.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);
    const s3b = "**提示：**① <a";
    expect(rule(createState(s3b, s3b.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);

    // 3. 裸 URL 保护（http:// / https:// / ftp://），同时不影响 **链接：**https://...
    for (const u of [
      "https://example.com/**a：**1",
      "http://example.com/**a：**1",
      "ftp://example.com/**a：**1",
    ]) {
      expect(rule(createState(u, u.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(false);
    }
    const linkOk = "**链接：**https://example.com";
    expect(rule(createState(linkOk, linkOk.indexOf("：**") + 1, { can_open: false, can_close: false, length: 2 }), false)).toBe(true);
    // 覆盖 segStart === start（左邻分隔符引号，非空白）分支
    expect(
      rule(createState('"**（测）**①', 1, { can_open: false, can_close: false, length: 2 }), false),
    ).toBe(true);
  });
});
