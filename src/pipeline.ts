import { splitStreamingMarkdown } from "./splitter.js";
import type {
  PipelineStats,
  RenderedMarkdownSegment,
  RenderedStreamSegment,
  StreamingMarkdownPipeline,
  StreamingPipelineOptions,
} from "./types.js";

const DEFAULT_MAX_CACHE_SIZE = 500;

/**
 * 构建带 LRU 有界渲染缓存的流式 Markdown 处理管线：
 * - 仅缓存已闭合（`status === 'settled'`）的 Markdown 段落 HTML，避免长流式回答引发 O(n^2) 重复解析；
 * - 末尾 `status === 'streaming'` 段直接实时渲染而不写缓存，防止流式碎片瞬间挤满缓存。
 */
export function createStreamingMarkdownPipeline(
  options: StreamingPipelineOptions,
): StreamingMarkdownPipeline {
  const maxCacheSize = Math.max(0, Math.floor(options.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE));
  const cache = new Map<string, string>();
  let cacheHits = 0;
  let cacheMisses = 0;

  const readCache = (rawKey: string): string | undefined => {
    const hit = cache.get(rawKey);
    if (hit === undefined) return undefined;
    // 刷新 LRU 访问序
    cache.delete(rawKey);
    cache.set(rawKey, hit);
    return hit;
  };

  const writeCache = (rawKey: string, html: string): void => {
    if (cache.size >= maxCacheSize) {
      cache.delete(cache.keys().next().value!);
    }
    cache.set(rawKey, html);
  };

  return {
    process(source: string, isStreaming: boolean): RenderedStreamSegment[] {
      const splitOptions = { ...options, isStreaming };
      const rawSegments = splitStreamingMarkdown(source, splitOptions);

      return rawSegments.map((seg): RenderedStreamSegment => {
        if (seg.type !== "markdown") {
          return seg;
        }

        if (seg.status === "streaming") {
          const rendered: RenderedMarkdownSegment = {
            ...seg,
            html: options.renderMarkdown(seg.renderSource),
          };
          return rendered;
        }

        if (maxCacheSize > 0) {
          const cachedHtml = readCache(seg.raw);
          if (cachedHtml !== undefined) {
            cacheHits += 1;
            return { ...seg, html: cachedHtml };
          }
          cacheMisses += 1;
          const html = options.renderMarkdown(seg.renderSource);
          writeCache(seg.raw, html);
          return { ...seg, html };
        }

        cacheMisses += 1;
        return {
          ...seg,
          html: options.renderMarkdown(seg.renderSource),
        };
      });
    },

    clearCache(): void {
      cache.clear();
      cacheHits = 0;
      cacheMisses = 0;
    },

    getStats(): PipelineStats {
      return {
        cacheSize: cache.size,
        maxCacheSize,
        cacheHits,
        cacheMisses,
      };
    },
  };
}
