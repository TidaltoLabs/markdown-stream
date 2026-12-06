import { describe, expect, it, vi } from "vitest";

import { createStreamingMarkdownPipeline } from "../src/index.js";

describe("createStreamingMarkdownPipeline", () => {
  it("已闭合 markdown 段命中 LRU 缓存跳过重复渲染，流式段不入缓存", () => {
    const renderMarkdown = vi.fn((src: string) => `<html-out>${src}</html-out>`);
    const pipeline = createStreamingMarkdownPipeline({
      renderMarkdown,
      fenceStrategy: "extract-all",
      maxCacheSize: 2,
    });

    // 第一帧：段落 1 已落定，段落 2 处于流式态
    const frame1 = pipeline.process("段落 A\n\n```echarts\nversion: 1\n```\n\n进行中 **文本", true);
    expect(frame1).toHaveLength(3);
    expect(renderMarkdown).toHaveBeenCalledTimes(2); // 段落 A + 进行中文本
    expect(pipeline.getStats()).toEqual({
      cacheSize: 1,
      maxCacheSize: 2,
      cacheHits: 0,
      cacheMisses: 1,
    });

    // 第二帧：段落 A 与 echarts 围栏不变，只增加流式末尾内容 -> 段落 A 必须命中缓存
    const frame2 = pipeline.process("段落 A\n\n```echarts\nversion: 1\n```\n\n进行中 **文本** 已更新", true);
    expect(frame2[0]?.hash).toBe(frame1[0]?.hash);
    expect(renderMarkdown).toHaveBeenCalledTimes(3); // 仅重渲染流式末段
    expect(pipeline.getStats().cacheHits).toBe(1);

    // 写入段落 B 和段落 C 触发 maxCacheSize=2 的 LRU 淘汰（段落 A 因刚才命中，段落 C 淘汰最久未用的段落 B 或正确维持容量 2）
    pipeline.process("段落 A\n\n```mermaid\nflowchart LR\n```\n\n段落 B\n\n```code\nx\n```\n\n段落 C\n\n", false);
    expect(pipeline.getStats().cacheSize).toBe(2);

    // 重新访问已在缓存中的段刷新 LRU 次序
    pipeline.process("段落 B\n\n```code\n```\n\n段落 B", false);
    pipeline.clearCache();
    expect(pipeline.getStats()).toEqual({
      cacheSize: 0,
      maxCacheSize: 2,
      cacheHits: 0,
      cacheMisses: 0,
    });
  });

  it("支持 maxCacheSize=0 完全禁用缓存", () => {
    const renderMarkdown = vi.fn((src: string) => src);
    const pipeline = createStreamingMarkdownPipeline({
      renderMarkdown,
      maxCacheSize: 0,
    });
    pipeline.process("固定段落", false);
    pipeline.process("固定段落", false);
    expect(renderMarkdown).toHaveBeenCalledTimes(2);
    expect(pipeline.getStats()).toEqual({
      cacheSize: 0,
      maxCacheSize: 0,
      cacheHits: 0,
      cacheMisses: 2,
    });
  });
});
