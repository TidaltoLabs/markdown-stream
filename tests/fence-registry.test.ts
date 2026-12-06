import { describe, expect, it } from "vitest";

import { createFenceRegistry, defineCustomFence, parseFenceInfo } from "../src/index.js";

describe("createFenceRegistry & defineCustomFence", () => {
  it("支持多匹配方式（字符串 / 数组 / 正则 / 谓词）、优先级排序与覆盖注销", () => {
    const echartsDef = defineCustomFence({
      kind: "echarts",
      match: "echarts",
      priority: 10,
      behavior: "extract",
    });
    const mermaidDef = defineCustomFence({
      kind: "mermaid",
      match: ["mermaid", "mmd"],
      priority: 20,
      behavior: "extract",
    });
    const kpiDef = defineCustomFence<{ metric: number }>({
      kind: "kpi-card",
      match: /^kpi(?:-grid)?$/u,
      priority: 5,
      behavior: "extract",
      parse: (body) => JSON.parse(body) as { metric: number },
    });
    const interactiveDef = defineCustomFence({
      kind: "interactive-sql",
      match: (lang, _info, meta) => lang === "sql" && meta.flags["interactive"] === true,
      behavior: "inline",
      priority: 5,
    });

    const registry = createFenceRegistry([echartsDef, mermaidDef, kpiDef, interactiveDef]);
    expect(registry.has("mermaid")).toBe(true);
    expect(registry.get("echarts")).toMatchObject({ kind: "echarts", priority: 10 });

    // 验证 priority 排序：mermaid(20) > echarts(10) > kpi-card(5) == interactive-sql(5)
    expect(registry.list().map((d) => d.kind)).toEqual([
      "mermaid",
      "echarts",
      "kpi-card",
      "interactive-sql",
    ]);

    const m1 = parseFenceInfo("mmd");
    expect(registry.resolve(m1.lang, m1.info, m1.meta)?.definition.kind).toBe("mermaid");

    const m2 = parseFenceInfo("kpi-grid");
    expect(registry.resolve(m2.lang, m2.info, m2.meta)?.definition.kind).toBe("kpi-card");

    const m3 = parseFenceInfo("sql interactive");
    expect(registry.resolve(m3.lang, m3.info, m3.meta)).toMatchObject({
      behavior: "inline",
    });

    const m4 = parseFenceInfo("python");
    expect(registry.resolve(m4.lang, m4.info, m4.meta)).toBeNull();

    // 同名 kind 覆盖保留原顺序并更新配置
    registry.register({ kind: "echarts", match: ["echarts", "chart"], behavior: "inline" });
    expect(registry.get("echarts")?.behavior).toBe("inline");

    // clone 与 unregister 互不干扰
    const cloned = registry.clone();
    expect(registry.unregister("kpi-card")).toBe(true);
    expect(registry.unregister("not-exists")).toBe(false);
    expect(cloned.has("kpi-card")).toBe(true);
  });

  it("对空白 kind 抛出明确错误", () => {
    const registry = createFenceRegistry();
    expect(() => registry.register({ kind: "   ", match: "foo" })).toThrow("kind 不能为空");
  });
});
