import { createFenceRegistry } from "./fence-registry.js";
import { createStreamingMarkdownPipeline } from "./pipeline.js";
import {
  DEFAULT_AGENT_ANCHOR_MATCHERS,
  DEFAULT_AGENT_FENCE_CLASSIFIERS,
  mapSegmentToRich,
} from "./rich-segments.js";
import type {
  AnchorMatcher,
  CustomFenceDefinition,
  FenceRegistry,
  PipelineStats,
  RemendOptions,
  RenderedStreamSegment,
  RichStreamSegment,
  StreamingPipelineOptions,
} from "./types.js";

export interface ChatStreamParserOptions {
  /** 可选 Markdown 转 HTML 渲染器（提供后产出带 LRU 缓存的 `renderedSegments`） */
  renderMarkdown?: (source: string) => string;
  /** 最大段落 LRU 缓存条数（默认 500） */
  maxCacheSize?: number;
  /** 是否按空行拆分自然段（默认 true） */
  splitParagraphs?: boolean;
  /** 是否提取 GFM 表格为独立段落（默认 true） */
  extractTables?: boolean;
  /** 围栏拆出策略（默认 `'extract-matched-only'`） */
  fenceStrategy?: "extract-all" | "extract-matched-only";
  /** 是否预置 `DEFAULT_AGENT_FENCE_CLASSIFIERS`（echarts/mermaid，默认 true） */
  includeDefaultFences?: boolean;
  /** 自定义扩展围栏列表 */
  customFences?: readonly CustomFenceDefinition[];
  /** 预构建的自定义围栏注册表（会与内置及 `customFences` 合并） */
  fenceRegistry?: FenceRegistry;
  /** 额外追加的锚点匹配器 */
  anchorMatchers?: readonly AnchorMatcher[];
  /** 流式表格是否自动右对齐数值列（默认 true） */
  autoAlignNumericColumns?: boolean;
  /** 自定义数值单元格判定正则 */
  numericCellPattern?: RegExp;
  /** 自定义需排除数值右对齐的表头正则 */
  idHeaderPattern?: RegExp;
  /** 尾部修补配置，设为 `false` 则禁用 */
  remend?: false | RemendOptions;
}

export interface ChatStreamSnapshot {
  source: string;
  isStreaming: boolean;
  /** 单趟分段得到的语义化片段（内置 echarts / mermaid / table / anchor / 自然段） */
  segments: RichStreamSegment[];
  /** 单趟带 LRU 缓存渲染后的片段（与 `segments` 100% 同源一致） */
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
 * - 单趟分段 + LRU 缓存渲染（彻底消除重复全量扫描，并保证 `segments` 与 `renderedSegments` 100% 同源）；
 * - 默认启用自然段拆分、`extractTables` 与官方 `DEFAULT_AGENT_FENCE_CLASSIFIERS` / `DEFAULT_AGENT_ANCHOR_MATCHERS`。
 */
export function createChatStreamParser(options: ChatStreamParserOptions = {}): ChatStreamParser {
  const renderFn = options.renderMarkdown ?? ((src: string) => src);
  // 优先级：默认内置围栏 < 外部 fenceRegistry < customFences，避免默认分类器反向覆盖宿主定制定义
  const registry = createFenceRegistry();
  if (options.includeDefaultFences !== false) {
    registry.registerAll(DEFAULT_AGENT_FENCE_CLASSIFIERS);
  }
  if (options.fenceRegistry) {
    registry.registerAll(options.fenceRegistry.list());
  }
  if (options.customFences) {
    registry.registerAll(options.customFences);
  }

  const pipelineOptions: StreamingPipelineOptions = {
    renderMarkdown: renderFn,
    maxCacheSize: options.maxCacheSize ?? 500,
    splitParagraphs: options.splitParagraphs ?? true,
    extractTables: options.extractTables ?? true,
    fenceStrategy: options.fenceStrategy ?? "extract-matched-only",
    fenceRegistry: registry,
    anchorMatchers: options.anchorMatchers
      ? [...DEFAULT_AGENT_ANCHOR_MATCHERS, ...options.anchorMatchers]
      : DEFAULT_AGENT_ANCHOR_MATCHERS,
    ...(options.autoAlignNumericColumns !== undefined
      ? { autoAlignNumericColumns: options.autoAlignNumericColumns }
      : {}),
    ...(options.numericCellPattern !== undefined
      ? { numericCellPattern: options.numericCellPattern }
      : {}),
    ...(options.idHeaderPattern !== undefined
      ? { idHeaderPattern: options.idHeaderPattern }
      : {}),
    ...(options.remend !== undefined ? { remend: options.remend } : {}),
  };

  const pipeline = createStreamingMarkdownPipeline(pipelineOptions);

  let buffer = "";
  let streaming = true;

  const evaluate = (text: string, isStreaming: boolean): ChatStreamSnapshot => {
    buffer = text;
    streaming = isStreaming;
    const renderedSegments = pipeline.process(buffer, streaming);
    const segments = renderedSegments.map(mapSegmentToRich);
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
