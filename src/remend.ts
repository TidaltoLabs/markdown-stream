import type { RemendOptions } from "./types.js";

/**
 * 扫描单行并将行内反引号跨度内的符号替换为空格遮罩（仅保留外部上下文），
 * 同时返回是否存在未闭合的单反引号，避免代码内部出现 `**`/`~~`/`$` 触发误补。
 */
function analyzeInlineCodeMask(line: string): { masked: string; hasUnclosedSingleTick: boolean } {
  const chars = Array.from(line);
  let openTickLen = 0;
  let openTickStart = -1;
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
        openTickStart = i + runLen;
      } else if (openTickLen === runLen) {
        for (let k = openTickStart; k < i; k += 1) {
          chars[k] = " ";
        }
        openTickLen = 0;
        openTickStart = -1;
      }
      i += runLen;
      continue;
    }
    i += 1;
  }

  if (openTickLen === 1) {
    for (let k = openTickStart; k < chars.length; k += 1) {
      chars[k] = " ";
    }
  }

  return {
    masked: chars.join(""),
    hasUnclosedSingleTick: openTickLen === 1,
  };
}

/** 统计遮罩后文本中非转义多字符标记（例如 `**` 或 `~~`）出现次数 */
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

/** 检测文本末尾是否为单个未转义 `*`（用于流式 `**标题：*` 避免多补成 `***`） */
function endsWithUnescapedSingleAsterisk(line: string): boolean {
  if (!line.endsWith("*")) return false;
  const idx = line.length - 1;
  if (idx > 0 && line[idx - 1] === "*") return false;
  let backslashes = 0;
  for (let k = idx - 1; k >= 0 && line[k] === "\\"; k -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 0;
}

/** 检测遮罩后文本中是否存在未配对的紧凑型单 `*` 斜体（跳过列表项 `* ` 与 `**` 粗体） */
function hasUnclosedSingleAsterisk(line: string): boolean {
  let open = false;
  let i = 0;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === "*") {
      if (line[i + 1] === "*") {
        let run = 2;
        while (line[i + run] === "*") run += 1;
        i += run;
        continue;
      }
      // 跳过行首列表标记 `* ` 或独立乘号 `a * b`
      const next = line[i + 1];
      const prev = i > 0 ? line[i - 1] : undefined;
      if (!open && (next === undefined || next === " " || next === "\t")) {
        i += 1;
        continue;
      }
      if (open && (prev === " " || prev === "\t")) {
        i += 1;
        continue;
      }
      open = !open;
    }
    i += 1;
  }
  return open;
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

/** 暂隐末尾尚未闭合的半截链接 `[标签](url` 或半截图片 `![alt](url`（支持嵌套方括号） */
function fixTrailingHalfLink(source: string): string {
  const idxOpenParen = source.lastIndexOf("](");
  if (idxOpenParen === -1) return source;
  const tail = source.slice(idxOpenParen + 2);
  if (tail.includes(")") || tail.includes("\n")) return source;

  // 向前配对方括号寻找起始 `[`（支持标签内含单层 `[nested]`）
  let depth = 1;
  let i = idxOpenParen - 1;
  while (i >= 0) {
    const ch = source[i];
    if (ch === "\n") return source;
    if (ch === "]") depth += 1;
    else if (ch === "[") {
      depth -= 1;
      if (depth === 0) break;
    }
    i -= 1;
  }
  if (depth !== 0) return source;

  const isImage = i > 0 && source[i - 1] === "!";
  if (isImage) {
    return source.slice(0, i - 1);
  }
  const label = source.slice(i + 1, idxOpenParen);
  return `${source.slice(0, i)}${label}`;
}

/**
 * 仅对处于流式输出末尾的普通 Markdown 段落执行轻量、确定性的未闭合语法修补，
 * 消除 SSE 逐 token 吐字时的符号闪烁，不跨行破坏代码块或表格语义。
 */
export function remendStreamingMarkdown(raw: string, options: RemendOptions = {}): string {
  if (!raw) return raw;

  const trailingHalfLink = options.trailingHalfLink ?? true;
  const unclosedBold = options.unclosedBold ?? true;
  const unclosedItalic = options.unclosedItalic ?? true;
  const unclosedStrikethrough = options.unclosedStrikethrough ?? true;
  const unclosedInlineCode = options.unclosedInlineCode ?? true;
  const unclosedInlineMath = options.unclosedInlineMath ?? false;

  let text = trailingHalfLink ? fixTrailingHalfLink(raw) : raw;

  const lastNewline = text.lastIndexOf("\n");
  const prefix = lastNewline === -1 ? "" : text.slice(0, lastNewline + 1);
  let lastLine = lastNewline === -1 ? text : text.slice(lastNewline + 1);

  const codeInfo = analyzeInlineCodeMask(lastLine);
  if (unclosedInlineCode && codeInfo.hasUnclosedSingleTick) {
    lastLine += "`";
  }
  if (unclosedBold && countUnescapedMarkers(codeInfo.masked, "**") % 2 === 1) {
    lastLine += endsWithUnescapedSingleAsterisk(codeInfo.masked) ? "*" : "**";
  }
  if (unclosedItalic && hasUnclosedSingleAsterisk(codeInfo.masked)) {
    lastLine += "*";
  }
  if (unclosedStrikethrough && countUnescapedMarkers(codeInfo.masked, "~~") % 2 === 1) {
    lastLine += "~~";
  }
  if (unclosedInlineMath && hasUnclosedSingleDollar(codeInfo.masked)) {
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
