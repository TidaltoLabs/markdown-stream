import { describe, expect, it } from "vitest";

import { parseFenceInfo } from "../src/index.js";

describe("parseFenceInfo", () => {
  it("准确提取小写语言标识与引号/转义/无值标志参数", () => {
    expect(parseFenceInfo("")).toEqual({
      lang: "",
      info: "",
      meta: { raw: "", flags: {} },
    });

    expect(parseFenceInfo("  TypeScript  ")).toEqual({
      lang: "typescript",
      info: "TypeScript",
      meta: { raw: "", flags: {} },
    });

    const parsed = parseFenceInfo(
      'mermaid  layout=elk title="数据 \\"端到端\\" 流向" subtitle=\'副标题\' interactive trailing=',
    );
    expect(parsed.lang).toBe("mermaid");
    expect(parsed.meta.flags).toEqual({
      layout: "elk",
      title: '数据 "端到端" 流向',
      subtitle: "副标题",
      interactive: true,
      trailing: "",
    });
  });

  it("优雅容错孤立等号、前导空白及未闭合引号", () => {
    const weird = parseFenceInfo('sql   =orphan note="未闭合尾部');
    expect(weird.lang).toBe("sql");
    expect(weird.meta.flags).toEqual({
      orphan: true,
      note: "未闭合尾部",
    });
  });
});
