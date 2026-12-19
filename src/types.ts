/** 分段生命周期状态：'settled' 表示已稳定闭合可缓存；'streaming' 表示仍在流式生成中 */
export type SegmentStatus = "settled" | "streaming";

/** 表格列对齐方向 */
export type TableAlign = "left" | "center" | "right";

/** 在归一化文本中的行区间（0-based，前闭后开） */
export interface LineRange {
  /** 0-based 起始行号（含） */
  startLine: number;
  /** 0-based 结束行号（不含） */
  endLine: number;
}

/** 围栏头 info 字符串解析后的结构化参数 */
export interface FenceInfoMeta {
  /** 去除主语言标识后的原始参数字符串 */
  raw: string;
  /** 解析出的键值对或布尔旗标（无值标志记为 true） */
  flags: Record<string, string | true>;
}

/** 所有分段共有的基础字段 */
export interface StreamSegmentBase {
  /** 稳定的位置主键（如 "markdown-0"、"fence-1"），供 UI 框架 key 使用 */
  key: string;
  /** 片段核心内容的 FNV-1a 32 位十六进制摘要，供 v-memo / React.memo 浅比较 */
  hash: string;
  /** 分段状态：'settled' 或 'streaming' */
  status: SegmentStatus;
  /** 归一化后的片段原始文本 */
  raw: string;
  /** 在输入原文中的 0-based 行范围 */
  range: LineRange;
}

/** 普通 Markdown 片段（流式末尾段会附加 remend 补全后的 renderSource） */
export interface MarkdownStreamSegment extends StreamSegmentBase {
  type: "markdown";
  /** 流式态经 remend 修补后的待渲染 Markdown 文本；settled 态等同 raw */
  renderSource: string;
}

/** 具名围栏片段（含内置代码块与任意自定义扩展围栏如 echarts、mermaid、kpi-card 等） */
export interface FenceStreamSegment<TData = unknown> extends StreamSegmentBase {
  type: "fence";
  /** 经分类器或自定义围栏注册表映射得到的标准分类（未命中时默认 'code'） */
  kind: string;
  /** 小写语言标识（例如 'echarts'、'mermaid'、'sql'，缺省为 ''） */
  lang: string;
  /** 围栏头完整 info 字符串（已去首尾空白） */
  info: string;
  /** 从 info 解析出的附加键值与布尔旗标元数据 */
  meta: FenceInfoMeta;
  /** 围栏体正文（不含首尾围栏分隔行） */
  body: string;
  /** 是否已在源文本检测到匹配的闭合围栏行 */
  closed: boolean;
  /** 当自定义围栏提供 parse 钩子并成功解析时附带的结构化负载 */
  parsed?: TData;
  /** 当自定义围栏 parse 抛错且 onParseError='record' 时记录的错误摘要 */
  parseError?: string;
}

/** 行级锚点分段（如 AI 对话工具回传的原位占位符 [[chart:ch_1]]） */
export interface AnchorStreamSegment extends StreamSegmentBase {
  type: "anchor";
  /** 锚点语义类型（如 'chart-ref'、'artifact-card'） */
  anchorType: string;
  /** 主目标标识 */
  targetId: string;
  /** 锚点捕获的扩展参数键值对 */
  params: Record<string, string>;
}

import type { InlineToken } from "./inline.js";

/** 闭合表格段的派生缓存（避免流式刷新期间重复行内分词与列宽计算） */
export interface CachedTableDerivedMeta {
  noWrapColumns: boolean[];
  headerTokens: InlineToken[][];
  rowTokens: InlineToken[][][];
}

/** 提取出的结构化 GFM 表格分段（供宿主组件接管排序、导出或分页） */
export interface TableStreamSegment extends StreamSegmentBase {
  type: "table";
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
  /** 当经由流式渲染管线处理且已闭合时附带的派生缓存 */
  derived?: CachedTableDerivedMeta;
}

/** 增量分块器输出的统一分段联合类型 */
export type StreamSegment =
  | MarkdownStreamSegment
  | FenceStreamSegment
  | AnchorStreamSegment
  | TableStreamSegment;

/** 围栏匹配谓词：支持精确/多语言别名、正则或上下文回调 */
export type FenceMatcher =
  | string
  | string[]
  | RegExp
  | ((lang: string, info: string, meta: FenceInfoMeta) => boolean);

/** 传递给自定义围栏 parse 钩子的上下文信息 */
export interface FenceParseContext {
  kind: string;
  lang: string;
  info: string;
  meta: FenceInfoMeta;
  closed: boolean;
  isStreaming: boolean;
}

/**
 * 具名围栏分类与扩展定义（同时支持简版 FenceClassifier 用法与带 parse 钩子的富自定义围栏）。
 * 使用者借此自由定义 `echarts`、`mermaid`、`mindmap`、`kpi-card` 或任意专有块。
 */
export interface CustomFenceDefinition<TData = unknown> {
  /** 标准语义分类名（如 'echarts'、'mermaid'、'kpi-card'） */
  kind: string;
  /** 语言/info 匹配规则 */
  match: FenceMatcher;
  /**
   * - 'extract'（默认）：作为独立 FenceStreamSegment 拆出，未闭合前标为 streaming；
   * - 'inline'：保留在普通 markdown 段内，由 markdown-it 与 markdown-block-styler 一并渲染。
   */
  behavior?: "extract" | "inline";
  /** 匹配优先级（数值越大越优先；相同优先级按注册顺序生效，默认 0） */
  priority?: number;
  /** 可选自定义结构化解析器（例如解析 YAML/JSON/DSL 为结构体透传给前端渲染组件） */
  parse?: (body: string, ctx: FenceParseContext) => TData;
  /** 是否在未闭合（status === 'streaming'）期间也提前尝试执行 parse（默认 false，仅在落定或闭合时解析） */
  parseWhileStreaming?: boolean;
  /** 当 parse 抛错时的处理策略：'record'（默认，写入 parseError 不崩溃）或 'throw' */
  onParseError?: "record" | "throw";
}

/** 向后兼容设计文档命名的分类器别名 */
export type FenceClassifier<TData = unknown> = CustomFenceDefinition<TData>;

/** 围栏注册表匹配结果 */
export interface ResolvedFenceMatch {
  definition: CustomFenceDefinition;
  behavior: "extract" | "inline";
}

/** 可插拔自定义围栏注册表接口 */
export interface FenceRegistry {
  /** 注册或按同名 kind 覆盖一条自定义围栏定义 */
  register: <TData = unknown>(definition: CustomFenceDefinition<TData>) => FenceRegistry;
  /** 批量注册多条定义 */
  registerAll: (definitions: readonly CustomFenceDefinition[]) => FenceRegistry;
  /** 按 kind 注销围栏 */
  unregister: (kind: string) => boolean;
  /** 判断是否已注册指定 kind */
  has: (kind: string) => boolean;
  /** 获取指定 kind 的定义 */
  get: (kind: string) => CustomFenceDefinition | undefined;
  /** 按匹配先后顺序返回全部已注册自定义围栏定义快照 */
  list: () => readonly CustomFenceDefinition[];
  /** 解析给定语言与 info 命中的首条自定义围栏定义 */
  resolve: (lang: string, info: string, meta: FenceInfoMeta) => ResolvedFenceMatch | null;
  /** 克隆当前注册表，便于多实例间安全派生隔离配置 */
  clone: () => FenceRegistry;
}

/** 行级锚点匹配器 */
export interface AnchorMatcher {
  anchorType: string;
  /** 整行完整匹配正则：第 1 捕获组默认作 targetId */
  pattern: RegExp;
  /** 可选流式半截前缀匹配：末行未完整闭合时暂隐防闪烁 */
  partialPattern?: RegExp;
  /** 可选自定义提取函数 */
  extract?: (match: RegExpMatchArray) => { targetId: string; params?: Record<string, string> };
}

/** 自定义尾部语法修补规则 */
export interface RemendRule {
  name: string;
  apply: (source: string) => string;
}

/** 尾部未闭合语法修补选项 */
export interface RemendOptions {
  /** 暂隐末尾未闭合的 `[文本](未闭合url` 与半截图片前缀，默认 true */
  trailingHalfLink?: boolean;
  /** 补全末行未配对的 `**` 粗体标记，默认 true */
  unclosedBold?: boolean;
  /** 补全末行未配对的非列表单 `*` 斜体标记，默认 true */
  unclosedItalic?: boolean;
  /** 补全末行未配对的 `~~` 删除线标记，默认 true */
  unclosedStrikethrough?: boolean;
  /** 补全末行未配对的非转义单反引号 `` ` ``，默认 true */
  unclosedInlineCode?: boolean;
  /** 可选补全末行未配对的行内公式 `$`（避开 `\$` 与 `$$`），默认 false */
  unclosedInlineMath?: boolean;
  /** 追加自定义尾部修补规则 */
  customRules?: RemendRule[];
}

/** 流式分块器配置项 */
export interface SplitStreamingOptions {
  /** 当前文本是否仍在流式生成中 */
  isStreaming: boolean;
  /**
   * 围栏拆出策略：
   * - 'extract-all'（默认）：所有围栏拆分为独立 FenceStreamSegment；
   * - 'extract-matched-only'：仅拆出命中已注册围栏且 behavior='extract' 的围栏，其余留在 markdown 段内。
   */
  fenceStrategy?: "extract-all" | "extract-matched-only";
  /** 直接传入围栏分类器/自定义围栏定义数组（若同时传入 fenceRegistry，二者会合并） */
  fenceClassifiers?: readonly CustomFenceDefinition[];
  /** 传入预先构建并共享的自定义围栏注册表 */
  fenceRegistry?: FenceRegistry;
  /** 注册行级锚点匹配器 */
  anchorMatchers?: readonly AnchorMatcher[];
  /** 是否提取 GFM 表格为独立 TableStreamSegment（默认 false） */
  extractTables?: boolean;
  /** 流式表格是否自动识别纯数值列为右对齐（默认 true） */
  autoAlignNumericColumns?: boolean;
  /** 自定义数值单元格判定正则 */
  numericCellPattern?: RegExp;
  /** 自定义需排除数值右对齐的表头正则（例如 ID/编码/年份） */
  idHeaderPattern?: RegExp;
  /** 尾部修补配置，设为 false 则禁用 */
  remend?: false | RemendOptions;
  /** 是否按空行拆分普通 Markdown 自然段（配合 LRU 缓存实现长文档 O(1) 流式更新，默认 false） */
  splitParagraphs?: boolean;
}

/** 经管线渲染后的 Markdown 片段 */
export interface RenderedMarkdownSegment extends MarkdownStreamSegment {
  /** 宿主提供的渲染器产出的 HTML 字符串 */
  html: string;
}

/** 有界流式渲染管线输出的最终分段类型 */
export type RenderedStreamSegment =
  | RenderedMarkdownSegment
  | FenceStreamSegment
  | AnchorStreamSegment
  | TableStreamSegment;

/** 增量渲染管线初始化配置 */
export interface StreamingPipelineOptions extends Omit<SplitStreamingOptions, "isStreaming"> {
  /** 安全的 Markdown 转 HTML 回调（例如 md.render.bind(md)） */
  renderMarkdown: (source: string) => string;
  /** 已闭合 Markdown/表格段的最大 LRU 缓存容量（默认 500，0 表示禁用缓存） */
  maxCacheSize?: number;
  /** 是否对已闭合表格段预计算并 LRU 缓存行内分词与不换行宽列（默认 true） */
  cacheTableDerived?: boolean;
  /** 可选对已闭合非 Markdown 分段执行自定义派生变换并纳入缓存 */
  transformSettledSegment?: (segment: StreamSegment) => RenderedStreamSegment;
}

/** 渲染管线运行统计信息 */
export interface PipelineStats {
  cacheSize: number;
  maxCacheSize: number;
  cacheHits: number;
  cacheMisses: number;
}

/** 有界增量流式 Markdown 渲染管线实例 */
export interface StreamingMarkdownPipeline {
  /** 对任意长度快照执行分块与增量缓存渲染 */
  process: (source: string, isStreaming: boolean) => RenderedStreamSegment[];
  /** 清空内部渲染缓存（如主题切换时调用） */
  clearCache: () => void;
  /** 返回缓存命中与容量统计 */
  getStats: () => PipelineStats;
}

/** 富流式分段解析器配置项 */
export interface RichStreamParseOptions {
  /** 当前内容是否仍在流式输出（默认 false） */
  isStreaming?: boolean;
  /** 是否将 GFM 表格提取为独立结构化分段（默认 true） */
  extractTables?: boolean;
  /** 围栏拆出策略（默认 'extract-matched-only'，普通代码块保留在 markdown 段内） */
  fenceStrategy?: "extract-all" | "extract-matched-only";
  /** 额外注册的自定义围栏分类器 */
  customFences?: readonly CustomFenceDefinition[];
  /** 额外追加的行级锚点匹配器 */
  extraAnchorMatchers?: readonly AnchorMatcher[];
  /** 尾部未闭合语法修补配置，设为 false 则禁用 */
  remend?: false | RemendOptions;
}

/** 富流式分段：普通 Markdown 文本段 */
export interface RichMarkdownSegment extends StreamSegmentBase {
  type: "markdown";
  /** 经流式修补后的待渲染 Markdown 原文 */
  renderSource: string;
}

/** 富流式分段：ECharts 图表围栏 */
export interface RichEchartsSegment extends StreamSegmentBase {
  type: "echarts";
  /** 图表围栏体源码 */
  code: string;
  /** 是否检测到闭合围栏行 */
  closed: boolean;
  /** 围栏头 info 字符串 */
  info: string;
  /** 解析出的围栏附加参数 */
  meta: FenceInfoMeta;
}

/** 富流式分段：Mermaid / mmd 结构图围栏 */
export interface RichMermaidSegment extends StreamSegmentBase {
  type: "mermaid";
  /** 结构图源码 */
  code: string;
  /** 是否检测到闭合围栏行 */
  closed: boolean;
  /** 围栏头 info 字符串 */
  info: string;
  /** 解析出的围栏附加参数 */
  meta: FenceInfoMeta;
}

/** 富流式分段：扩展自定义围栏或通用代码块 */
export interface RichCustomFenceSegment<TData = unknown> extends StreamSegmentBase {
  type: "custom_fence";
  /** 自定义围栏分类标识（未命中预设或自定义规则时为 'code'） */
  fenceKind: string;
  /** 原始小写语言标识 */
  lang: string;
  /** 围栏体正文 */
  code: string;
  /** 是否检测到闭合围栏行 */
  closed: boolean;
  /** 围栏头 info 字符串 */
  info: string;
  /** 解析出的围栏附加参数 */
  meta: FenceInfoMeta;
  /** 自定义 parse 钩子产出的结构化数据 */
  parsed?: TData;
  /** 当自定义 parse 钩子抛出异常时的错误摘要 */
  parseError?: string;
}

/** 富流式分段：结构化 GFM 表格 */
export interface RichTableSegment extends StreamSegmentBase {
  type: "table";
  headers: string[];
  alignments: TableAlign[];
  rows: string[][];
}

/** 富流式分段：原位交付物或图表引用锚点 */
export interface RichAnchorSegment extends StreamSegmentBase {
  type: "anchor";
  /** 锚点语义类型（'chart'、'artifact' 或扩展类型） */
  anchorKind: "chart" | "artifact" | (string & {});
  /** 当 anchorKind === 'artifact' 时的交付物子类型（如 'canvas'、'code_diff'） */
  artifactType?: string;
  /** 锚点引用的目标标识 */
  targetId: string;
  /** 锚点附带的键值参数 */
  params: Record<string, string>;
}

/** 框架无关的富流式分段联合类型 */
export type RichStreamSegment =
  | RichMarkdownSegment
  | RichEchartsSegment
  | RichMermaidSegment
  | RichCustomFenceSegment
  | RichTableSegment
  | RichAnchorSegment;
