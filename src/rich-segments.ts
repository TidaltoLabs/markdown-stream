import { createFenceRegistry, defineCustomFence } from "./fence-registry.js";
import { splitStreamingMarkdown } from "./splitter.js";
import type {
  AnchorMatcher,
  CustomFenceDefinition,
  RichAnchorSegment,
  RichCustomFenceSegment,
  RichStreamParseOptions,
  RichStreamSegment,
  RenderedStreamSegment,
  SplitStreamingOptions,
  StreamSegment,
} from "./types.js";

/** 默认内置的 Agent 常用可视化围栏分类器（支持 echarts 与 mermaid/mmd） */
export const DEFAULT_AGENT_FENCE_CLASSIFIERS: readonly CustomFenceDefinition[] = [
  defineCustomFence({
    kind: "echarts",
    match: "echarts",
    behavior: "extract",
  }),
  defineCustomFence({
    kind: "mermaid",
    match: ["mermaid", "mmd"],
    behavior: "extract",
  }),
];

function parseAnchorTailParams(rawTail: string | undefined): Record<string, string> {
  if (!rawTail) return {};
  const params: Record<string, string> = {};
  for (const part of rawTail.split("|")) {
    const token = part.trim();
    if (!token) continue;
    const eqIdx = token.indexOf("=");
    if (eqIdx === -1) {
      params[token] = "true";
    } else {
      const k = token.slice(0, eqIdx).trim();
      const v = token.slice(eqIdx + 1).trim();
      params[k] = v;
    }
  }
  return params;
}

/** 默认内置的 Agent 锚点匹配器（覆盖 `[[chart:<id>]]` 与 `[[artifact:<type>:<id>]]`） */
export const DEFAULT_AGENT_ANCHOR_MATCHERS: readonly AnchorMatcher[] = [
  {
    anchorType: "chart",
    pattern: /^\[\[chart:([A-Za-z0-9_-]+)\]\]$/u,
    partialPattern: /^\[\[(?:c(?:h(?:a(?:r(?:t(?::[A-Za-z0-9_-]*\]?)?)?)?)?)?)?$/u,
  },
  {
    anchorType: "artifact",
    pattern: /^\[\[artifact:([A-Za-z0-9_-]+):([A-Za-z0-9_.-]+)(?:\|([^\]]+))?\]\]$/u,
    partialPattern: /^\[\[a(?:r(?:t(?:i(?:f(?:a(?:c(?:t(?::[^\]]*\]?)?)?)?)?)?)?)?)?$/u,
    extract: (match) => {
      const tailParams = parseAnchorTailParams(match[3]);
      return {
        targetId: match[2]!,
        params: {
          ...tailParams,
          artifactType: match[1]!,
        },
      };
    },
  },
];

/**
 * 将底层 `StreamSegment` / `RenderedStreamSegment` 无损映射为强语义 `RichStreamSegment`（供 `/chat` 单趟复用）。
 */
export function mapSegmentToRich(seg: StreamSegment | RenderedStreamSegment): RichStreamSegment {
  switch (seg.type) {
    case "markdown":
      return {
        type: "markdown",
        key: seg.key,
        hash: seg.hash,
        status: seg.status,
        raw: seg.raw,
        range: seg.range,
        renderSource: seg.renderSource,
      };
    case "table":
      return {
        type: "table",
        key: seg.key,
        hash: seg.hash,
        status: seg.status,
        raw: seg.raw,
        range: seg.range,
        headers: seg.headers,
        alignments: seg.alignments,
        rows: seg.rows,
      };
    case "anchor": {
      const { artifactType, ...restParams } = seg.params;
      const out: RichAnchorSegment = {
        type: "anchor",
        key: seg.key,
        hash: seg.hash,
        status: seg.status,
        raw: seg.raw,
        range: seg.range,
        anchorKind: seg.anchorType,
        targetId: seg.targetId,
        params: restParams,
      };
      if (artifactType) {
        out.artifactType = artifactType;
      }
      return out;
    }
    case "fence": {
      if (seg.kind === "echarts") {
        return {
          type: "echarts",
          key: seg.key,
          hash: seg.hash,
          status: seg.status,
          raw: seg.raw,
          range: seg.range,
          code: seg.body,
          closed: seg.closed,
          info: seg.info,
          meta: seg.meta,
        };
      }
      if (seg.kind === "mermaid") {
        return {
          type: "mermaid",
          key: seg.key,
          hash: seg.hash,
          status: seg.status,
          raw: seg.raw,
          range: seg.range,
          code: seg.body,
          closed: seg.closed,
          info: seg.info,
          meta: seg.meta,
        };
      }
      const customOut: RichCustomFenceSegment = {
        type: "custom_fence",
        key: seg.key,
        hash: seg.hash,
        status: seg.status,
        raw: seg.raw,
        range: seg.range,
        fenceKind: seg.kind,
        lang: seg.lang,
        code: seg.body,
        closed: seg.closed,
        info: seg.info,
        meta: seg.meta,
      };
      if (seg.parsed !== undefined) {
        customOut.parsed = seg.parsed;
      }
      if (seg.parseError !== undefined) {
        customOut.parseError = seg.parseError;
      }
      return customOut;
    }
  }
}

/**
 * 框架无关的高阶流式分段解析器：
 * 自动将 Markdown 文本拆解为文本、ECharts 图表、Mermaid 结构图、结构化 GFM 表格、`chart`/`artifact` 锚点及自定义围栏数组，
 * 供 Vue / React / Svelte 等任意前端渲染器直接按 `seg.type` 映射组件。
 */
export function parseRichStreamSegments(
  source: string,
  options: RichStreamParseOptions = {},
): RichStreamSegment[] {
  const fenceRegistry = createFenceRegistry(DEFAULT_AGENT_FENCE_CLASSIFIERS);
  if (options.customFences) {
    fenceRegistry.registerAll(options.customFences);
  }
  const anchorMatchers = options.extraAnchorMatchers
    ? [...DEFAULT_AGENT_ANCHOR_MATCHERS, ...options.extraAnchorMatchers]
    : DEFAULT_AGENT_ANCHOR_MATCHERS;

  const splitOptions: SplitStreamingOptions = {
    isStreaming: options.isStreaming ?? false,
    extractTables: options.extractTables ?? true,
    fenceStrategy: options.fenceStrategy ?? "extract-matched-only",
    fenceRegistry,
    anchorMatchers,
  };
  if (options.remend !== undefined) {
    splitOptions.remend = options.remend;
  }

  return splitStreamingMarkdown(source, splitOptions).map(mapSegmentToRich);
}
