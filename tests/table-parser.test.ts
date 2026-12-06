import { describe, expect, it } from "vitest";

import {
  DEFAULT_ID_HEADER_PATTERN,
  DEFAULT_NUMERIC_CELL_PATTERN,
  isTableLine,
  parseTableSeparator,
  splitTableCells,
  tryConsumeTableBlock,
} from "../src/index.js";

describe("table-parser", () => {
  it("正确识别与切分含转义竖线的 GFM 表格行与对齐符号", () => {
    expect(isTableLine("| A | B |")).toBe(true);
    expect(isTableLine("> | quoted |")).toBe(false);
    expect(splitTableCells(String.raw`| 名称 | A\|B | 数值 |`)).toEqual(["名称", "A|B", "数值"]);
    expect(splitTableCells("A | B")).toEqual(["A", "B"]);

    expect(parseTableSeparator("普通文本")).toBeNull();
    expect(parseTableSeparator("| a |")).toBeNull();
    expect(parseTableSeparator("| :--- | :---: | ---: | --- |")).toEqual([
      "left",
      "center",
      "right",
      null,
    ]);
  });

  it("消费完整表格并自动识别数值列右对齐，同时排除年份/ID 列且防止吞并相邻表格", () => {
    const lines = [
      "| 用户ID | 年份 | 部门 | 人数 | 备注 | 比率 |",
      "| --- | --- | --- | --- | :--- | --- |",
      "| 1001 | 2026 | 研发 | 120 | - | 85.5% |",
      "| 1002 | 2025 | 运维 | - | 正常 | 12.0% |",
      "| 下一表头 | 值 |",
      "| --- | --- |",
      "| x | 1 |",
    ];

    const table = tryConsumeTableBlock(lines, 0, {
      autoAlignNumericColumns: true,
      numericCellPattern: DEFAULT_NUMERIC_CELL_PATTERN,
      idHeaderPattern: DEFAULT_ID_HEADER_PATTERN,
    });

    expect(table).not.toBeNull();
    expect(table?.endLine).toBe(4);
    // 编号与年份受 ID 正则保护维持 left；部门非数值维持 left；人数和比率自动 right
    expect(table?.alignments).toEqual(["left", "left", "left", "right", "left", "right"]);
  });

  it("处理非表头行、列数不匹配、少于两行及缺单元格补齐等边界", () => {
    const opts = {
      autoAlignNumericColumns: true,
      numericCellPattern: DEFAULT_NUMERIC_CELL_PATTERN,
      idHeaderPattern: DEFAULT_ID_HEADER_PATTERN,
    };
    expect(tryConsumeTableBlock(["| A |"], 0, opts)).toBeNull();
    expect(tryConsumeTableBlock(["无管道", "| --- |"], 0, opts)).toBeNull();
    expect(tryConsumeTableBlock(["| A | B |", "| --- |"], 0, opts)).toBeNull();

    const emptyRows = tryConsumeTableBlock(["| A | B |", "| --- | --- |", ""], 0, {
      ...opts,
      autoAlignNumericColumns: false,
    });
    expect(emptyRows?.rows).toEqual([]);
    expect(emptyRows?.alignments).toEqual(["left", "left"]);

    const shortCellRow = tryConsumeTableBlock(["| A | B |", "| --- | --- |", "| 1 |"], 0, opts);
    expect(shortCellRow?.rows).toEqual([["1", ""]]);
    expect(shortCellRow?.alignments).toEqual(["right", "left"]);
  });
});
