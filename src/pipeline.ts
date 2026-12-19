import { computeNoWrapColumns, parseInlineTokens } from "./inline.js";
import { splitStreamingMarkdown } from "./splitter.js";
import type {
  CachedTableDerivedMeta,
  PipelineStats,
  RenderedMarkdownSegment,
  RenderedStreamSegment,
  StreamingMarkdownPipeline,
  StreamingPipelineOptions,
  TableStreamSegment,
} from "./types.js";

const DEFAULT_MAX_CACHE_SIZE = 500;

function computeTableDerived(seg: TableStreamSegment): CachedTableDerivedMeta {
  return {
    noWrapColumns: computeNoWrapColumns(seg.headers, seg.rows, {
      alignments: seg.alignments,
    }),
    headerTokens: seg.headers.map((header) => parseInlineTokens(header)),
    rowTokens: seg.rows.map((row) => row.map((cell) => parseInlineTokens(cell))),
  };
}

/**
 * 构建带 LRU 有界渲染缓存的流式 Markdown 处理管线：
 * - 默认保持 `splitParagraphs: false`（与旧版本 100% 向后兼容；长文档流式聊天场景请显式传入 `splitParagraphs: true`）；
 * - 仅缓存已闭合（`status === 'settled'`）的 Markdown HTML、表格派生元信息（`inlineTokens` / `noWrapColumns`）与可选 `transformSettledSegment` 结果；
 * - 末尾 `status === 'streaming'` 段直接实时渲染而不写缓存，防止流式碎片瞬间挤满缓存。
 */
export function createStreamingMarkdownPipeline(
  options: StreamingPipelineOptions,
): StreamingMarkdownPipeline {
  const maxCacheSize = Math.max(0, Math.floor(options.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE));
  const splitParagraphs = options.splitParagraphs ?? false;
  const cacheTableDerived = options.cacheTableDerived ?? true;
  const htmlCache = new Map<string, string>();
  const tableDerivedCache = new Map<string, CachedTableDerivedMeta>();
  const customSegmentCache = new Map<string, RenderedStreamSegment>();
  let cacheHits = 0;
  let cacheMisses = 0;

  const readLru = <T>(store: Map<string, T>, key: string): T | undefined => {
    const hit = store.get(key);
    if (hit === undefined) return undefined;
    store.delete(key);
    store.set(key, hit);
    return hit;
  };

  const writeLru = <T>(store: Map<string, T>, key: string, value: T): void => {
    if (store.size >= maxCacheSize) {
      store.delete(store.keys().next().value!);
    }
    store.set(key, value);
  };

  return {
    process(source: string, isStreaming: boolean): RenderedStreamSegment[] {
      const splitOptions = { ...options, splitParagraphs, isStreaming };
      const rawSegments = splitStreamingMarkdown(source, splitOptions);

      return rawSegments.map((seg): RenderedStreamSegment => {
        if (seg.type !== "markdown") {
          let currentSeg = seg;
          if (seg.type === "table" && seg.status === "settled" && cacheTableDerived) {
            const tableKey = `${seg.hash}:${seg.raw}`;
            if (maxCacheSize > 0) {
              const cached = readLru(tableDerivedCache, tableKey);
              if (cached !== undefined) {
                cacheHits += 1;
                currentSeg = { ...seg, derived: cached };
              } else {
                cacheMisses += 1;
                const derived = computeTableDerived(seg);
                writeLru(tableDerivedCache, tableKey, derived);
                currentSeg = { ...seg, derived };
              }
            } else {
              cacheMisses += 1;
              currentSeg = { ...seg, derived: computeTableDerived(seg) };
            }
          }

          if (currentSeg.status === "settled" && options.transformSettledSegment) {
            const customKey = `${currentSeg.type}:${currentSeg.hash}:${currentSeg.raw}`;
            if (maxCacheSize > 0) {
              const cached = readLru(customSegmentCache, customKey);
              if (cached !== undefined) {
                cacheHits += 1;
                // 保留当前段的唯一 key 与位置元信息，防止同内容重复段键冲突
                return { ...cached, key: currentSeg.key, range: currentSeg.range };
              }
              cacheMisses += 1;
              const transformed = options.transformSettledSegment(currentSeg);
              writeLru(customSegmentCache, customKey, transformed);
              return transformed;
            }
            cacheMisses += 1;
            return options.transformSettledSegment(currentSeg);
          }

          return currentSeg;
        }

        if (seg.status === "streaming") {
          const rendered: RenderedMarkdownSegment = {
            ...seg,
            html: options.renderMarkdown(seg.renderSource),
          };
          return rendered;
        }

        if (maxCacheSize > 0) {
          const cachedHtml = readLru(htmlCache, seg.raw);
          if (cachedHtml !== undefined) {
            cacheHits += 1;
            return { ...seg, html: cachedHtml };
          }
          cacheMisses += 1;
          const html = options.renderMarkdown(seg.renderSource);
          writeLru(htmlCache, seg.raw, html);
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
      htmlCache.clear();
      tableDerivedCache.clear();
      customSegmentCache.clear();
      cacheHits = 0;
      cacheMisses = 0;
    },

    getStats(): PipelineStats {
      return {
        cacheSize: htmlCache.size + tableDerivedCache.size + customSegmentCache.size,
        maxCacheSize,
        cacheHits,
        cacheMisses,
      };
    },
  };
}
