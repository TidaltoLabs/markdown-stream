import type { TableAlign } from "./types.js";

/** 默认识别的纯数字 / 金额 / 百分比 / 小数数值单元格模式 */
export const DEFAULT_NUMERIC_CELL_PATTERN =
  /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?$/u;

/** 默认排除数值右对齐的标识类表头（如 ID、编号、工号、年份、日期等） */
export const DEFAULT_ID_HEADER_PATTERN =
  /(?:(?<![a-z])id$|编号|工号|编码|年份|年度|月份|日期|phone|tel|code$)/iu;

/** 判断单行是否可能是 GFM Markdown 表格行（必须含至少一个管道符） */
export function isTableLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes("|") && !trimmed.startsWith(">");
}

/** 拆解单行 GFM 表格行（支持 `\|` 转义），过滤首尾空外框槽 */
export function splitTableCells(line: string): string[] {
  const trimmed = line.trim();
  let body = trimmed;
  if (body.startsWith("|")) {
    body = body.slice(1);
  }
  if (body.endsWith("|") && !body.endsWith("\\|")) {
    body = body.slice(0, -1);
  }

  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (ch === "\\" && body[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

/** 解析 GFM 分隔符行，若非合法分隔行则返回 null */
export function parseTableSeparator(line: string): (TableAlign | null)[] | null {
  if (!isTableLine(line)) return null;
  const cells = splitTableCells(line);

  const aligns: (TableAlign | null)[] = [];
  for (const cell of cells) {
    const token = cell.trim();
    if (!/^:?-{3,}:?$/u.test(token)) {
      return null;
    }
    const left = token.startsWith(":");
    const right = token.endsWith(":");
    if (left && right) {
      aligns.push("center");
    } else if (right) {
      aligns.push("right");
    } else if (left) {
      aligns.push("left");
    } else {
      aligns.push(null);
    }
  }
  return aligns;
}

/** 计算给定行区间起点的连续 GFM 表格块（若不构成有效表头+分隔符则返 null） */
export function tryConsumeTableBlock(
  lines: readonly string[],
  startIdx: number,
  options: {
    autoAlignNumericColumns: boolean;
    numericCellPattern: RegExp;
    idHeaderPattern: RegExp;
  },
): {
  endLine: number;
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
} | null {
  const headerLine = lines[startIdx];
  const separatorLine = lines[startIdx + 1];
  if (headerLine === undefined || separatorLine === undefined) {
    return null;
  }
  if (!isTableLine(headerLine)) return null;

  const explicitAligns = parseTableSeparator(separatorLine);
  if (!explicitAligns) return null;

  const rawHeaders = splitTableCells(headerLine);
  if (rawHeaders.length !== explicitAligns.length) {
    return null;
  }

  const colCount = rawHeaders.length;
  const rows: string[][] = [];
  let cursor = startIdx + 2;

  while (cursor < lines.length) {
    const rowLine = lines[cursor]!;
    if (!rowLine.trim() || !isTableLine(rowLine)) {
      break;
    }
    // 遇到下一张表的分隔行提前中断回退，避免吞并新表头
    const lookahead = lines[cursor + 1];
    if (lookahead !== undefined && parseTableSeparator(lookahead) !== null) {
      break;
    }
    const cells = splitTableCells(rowLine);
    const padded = Array.from({ length: colCount }, (_, idx) => cells[idx] ?? "");
    rows.push(padded);
    cursor += 1;
  }

  const alignments: TableAlign[] = explicitAligns.map((explicit, colIdx) => {
    if (explicit !== null) return explicit;
    if (!options.autoAlignNumericColumns || rows.length === 0) return "left";

    const header = rawHeaders[colIdx]!;
    if (options.idHeaderPattern.test(header.trim())) {
      return "left";
    }

    let sawNumeric = false;
    for (const row of rows) {
      const cell = row[colIdx]!.trim();
      if (!cell || cell === "-" || cell === "—") continue;
      if (!options.numericCellPattern.test(cell)) {
        return "left";
      }
      sawNumeric = true;
    }
    return sawNumeric ? "right" : "left";
  });

  return {
    endLine: cursor,
    headers: rawHeaders,
    alignments,
    rows,
  };
}
