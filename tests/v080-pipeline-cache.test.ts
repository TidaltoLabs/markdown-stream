import { describe, expect, it, vi } from "vitest";
import { createFenceRegistry } from "../src/fence-registry.js";
import { createStreamingMarkdownPipeline } from "../src/pipeline.js";
import type { TableStreamSegment } from "../src/types.js";

describe("markdown-stream v0.8.0 默认分段与闭合表格派生缓存", () => {
  it("createStreamingMarkdownPipeline 默认 splitParagraphs=false 向后兼容，显式开启时稳定命中 LRU", () => {
    const render = vi.fn((src: string) => `<p>${src}</p>`);
    const compatPipeline = createStreamingMarkdownPipeline({ renderMarkdown: render });
    expect(compatPipeline.process("第一段内容\n\n第二段流式", true)).toHaveLength(1);

    render.mockClear();
    const pipeline = createStreamingMarkdownPipeline({ renderMarkdown: render, splitParagraphs: true });

    const s1 = pipeline.process("第一段内容\n\n第二段流式", true);
    expect(s1).toHaveLength(2);
    expect(s1[0]!.status).toBe("settled");
    expect(s1[1]!.status).toBe("streaming");

    const s2 = pipeline.process("第一段内容\n\n第二段流式追加", true);
    expect(s2[0]!.status).toBe("settled");
    expect(pipeline.getStats().cacheHits).toBe(1);
    expect(render).toHaveBeenCalledTimes(3); // 首轮2段 + 次轮仅重渲streaming段
  });

  it("闭合表格段按 hash 缓存 inlineTokens 与 noWrapColumns，且支持 transformSettledSegment", () => {
    const registry = createFenceRegistry();
    const cloneSpy = vi.spyOn(registry, "clone");
    const transformSpy = vi.fn((seg) => seg);
    const md = "| 名称 | 金额 |\n| --- | ---: |\n| **营收** | 120.5 |\n\n后续文字";

    const pipeline = createStreamingMarkdownPipeline({
      renderMarkdown: (s) => `<p>${s}</p>`,
      extractTables: true,
      fenceRegistry: registry,
    });

    const first = pipeline.process(md, true);
    const table1 = first.find((s): s is TableStreamSegment => s.type === "table")!;
    expect(table1.derived).toBeDefined();
    expect(table1.derived!.noWrapColumns).toEqual([true, true]);
    expect(table1.derived!.headerTokens).toHaveLength(2);
    expect(table1.derived!.rowTokens).toHaveLength(1);
    expect(cloneSpy).not.toHaveBeenCalled();

    const second = pipeline.process(md + "增量", true);
    const table2 = second.find((s): s is TableStreamSegment => s.type === "table")!;
    expect(table2.derived).toBe(table1.derived);
    expect(pipeline.getStats().cacheHits).toBeGreaterThanOrEqual(1);

    const customPipeline = createStreamingMarkdownPipeline({
      renderMarkdown: (s) => `<p>${s}</p>`,
      extractTables: true,
      transformSettledSegment: transformSpy,
    });
    customPipeline.process(md, true);
    customPipeline.process(md + "!", true);
    expect(transformSpy).toHaveBeenCalledTimes(1);

    // 覆盖 maxCacheSize=0 与 fenceRegistry + fenceClassifiers 合并分支
    const noCachePipeline = createStreamingMarkdownPipeline({
      renderMarkdown: (s) => `<p>${s}</p>`,
      extractTables: true,
      maxCacheSize: 0,
      fenceRegistry: registry,
      fenceClassifiers: [{ kind: "custom", match: "custom" }],
    });
    const ncTable = noCachePipeline.process(md, true).find((s): s is TableStreamSegment => s.type === "table")!;
    expect(ncTable.derived).toBeDefined();

    const noCacheCustom = createStreamingMarkdownPipeline({
      renderMarkdown: (s) => `<p>${s}</p>`,
      extractTables: true,
      maxCacheSize: 0,
      transformSettledSegment: transformSpy,
    });
    noCacheCustom.process(md, true);
    expect(transformSpy).toHaveBeenCalledTimes(2);
    customPipeline.clearCache();
    expect(customPipeline.getStats().cacheSize).toBe(0);
  });
});
