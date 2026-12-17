/** 行内 Markdown Token 结构 */
export interface InlineToken {
  type: "text" | "bold" | "italic" | "code" | "strike" | "link";
  text: string;
  href?: string;
}

/** 行内 Markdown 解析配置项 */
export interface ParseInlineTokensOptions {
  /** 自定义链接安全性校验器（默认内置 `isSafeInlineHref` 拦截 `javascript:`/`data:`/`vbscript:` 等高危协议） */
  validateHref?: (href: string) => boolean;
  /** 链接未通过校验时的降级策略：`"label"` 保留链接文本（默认），`"raw"` 保留原始 `[label](href)` 文本 */
  unsafeLinkFallback?: "label" | "raw";
}

/** 紧缩宽表格列筛选输出 */
export interface CompactColumnsResult {
  headers: string[];
  rows: string[][];
  keptIndices: number[];
}

export interface CompactColumnsOptions {
  /** 是否自动剔除空列或低填充列（默认 true） */
  dropEmptyColumns?: boolean;
  /** 非空单元格最低比例（0 表示仅全空列剔除，默认 0） */
  minNonEmptyRatio?: number;
  /** 允许保留的最大列数（超出时优先按非空比例保高信息列，并保持原始从左到右顺序） */
  maxColumns?: number;
}

/** 表格防折行（nowrap）列判定配置项 */
export interface NoWrapColumnsOptions {
  /** 允许启用 `whitespace-nowrap` 的最大视觉宽度（ASCII 计 1、全角/CJK 计 2，默认 14） */
  maxVisualWidth?: number;
  /** 参与测量的最大样本行数（默认 50） */
  maxSampleRows?: number;
  /** 各列对齐方向（提供时 `right` 右对齐数值列默认不折行） */
  alignments?: ReadonlyArray<"left" | "center" | "right" | null | undefined>;
  /** 为 true 时仅当表中至少存在一列超宽列时才锁定短列，避免窄表全部锁死 */
  onlyWhenWideColumnExists?: boolean;
  /** 为 true 时即使开启 `onlyWhenWideColumnExists` 且整表无超宽列，仍锁定右对齐（`"right"`）数值列防数字折断 */
  alwaysNoWrapRightAligned?: boolean;
}

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/u;
const SCHEME_PREFIX_RE = /^([a-zA-Z][a-zA-Z0-9+.-]*):/u;
const SAFE_INLINE_PROTOCOLS = new Set(["http", "https", "mailto"]);

function pushText(tokens: InlineToken[], text: string): void {
  const last = tokens[tokens.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    tokens.push({ type: "text", text });
  }
}

/**
 * 校验行内 Markdown 链接地址安全性：
 * - 拒绝空串、控制字符（防空白/换行协议绕过）与协议相对路径（`//`、`/\\`）；
 * - 仅放行 `http:`、`https:`、`mailto:` 绝对地址与普通站内相对路径/页内锚点。
 */
export function isSafeInlineHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.startsWith("\\") ||
    lower.startsWith("/%5c") ||
    lower.startsWith("%5c") ||
    /[<>"']/u.test(trimmed)
  ) {
    return false;
  }
  const schemeMatch = SCHEME_PREFIX_RE.exec(trimmed);
  if (schemeMatch) {
    return SAFE_INLINE_PROTOCOLS.has(schemeMatch[1]!.toLowerCase());
  }
  return true;
}

function findBalancedLinkEnd(source: string, hrefStart: number): number {
  let depth = 0;
  for (let j = hrefStart; j < source.length; j += 1) {
    const ch = source[j]!;
    if (ch === "\\" && j + 1 < source.length) {
      j += 1;
      continue;
    }
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      if (depth === 0) return j;
      depth -= 1;
    } else if (ch === "\n") {
      return -1;
    }
  }
  return -1;
}

function measureVisualWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  }
  return width;
}

/**
 * 确定性单遍线性解析 Markdown 行内语义 Token（支持 `code`、**bold**、~~strike~~、*italic*、[label](href)）。
 * 内置 URL 平衡括号匹配与安全协议白名单：遇到未闭合定界符或高危协议链接时安全降级为普通文本。
 */
export function parseInlineTokens(
  source: string,
  options?: ParseInlineTokensOptions,
): InlineToken[] {
  if (!source) return [];
  const validateHref = options?.validateHref ?? isSafeInlineHref;
  const unsafeFallback = options?.unsafeLinkFallback ?? "label";
  const tokens: InlineToken[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\\") {
      if (i + 1 < source.length) {
        pushText(tokens, source[i + 1]!);
        i += 2;
      } else {
        pushText(tokens, ch);
        i += 1;
      }
      continue;
    }

    // 1. 行内代码 `...`
    if (ch === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) {
        tokens.push({ type: "code", text: source.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    // 2. 链接 [label](href)：支持括号平衡 URL，并对协议做安全白名单校验
    if (ch === "[") {
      const mid = source.indexOf("](", i + 1);
      if (mid !== -1) {
        const end = findBalancedLinkEnd(source, mid + 2);
        if (end !== -1) {
          const label = source.slice(i + 1, mid);
          const rawHref = source.slice(mid + 2, end).trim();
          if (validateHref(rawHref)) {
            tokens.push({
              type: "link",
              text: label,
              href: rawHref,
            });
          } else {
            pushText(tokens, unsafeFallback === "raw" ? source.slice(i, end + 1) : label);
          }
          i = end + 1;
          continue;
        }
      }
    }

    // 3. 加粗 **...** 与删除线 ~~...~~
    if (source.startsWith("**", i)) {
      const end = source.indexOf("**", i + 2);
      if (end > i + 2) {
        tokens.push({ type: "bold", text: source.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }
    if (source.startsWith("~~", i)) {
      const end = source.indexOf("~~", i + 2);
      if (end > i + 2) {
        tokens.push({ type: "strike", text: source.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    // 4. 斜体 *...*（避免把未闭合 ** 的第二个星号当成斜体起始）
    if (ch === "*" && source[i - 1] !== "*" && source[i + 1] !== "*" && source[i + 1] !== " ") {
      const end = source.indexOf("*", i + 1);
      if (end > i + 1) {
        tokens.push({ type: "italic", text: source.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }

    pushText(tokens, ch);
    i += 1;
  }

  return tokens;
}

/**
 * 剥离 Markdown 行内样式符号（加粗/斜体/代码/删除线/链接 URL），返回纯净可读文本。
 */
export function stripInlineMarkdown(source: string): string {
  return parseInlineTokens(source)
    .map((tok) => tok.text)
    .join("");
}

/**
 * 对流式或宽表格执行空列剔除与列数紧凑筛选（保持保留列原始从左到右顺序）。
 */
export function computeCompactColumns(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  options: CompactColumnsOptions = {},
): CompactColumnsResult {
  const colCount = headers.length;
  if (colCount === 0) {
    return { headers: [], rows: rows.map(() => []), keptIndices: [] };
  }

  const dropEmpty = options.dropEmptyColumns ?? true;
  const minRatio = Math.max(0, Math.min(1, options.minNonEmptyRatio ?? 0));
  const rowCount = rows.length;

  const stats = Array.from({ length: colCount }, (_, colIdx) => {
    if (rowCount === 0) {
      return { colIdx, ratio: 1 };
    }
    let nonEmpty = 0;
    for (const row of rows) {
      const cell = (row[colIdx] ?? "").trim();
      if (cell !== "" && cell !== "-" && cell !== "—") {
        nonEmpty += 1;
      }
    }
    return { colIdx, ratio: nonEmpty / rowCount };
  });

  let selected = dropEmpty
    ? stats.filter((s) => (minRatio === 0 ? s.ratio > 0 : s.ratio >= minRatio))
    : [...stats];

  if (selected.length === 0) {
    selected = [stats[0]!];
  }

  if (options.maxColumns !== undefined && selected.length > Math.max(1, options.maxColumns)) {
    const cap = Math.max(1, Math.floor(options.maxColumns));
    selected = [...selected]
      .sort((a, b) => b.ratio - a.ratio || a.colIdx - b.colIdx)
      .slice(0, cap)
      .sort((a, b) => a.colIdx - b.colIdx);
  }

  const keptIndices = selected.map((s) => s.colIdx);
  return {
    headers: keptIndices.map((idx) => headers[idx]!),
    rows: rows.map((row) => keptIndices.map((idx) => row[idx] ?? "")),
    keptIndices,
  };
}

/** `computeCompactColumns` 的语义化别名，明确表示“剔除空列/裁剪宽表列数” */
export const pruneTableColumns = computeCompactColumns;

/**
 * 基于中英文视觉宽单位估算表格各列是否适合 `whitespace-nowrap`（短状态列/数值列返回 true，长描述列返回 false）。
 */
export function computeNoWrapColumns(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  options: NoWrapColumnsOptions = {},
): boolean[] {
  const maxVisualWidth = Math.max(1, options.maxVisualWidth ?? 14);
  const maxSampleRows = Math.max(0, options.maxSampleRows ?? 50);
  const sampleRows = rows.slice(0, maxSampleRows);

  const colMetrics = headers.map((header, colIdx) => {
    let maxW = measureVisualWidth(stripInlineMarkdown(header).trim());
    let exceedsWidth = maxW > maxVisualWidth;
    if (!exceedsWidth) {
      for (const row of sampleRows) {
        const cell = stripInlineMarkdown(row[colIdx] ?? "").trim();
        const w = measureVisualWidth(cell);
        if (w > maxW) {
          maxW = w;
        }
        if (w > maxVisualWidth) {
          exceedsWidth = true;
          break;
        }
      }
    }
    return { maxW, exceedsWidth };
  });

  if (options.onlyWhenWideColumnExists && !colMetrics.some((m) => m.exceedsWidth)) {
    if (options.alwaysNoWrapRightAligned) {
      return headers.map((_, colIdx) => options.alignments?.[colIdx] === "right");
    }
    return headers.map(() => false);
  }

  return colMetrics.map((m, colIdx) => {
    if (options.alignments?.[colIdx] === "right") {
      return true;
    }
    return !m.exceedsWidth && m.maxW > 0;
  });
}
