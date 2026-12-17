/** 行内 Markdown Token 结构 */
export interface InlineToken {
  type: "text" | "bold" | "italic" | "code" | "strike" | "link";
  text: string;
  href?: string;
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

function pushText(tokens: InlineToken[], text: string): void {
  const last = tokens[tokens.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    tokens.push({ type: "text", text });
  }
}

/**
 * 确定性单遍线性解析 Markdown 行内语义 Token（支持 `code`、**bold**、~~strike~~、*italic*、[label](href)）。
 * 遇到未闭合定界符按普通文本回退，避免正则回溯风险。
 */
export function parseInlineTokens(source: string): InlineToken[] {
  if (!source) return [];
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

    // 2. 链接 [label](href)
    if (ch === "[") {
      const mid = source.indexOf("](", i + 1);
      if (mid !== -1) {
        const end = source.indexOf(")", mid + 2);
        if (end !== -1) {
          tokens.push({
            type: "link",
            text: source.slice(i + 1, mid),
            href: source.slice(mid + 2, end),
          });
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
    let nonEmpty = 0;
    for (const row of rows) {
      const val = (row[colIdx] ?? "").trim();
      if (val !== "" && val !== "-" && val !== "—") {
        nonEmpty += 1;
      }
    }
    const ratio = rowCount === 0 ? 1 : nonEmpty / rowCount;
    return { colIdx, nonEmpty, ratio };
  });

  let selected = dropEmpty
    ? stats.filter((s) => (rowCount === 0 ? true : s.nonEmpty > 0 && s.ratio >= minRatio))
    : stats;

  // 若全部列均被过滤，保底保留第 0 列避免空表头崩溃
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
