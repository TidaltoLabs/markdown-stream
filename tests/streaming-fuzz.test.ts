import { describe, expect, it } from "vitest";

import { createFenceRegistry, createStreamingMarkdownPipeline, defineCustomFence } from "../src/index.js";

describe("streaming-fuzz (SSE 随机增量分片回归)", () => {
  it("以 1~7 字符随机步长模拟 SSE 流式喂入：零异常、历史 settled 块哈希不变、终帧与一次性解析完全一致", () => {
    const fullDoc = [
      "# 年度健康与运营全景分析",
      "",
      "本周各部门参检率与设备活跃度稳步上升，具体见下表：",
      "",
      "| 部门编号 | 单位名称 | 参检人数 | 达标率 |",
      "| --- | --- | --- | --- |",
      "| 101 | 采油一厂 | 1,280 | 94.5% |",
      "| 102 | 采气二厂 | 960 | 91.2% |",
      "",
      "核心指标联动说明：",
      "",
      "```mermaid layout=elk title=\"指标流向图\"",
      "flowchart LR",
      '  A["端侧采集"] --> B["指标汇聚"]',
      "```",
      "",
      "```echarts",
      "version: 1",
      "option:",
      "  title: { text: 趋势 }",
      "```",
      "",
      "[[chart:ch_1]]",
      "",
      "更多参考 [数据字典规范](https://example.com/dict) 与 **最终结论**。",
    ].join("\n");

    const registry = createFenceRegistry([
      defineCustomFence({ kind: "echarts", match: "echarts", behavior: "extract" }),
      defineCustomFence({ kind: "mermaid", match: ["mermaid", "mmd"], behavior: "extract" }),
    ]);

    const buildPipeline = () =>
      createStreamingMarkdownPipeline({
        renderMarkdown: (src) => `<rendered>${src}</rendered>`,
        fenceStrategy: "extract-matched-only",
        fenceRegistry: registry,
        anchorMatchers: [
          {
            anchorType: "chart-ref",
            pattern: /^\[\[chart:([a-zA-Z0-9_-]+)\]\]$/u,
            partialPattern: /^\[\[chart:[a-zA-Z0-9_-]*\]?$/u,
          },
        ],
        extractTables: true,
        autoAlignNumericColumns: true,
      });

    const streamPipeline = buildPipeline();
    const settledHashes = new Map<string, string>();
    const settledSegCountPerKey = new Map<string, number>();

    let pos = 0;
    let stepSeed = 1;
    while (pos < fullDoc.length) {
      const step = (stepSeed % 7) + 1;
      stepSeed = (stepSeed * 5 + 3) % 97;
      pos = Math.min(fullDoc.length, pos + step);

      const prefix = fullDoc.slice(0, pos);
      const segs = streamPipeline.process(prefix, true);
      expect(Array.isArray(segs)).toBe(true);

      // 只要某个段已落定为 settled 且其并非紧贴当前字符串末尾可能仍在扩展的 markdown/table，其内容稳定
      for (let idx = 0; idx < segs.length - 1; idx += 1) {
        const seg = segs[idx]!;
        if (seg.status === "settled") {
          const prevHash = settledHashes.get(seg.key);
          if (prevHash !== undefined && settledSegCountPerKey.get(seg.key) === seg.range.endLine) {
            expect(seg.hash).toBe(prevHash);
          }
          settledHashes.set(seg.key, seg.hash);
          settledSegCountPerKey.set(seg.key, seg.range.endLine);
        }
      }
    }

    const finalFromStream = streamPipeline.process(fullDoc, false);
    const singleShot = buildPipeline().process(fullDoc, false);
    expect(finalFromStream).toEqual(singleShot);
    expect(finalFromStream.every((s) => s.status === "settled")).toBe(true);
  });
});
