/**
 * CommonMark §6.2 CJK 强调定界符修复插件（零运行时依赖、零不可见字符注入、严格 O(n)）。
 *
 * 与 `@tidaltolabs/markdown-html` 的 `cjkEmphasisPlugin` 保持 100% 同源语义，
 * 供流式/聊天前端在不强依赖 `markdown-it` 包体积的前提下直接挂载到任意 `markdown-it@14.x` 实例。
 */

/** 精简的 `markdown-it` `StateInline` 兼容结构（零依赖解耦） */
export interface MarkdownItInlineStateLike {
  src: string;
  env: unknown;
  pos: number;
  posMax: number;
  tokens: Array<{ content: string }>;
  delimiters: Array<{
    marker: number;
    length: number;
    token: number;
    end: number;
    open: boolean;
    close: boolean;
  }>;
  scanDelims(
    start: number,
    canSplitWord: boolean,
  ): { can_open: boolean; can_close: boolean; length: number };
  push(type: string, tag: string, nesting: number): { content: string };
}

/** 精简的 `markdown-it` 实例兼容结构（零依赖解耦） */
export interface MarkdownItLike {
  inline: {
    ruler: {
      before(
        beforeName: string,
        ruleName: string,
        fn: (state: MarkdownItInlineStateLike, silent: boolean) => boolean,
      ): void;
    };
  };
}

/** `cjkEmphasisPlugin` 配置项 */
export interface CjkEmphasisPluginOptions {
  /** 是否默认开启 CJK 强调定界符修复（默认 `true`） */
  enabled?: boolean | undefined;
}

interface PluginInstanceConfig {
  defaultEnabled: boolean;
}

interface CjkEmphasisEnv {
  cjkEmphasis?: boolean | undefined;
  htmlPolicy?: { fixCjkEmphasis?: boolean | undefined } | undefined;
}

const EMPTY_RANGES: ReadonlyArray<readonly [number, number]> = [];
const INSTANCE_CONFIGS = new WeakMap<MarkdownItLike, PluginInstanceConfig>();
const MATH_RANGE_CACHE = new WeakMap<
  MarkdownItInlineStateLike,
  ReadonlyArray<readonly [number, number]>
>();
const HTML_TAG_RANGE_CACHE = new WeakMap<
  MarkdownItInlineStateLike,
  ReadonlyArray<readonly [number, number]>
>();

function isWhiteSpaceCode(code: number): boolean {
  return (
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0b ||
    code === 0x0c ||
    code === 0x0d ||
    code === 0x20 ||
    code === 0xa0 ||
    code === 0x1680 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000
  );
}

function isAsciiPunctCode(code: number): boolean {
  return (
    (code >= 0x21 && code <= 0x2f) ||
    (code >= 0x3a && code <= 0x40) ||
    (code >= 0x5b && code <= 0x60) ||
    (code >= 0x7b && code <= 0x7e)
  );
}

/** 判断 Unicode 码点是否为 CJK/全角标点与常用中文单位符号（排除 `U+3000` 与 ASCII 标点） */
export function isCjkEmphasisPunctuation(code: number): boolean {
  return (
    (code >= 0x3001 && code <= 0x303f) ||
    code === 0x30fb ||
    code === 0x00b0 ||
    code === 0x00b7 ||
    (code >= 0x2010 && code <= 0x2027) ||
    (code >= 0x2030 && code <= 0x203e) ||
    code === 0x2103 ||
    code === 0x2109 ||
    (code >= 0xfe10 && code <= 0xfe1f) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff01 && code <= 0xff0f) ||
    (code >= 0xff1a && code <= 0xff20) ||
    (code >= 0xff3b && code <= 0xff40) ||
    (code >= 0xff5b && code <= 0xff65) ||
    (code >= 0xffe0 && code <= 0xffee)
  );
}

function isCjkOrCircledChar(code: number): boolean {
  return (
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x3040 && code <= 0x30ff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0x2460 && code <= 0x24ff) ||
    (code >= 0x3220 && code <= 0x32ff)
  );
}

function readPrevCodePoint(src: string, start: number): number {
  if (start === 0) return 0x20;
  const low = src.charCodeAt(start - 1);
  if ((low & 0xfc00) === 0xdc00 && start >= 2) {
    const high = src.charCodeAt(start - 2);
    return (high & 0xfc00) === 0xd800
      ? 0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00)
      : 0xfffd;
  }
  return (low & 0xf800) === 0xd800 ? 0xfffd : low;
}

function readNextCodePoint(src: string, pos: number, posMax: number): number {
  if (pos >= posMax) return 0x20;
  const high = src.charCodeAt(pos);
  if ((high & 0xfc00) === 0xd800 && pos + 1 < posMax) {
    const low = src.charCodeAt(pos + 1);
    return (low & 0xfc00) === 0xdc00
      ? 0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00)
      : 0xfffd;
  }
  return (high & 0xf800) === 0xd800 ? 0xfffd : high;
}

function isInRanges(ranges: ReadonlyArray<readonly [number, number]>, pos: number): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const range = ranges[mid]!;
    if (pos < range[0]) {
      hi = mid - 1;
    } else if (pos >= range[1]) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

function scanInlineMathRanges(src: string, max: number): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = [];
  let i = 0;
  while (i < max) {
    const code = src.charCodeAt(i);
    if (code === 0x5c) {
      i += 2;
      continue;
    }
    if (code === 0x60) {
      let tickLen = 1;
      while (i + tickLen < max && src.charCodeAt(i + tickLen) === 0x60) tickLen += 1;
      let j = i + tickLen;
      let closed = false;
      while (j < max) {
        if (src.charCodeAt(j) === 0x60) {
          let run = 1;
          while (j + run < max && src.charCodeAt(j + run) === 0x60) run += 1;
          if (run === tickLen) {
            i = j + run;
            closed = true;
            break;
          }
          j += run;
          continue;
        }
        j += 1;
      }
      if (!closed) i += tickLen;
      continue;
    }
    if (code !== 0x24) {
      i += 1;
      continue;
    }
    if (i + 1 < max && src.charCodeAt(i + 1) === 0x24) {
      let j = i + 2;
      let found = -1;
      while (j + 1 < max) {
        if (src.charCodeAt(j) === 0x5c) {
          j += 2;
          continue;
        }
        if (src.charCodeAt(j) === 0x24 && src.charCodeAt(j + 1) === 0x24) {
          found = j;
          break;
        }
        j += 1;
      }
      if (found !== -1) {
        ranges.push([i, found + 2]);
        i = found + 2;
        continue;
      }
      i += 2;
      continue;
    }
    if (i + 1 >= max || isWhiteSpaceCode(src.charCodeAt(i + 1))) {
      i += 1;
      continue;
    }
    let j = i + 1;
    let found = -1;
    while (j < max) {
      const c = src.charCodeAt(j);
      if (c === 0x5c) {
        j += 2;
        continue;
      }
      if (c === 0x24) {
        const prevIsWs = isWhiteSpaceCode(src.charCodeAt(j - 1));
        const nextIsDigit =
          j + 1 < max && src.charCodeAt(j + 1) >= 0x30 && src.charCodeAt(j + 1) <= 0x39;
        const nextIsDollar = j + 1 < max && src.charCodeAt(j + 1) === 0x24;
        if (!prevIsWs && !nextIsDigit && !nextIsDollar) {
          found = j;
          break;
        }
      }
      j += 1;
    }
    if (found !== -1) {
      ranges.push([i, found + 1]);
      i = found + 1;
      continue;
    }
    i += 1;
  }
  return ranges;
}

function isInsideInlineMath(state: MarkdownItInlineStateLike, pos: number): boolean {
  let ranges = MATH_RANGE_CACHE.get(state);
  if (!ranges) {
    ranges = state.src.includes("$")
      ? scanInlineMathRanges(state.src, state.posMax)
      : EMPTY_RANGES;
    MATH_RANGE_CACHE.set(state, ranges);
  }
  return ranges.length > 0 && isInRanges(ranges, pos);
}

function scanHtmlTagRanges(src: string, max: number): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = [];
  let i = 0;
  while (i < max) {
    if (src.charCodeAt(i) !== 0x3c) {
      i += 1;
      continue;
    }
    let namePos = i + 1;
    if (namePos < max && src.charCodeAt(namePos) === 0x2f) namePos += 1;
    const first = namePos < max ? src.charCodeAt(namePos) : 0;
    if (!((first >= 0x41 && first <= 0x5a) || (first >= 0x61 && first <= 0x7a))) {
      i += 1;
      continue;
    }
    let j = namePos + 1;
    let quote = 0;
    let closedAt = -1;
    while (j < max) {
      const ch = src.charCodeAt(j);
      if (quote !== 0) {
        if (ch === quote) quote = 0;
      } else if (ch === 0x22 || ch === 0x27) {
        quote = ch;
      } else if (ch === 0x3e) {
        closedAt = j;
        break;
      }
      j += 1;
    }
    if (closedAt !== -1) {
      ranges.push([i, closedAt + 1]);
      i = closedAt + 1;
      continue;
    }
    i += 1;
  }
  return ranges;
}

function isInsideHtmlTag(state: MarkdownItInlineStateLike, pos: number): boolean {
  let ranges = HTML_TAG_RANGE_CACHE.get(state);
  if (!ranges) {
    ranges = state.src.includes("<")
      ? scanHtmlTagRanges(state.src, state.posMax)
      : EMPTY_RANGES;
    HTML_TAG_RANGE_CACHE.set(state, ranges);
  }
  return ranges.length > 0 && isInRanges(ranges, pos);
}

function isInsideBareUrl(src: string, start: number): boolean {
  let segStart = start;
  while (segStart > 0) {
    const ch = src.charCodeAt(segStart - 1);
    if (
      isWhiteSpaceCode(ch) ||
      ch === 0x3c ||
      ch === 0x3e ||
      ch === 0x22 ||
      ch === 0x27 ||
      ch === 0x28 ||
      ch === 0x29 ||
      ch === 0x5b ||
      ch === 0x5d
    ) {
      break;
    }
    segStart -= 1;
  }
  if (segStart === start) return false;
  const lowerPrefix = src.slice(segStart, start).toLowerCase();
  return (
    lowerPrefix.includes("http://") ||
    lowerPrefix.includes("https://") ||
    lowerPrefix.includes("ftp://")
  );
}

/**
 * 为 `markdown-it` 兼容实例安装 CommonMark §6.2 CJK 强调修复规则（幂等安装）。
 *
 * 运行时开关优先级：`env.cjkEmphasis` > `env.htmlPolicy.fixCjkEmphasis` > `options.enabled`（默认 `true`）。
 */
export function cjkEmphasisPlugin(
  md: MarkdownItLike,
  options: CjkEmphasisPluginOptions = {},
): void {
  const defaultEnabled = options.enabled ?? true;
  const existing = INSTANCE_CONFIGS.get(md);
  if (existing) {
    existing.defaultEnabled = defaultEnabled;
    return;
  }

  const config: PluginInstanceConfig = { defaultEnabled };
  INSTANCE_CONFIGS.set(md, config);

  md.inline.ruler.before("emphasis", "cjk_emphasis", (state, silent) => {
    if (silent || state.src.charCodeAt(state.pos) !== 0x2a) return false;

    const envObj =
      state.env && typeof state.env === "object" ? (state.env as CjkEmphasisEnv) : undefined;
    const activeEnabled =
      typeof envObj?.cjkEmphasis === "boolean"
        ? envObj.cjkEmphasis
        : typeof envObj?.htmlPolicy?.fixCjkEmphasis === "boolean"
          ? envObj.htmlPolicy.fixCjkEmphasis
          : config.defaultEnabled;
    if (!activeEnabled) return false;

    const start = state.pos;
    const scanned = state.scanDelims(start, true);
    if (scanned.can_open && scanned.can_close) return false;

    const lastChar = readPrevCodePoint(state.src, start);
    const nextChar = readNextCodePoint(state.src, start + scanned.length, state.posMax);

    const shouldRelaxClose =
      !scanned.can_close &&
      !isWhiteSpaceCode(nextChar) &&
      (isCjkEmphasisPunctuation(lastChar) ||
        (isAsciiPunctCode(lastChar) && isCjkOrCircledChar(nextChar)));
    const shouldRelaxOpen =
      !scanned.can_open &&
      !isWhiteSpaceCode(lastChar) &&
      (isCjkEmphasisPunctuation(nextChar) ||
        (isAsciiPunctCode(nextChar) && isCjkOrCircledChar(lastChar)));

    if (!shouldRelaxClose && !shouldRelaxOpen) return false;
    if (
      isInsideInlineMath(state, start) ||
      isInsideHtmlTag(state, start) ||
      isInsideBareUrl(state.src, start)
    ) {
      return false;
    }

    const canOpen = scanned.can_open || shouldRelaxOpen;
    const canClose = scanned.can_close || shouldRelaxClose;
    for (let i = 0; i < scanned.length; i += 1) {
      const token = state.push("text", "", 0);
      token.content = "*";
      state.delimiters.push({
        marker: 0x2a,
        length: scanned.length,
        token: state.tokens.length - 1,
        end: -1,
        open: canOpen,
        close: canClose,
      });
    }

    state.pos += scanned.length;
    return true;
  });
}
