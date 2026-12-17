import { createStreamingMarkdownPipeline } from "./pipeline.js";
import { parseRichStreamSegments } from "./rich-segments.js";
import type {
  CustomFenceDefinition,
  PipelineStats,
  RenderedStreamSegment,
  RichStreamSegment,
} from "./types.js";

export interface ChatStreamParserOptions {
  /** 可选 Markdown 转 HTML 渲染器（提供后额外产出带 LRU 缓存的 `renderedSegments`） */
  renderMarkdown?: (source: string) => string;
  /** 最大段落 LRU 缓存条数（默认 500） */
  maxCacheSize?: number;
  /** 自定义扩展围栏列表 */
  customFences?: readonly CustomFenceDefinition[];
}

export interface ChatStreamSnapshot {
  source: string;
  isStreaming: boolean;
  /** 语义化分段（内置 mermaid/echarts/table/anchor/markdown 自然段切分） */
  segments: RichStreamSegment[];
  /** 若传入 renderMarkdown，则包含带 LRU 缓存渲染后的 HTML 段落列表 */
  renderedSegments: RenderedStreamSegment[];
  stats: PipelineStats;
}

export interface ChatStreamParser {
  /** 追加一段 SSE 文本增量并返回最新分段快照 */
  append(delta: string): ChatStreamSnapshot;
  /** 使用完整累积文本替换当前缓冲并返回快照 */
  update(fullText: string, isStreaming?: boolean): ChatStreamSnapshot;
  /** 标记流式输出结束并返回最终稳定快照 */
  finish(): ChatStreamSnapshot;
  /** 清空文本缓冲与 LRU 缓存 */
  reset(): void;
  /** 获取最近一次缓存统计 */
  getStats(): PipelineStats;
}

/**
 * 面向聊天 UI 的一站式流式 Markdown 门面：
 * 默认启用自然段级 LRU 缓存（`splitParagraphs: true`）、表格抽取（`extractTables: true`）及官方 Agent 围栏/锚点识别。
 */
export function createChatStreamParser(options: ChatStreamParserOptions = {}): ChatStreamParser {
  const renderFn = options.renderMarkdown ?? ((src: string) => src);
  const pipeline = createStreamingMarkdownPipeline({
    renderMarkdown: renderFn,
    maxCacheSize: options.maxCacheSize ?? 500,
    splitParagraphs: true,
    extractTables: true,
    fenceStrategy: "extract-matched-only",
    ...(options.customFences ? { fenceClassifiers: options.customFences } : {}),
  });

  let buffer = "";
  let streaming = true;

  const evaluate = (text: string, isStreaming: boolean): ChatStreamSnapshot => {
    buffer = text;
    streaming = isStreaming;
    const segments = parseRichStreamSegments(buffer, {
      isStreaming: streaming,
      extractTables: true,
      fenceStrategy: "extract-matched-only",
      ...(options.customFences ? { customFences: options.customFences } : {}),
    });
    const renderedSegments = pipeline.process(buffer, streaming);
    return {
      source: buffer,
      isStreaming: streaming,
      segments,
      renderedSegments,
      stats: pipeline.getStats(),
    };
  };

  return {
    append(delta: string) {
      return evaluate(buffer + delta, true);
    },
    update(fullText: string, isStreaming = true) {
      return evaluate(fullText, isStreaming);
    },
    finish() {
      return evaluate(buffer, false);
    },
    reset() {
      buffer = "";
      streaming = true;
      pipeline.clearCache();
    },
    getStats() {
      return pipeline.getStats();
    },
  };
}
