import type { RemendOptions } from "./types.js";

/** 统计单行中非转义字符序列（例如 `**` 或 `~~`）的奇偶出现次数 */
function countUnescapedMarkers(line: string, marker: string): number {
  let count = 0;
  let i = 0;
  while (i <= line.length - marker.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line.startsWith(marker, i)) {
      count += 1;
      i += marker.length;
      continue;
    }
    i += 1;
  }
  return count;
}

/**
 * 检测单行中是否存在未配对的行内代码单反引号（忽略反斜杠转义与成对多反引号）。
 */
function hasUnclosedInlineCode(line: string): boolean {
  let openTickLen = 0;
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === "`") {
      let runLen = 1;
      while (i + runLen < line.length && line[i + runLen] === "`") {
        runLen += 1;
      }
      if (openTickLen === 0) {
        openTickLen = runLen;
      } else if (openTickLen === runLen) {
        openTickLen = 0;
      }
      i += runLen;
      continue;
    }
    i += 1;
  }
  return openTickLen === 1;
}

/** 检测单行中是否存在未配对的单个 `$` 行内数学公式定界符（避开 `$$` 与 `\$`） */
function hasUnclosedSingleDollar(line: string): boolean {
  let open = false;
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === "$") {
      if (line[i + 1] === "$") {
        i += 2;
        continue;
      }
      open = !open;
    }
    i += 1;
  }
  return open;
}

/** 暂隐末尾尚未闭合的半截链接 `[标签](url` 或半截图片 `![alt](url` */
function fixTrailingHalfLink(source: string): string {
  // 先处理半截图片语法 ![alt](url，整体暂隐避免露出坏图符
  const imgFixed = source.replace(/!\[[^\]]*\]\([^)\n]*$/u, "");
  // 再处理普通半截链接 [text](url，保留可读链接文本并暂隐 '(' 后的半截地址
  return imgFixed.replace(/(?<!!)\[([^\]]+)\]\([^)\n]*$/u, "$1");
}

/**
 * 仅对处于流式输出末尾的普通 Markdown 段落执行轻量、确定性的未闭合语法修补，
 * 消除 SSE 逐 token 吐字时的符号闪烁，不跨行破坏代码块或表格语义。
 */
export function remendStreamingMarkdown(raw: string, options: RemendOptions = {}): string {
  if (!raw) return raw;

  const trailingHalfLink = options.trailingHalfLink ?? true;
  const unclosedBold = options.unclosedBold ?? true;
  const unclosedStrikethrough = options.unclosedStrikethrough ?? true;
  const unclosedInlineCode = options.unclosedInlineCode ?? true;
  const unclosedInlineMath = options.unclosedInlineMath ?? false;

  let text = trailingHalfLink ? fixTrailingHalfLink(raw) : raw;

  const lastNewline = text.lastIndexOf("\n");
  const prefix = lastNewline === -1 ? "" : text.slice(0, lastNewline + 1);
  let lastLine = lastNewline === -1 ? text : text.slice(lastNewline + 1);

  if (unclosedInlineCode && hasUnclosedInlineCode(lastLine)) {
    lastLine += "`";
  }
  if (unclosedBold && countUnescapedMarkers(lastLine, "**") % 2 === 1) {
    lastLine += "**";
  }
  if (unclosedStrikethrough && countUnescapedMarkers(lastLine, "~~") % 2 === 1) {
    lastLine += "~~";
  }
  if (unclosedInlineMath && hasUnclosedSingleDollar(lastLine)) {
    lastLine += "$";
  }

  text = `${prefix}${lastLine}`;

  if (options.customRules) {
    for (const rule of options.customRules) {
      text = rule.apply(text);
    }
  }

  return text;
}
