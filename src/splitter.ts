import { createFenceRegistry } from "./fence-registry.js";
import { fnv1aHash } from "./hash.js";
import { parseFenceInfo } from "./info-parser.js";
import { remendStreamingMarkdown } from "./remend.js";
import {
  DEFAULT_ID_HEADER_PATTERN,
  DEFAULT_NUMERIC_CELL_PATTERN,
  tryConsumeTableBlock,
} from "./table-parser.js";
import type {
  AnchorMatcher,
  AnchorStreamSegment,
  CustomFenceDefinition,
  FenceStreamSegment,
  MarkdownStreamSegment,
  SplitStreamingOptions,
  StreamSegment,
  TableStreamSegment,
} from "./types.js";

/** CommonMark 围栏开始行匹配（仅允许最多 3 个前置空格与同字符反引号或波浪线 >= 3 个） */
const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/u;

interface OpenFenceMarker {
  char: "`" | "~";
  len: number;
  info: string;
}

function matchFenceOpen(line: string): OpenFenceMarker | null {
  const m = FENCE_OPEN_RE.exec(line);
  if (!m) return null;
  const marker = m[1]!;
  const info = m[2]!;
  // CommonMark 规则：反引号围栏的 info string 不能包含额外反引号字符
  if (marker[0] === "`" && info.includes("`")) {
    return null;
  }
  return {
    char: marker[0] as "`" | "~",
    len: marker.length,
    info,
  };
}

function isFenceClose(line: string, open: OpenFenceMarker): boolean {
  const m = new RegExp(`^ {0,3}(${open.char}{${open.len},})[ \\t]*$`, "u").exec(line);
  return m !== null;
}

function buildCombinedRegistry(options: SplitStreamingOptions) {
  const hasExtras = Boolean(options.fenceClassifiers && options.fenceClassifiers.length > 0);
  if (options.fenceRegistry && !hasExtras) {
    // 无附加分类器时直接复用共享注册表，避免每帧流式分块重复 clone()
    return options.fenceRegistry;
  }
  const base = options.fenceRegistry ? options.fenceRegistry.clone() : createFenceRegistry();
  if (hasExtras) {
    base.registerAll(options.fenceClassifiers!);
  }
  return base;
}

function matchCompleteAnchor(
  trimmedLine: string,
  matchers: readonly AnchorMatcher[],
): { anchorType: string; targetId: string; params: Record<string, string> } | null {
  for (const matcher of matchers) {
    matcher.pattern.lastIndex = 0;
    const m = matcher.pattern.exec(trimmedLine);
    if (!m) continue;
    if (matcher.extract) {
      const custom = matcher.extract(m);
      return {
        anchorType: matcher.anchorType,
        targetId: custom.targetId,
        params: custom.params ?? {},
      };
    }
    return {
      anchorType: matcher.anchorType,
      targetId: m[1] ?? trimmedLine,
      params: {},
    };
  }
  return null;
}

function matchPartialAnchor(
  trimmedLine: string,
  matchers: readonly AnchorMatcher[],
): { anchorType: string } | null {
  for (const matcher of matchers) {
    if (!matcher.partialPattern) continue;
    matcher.partialPattern.lastIndex = 0;
    if (matcher.partialPattern.test(trimmedLine)) {
      return { anchorType: matcher.anchorType };
    }
  }
  return null;
}

function evaluateFencePayload(
  def: CustomFenceDefinition | undefined,
  segment: FenceStreamSegment,
  isStreaming: boolean,
): FenceStreamSegment {
  if (!def?.parse) return segment;
  const shouldParse = segment.closed || !isStreaming || Boolean(def.parseWhileStreaming);
  if (!shouldParse) return segment;

  try {
    const parsed = def.parse(segment.body, {
      kind: segment.kind,
      lang: segment.lang,
      info: segment.info,
      meta: segment.meta,
      closed: segment.closed,
      isStreaming,
    });
    return {
      ...segment,
      parsed,
    };
  } catch (error) {
    if (def.onParseError === "throw") {
      throw error;
    }
    const errText = error instanceof Error ? error.message : String(error);
    return {
      ...segment,
      parseError: errText,
    };
  }
}

/**
 * 将流式或完整 Markdown 文本确定性地拆分为分段数组：
 * - 历史已完成块（`settled`）保持稳定的位置主键与 FNV-1a 哈希；
 * - 末尾未完块在 `isStreaming === true` 时标为 `streaming` 并应用防闪烁修补；
 * - 支持自定义围栏（`echarts` / `mermaid` / 任意业务扩展）、行级锚点与表格结构提取。
 */
export function splitStreamingMarkdown(
  source: string,
  options: SplitStreamingOptions,
): StreamSegment[] {
  const normalized = source.replace(/\r\n?/gu, "\n");
  if (!normalized) return [];

  const isStreaming = options.isStreaming;
  const fenceStrategy = options.fenceStrategy ?? "extract-all";
  const registry = buildCombinedRegistry(options);
  const anchorMatchers = options.anchorMatchers ?? [];
  const extractTables = options.extractTables ?? false;
  const splitParagraphs = options.splitParagraphs ?? false;
  const autoAlignNumericColumns = options.autoAlignNumericColumns ?? true;
  const numericCellPattern = options.numericCellPattern ?? DEFAULT_NUMERIC_CELL_PATTERN;
  const idHeaderPattern = options.idHeaderPattern ?? DEFAULT_ID_HEADER_PATTERN;

  const lines = normalized.split("\n");
  const segments: StreamSegment[] = [];
  const counts = { markdown: 0, fence: 0, anchor: 0, table: 0 };

  let mdLines: string[] = [];
  let mdStartLine = 0;

  const flushMarkdown = (endLine: number, isFinal: boolean) => {
    const raw = mdLines.join("\n");
    mdLines = [];
    if (!raw.trim()) {
      mdStartLine = endLine;
      return;
    }
    const status = isStreaming && isFinal ? "streaming" : "settled";
    const renderSource =
      status === "streaming" && options.remend !== false
        ? remendStreamingMarkdown(raw, options.remend)
        : raw;
    const key = `markdown-${counts.markdown++}`;
    const seg: MarkdownStreamSegment = {
      type: "markdown",
      key,
      hash: fnv1aHash(`${key}\n${status}\n${renderSource}`),
      status,
      raw,
      renderSource,
      range: { startLine: mdStartLine, endLine },
    };
    segments.push(seg);
    mdStartLine = endLine;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    // 1. 检测围栏起始
    const fenceOpen = matchFenceOpen(line);
    if (fenceOpen) {
      const parsedInfo = parseFenceInfo(fenceOpen.info);
      const matched = registry.resolve(parsedInfo.lang, parsedInfo.info, parsedInfo.meta);
      const shouldExtract =
        fenceStrategy === "extract-all" ||
        (matched !== null && matched.behavior === "extract");

      // 寻找匹配的闭合围栏行（支持嵌套不同字符或更短反引号）
      let closeIdx = -1;
      for (let j = i + 1; j < lines.length; j += 1) {
        if (isFenceClose(lines[j]!, fenceOpen)) {
          closeIdx = j;
          break;
        }
      }

      const closed = closeIdx !== -1;
      const endLine = closed ? closeIdx + 1 : lines.length;

      if (!shouldExtract) {
        if (mdLines.length === 0) mdStartLine = i;
        mdLines.push(...lines.slice(i, endLine));
        i = endLine;
        continue;
      }

      flushMarkdown(i, false);

      const bodyLines = closed ? lines.slice(i + 1, closeIdx) : lines.slice(i + 1);
      const raw = lines.slice(i, endLine).join("\n");
      const body = bodyLines.join("\n");
      const status = isStreaming && !closed ? "streaming" : "settled";
      const kind = matched ? matched.definition.kind : "code";
      const key = `fence-${counts.fence++}`;
      const baseSeg: FenceStreamSegment = {
        type: "fence",
        key,
        hash: fnv1aHash(`${key}\n${kind}\n${status}\n${raw}`),
        status,
        raw,
        range: { startLine: i, endLine },
        kind,
        lang: parsedInfo.lang,
        info: parsedInfo.info,
        meta: parsedInfo.meta,
        body,
        closed,
      };
      segments.push(evaluateFencePayload(matched?.definition, baseSeg, isStreaming));
      i = endLine;
      mdStartLine = endLine;
      continue;
    }

    // 2. 检测行级锚点（完整匹配或流式末行半截匹配）
    if (anchorMatchers.length > 0 && trimmed) {
      const completeAnchor = matchCompleteAnchor(trimmed, anchorMatchers);
      if (completeAnchor) {
        flushMarkdown(i, false);
        const key = `anchor-${counts.anchor++}`;
        const seg: AnchorStreamSegment = {
          type: "anchor",
          key,
          hash: fnv1aHash(
            `${key}\n${completeAnchor.anchorType}\n${completeAnchor.targetId}\n${trimmed}`,
          ),
          status: "settled",
          raw: line,
          range: { startLine: i, endLine: i + 1 },
          anchorType: completeAnchor.anchorType,
          targetId: completeAnchor.targetId,
          params: completeAnchor.params,
        };
        segments.push(seg);
        i += 1;
        mdStartLine = i;
        continue;
      }

      const isLastNonEmptyLine =
        i === lines.length - 1 ||
        lines.slice(i + 1).every((tail) => tail.trim() === "");
      if (isStreaming && isLastNonEmptyLine) {
        const partialAnchor = matchPartialAnchor(trimmed, anchorMatchers);
        if (partialAnchor) {
          flushMarkdown(i, false);
          const key = `anchor-${counts.anchor++}`;
          const seg: AnchorStreamSegment = {
            type: "anchor",
            key,
            hash: fnv1aHash(`${key}\n${partialAnchor.anchorType}\nstreaming\n${trimmed}`),
            status: "streaming",
            raw: line,
            range: { startLine: i, endLine: i + 1 },
            anchorType: partialAnchor.anchorType,
            targetId: "",
            params: {},
          };
          segments.push(seg);
          i += 1;
          mdStartLine = i;
          continue;
        }
      }
    }

    // 3. 可选提取结构化 GFM 表格
    if (extractTables) {
      const table = tryConsumeTableBlock(lines, i, {
        autoAlignNumericColumns,
        numericCellPattern,
        idHeaderPattern,
      });
      if (table) {
        flushMarkdown(i, false);
        const raw = lines.slice(i, table.endLine).join("\n");
        const isAtStreamEnd = table.endLine >= lines.length;
        const status = isStreaming && isAtStreamEnd ? "streaming" : "settled";
        const key = `table-${counts.table++}`;
        const seg: TableStreamSegment = {
          type: "table",
          key,
          hash: fnv1aHash(`${key}\n${status}\n${raw}`),
          status,
          raw,
          range: { startLine: i, endLine: table.endLine },
          headers: table.headers,
          alignments: table.alignments,
          rows: table.rows,
        };
        segments.push(seg);
        i = table.endLine;
        mdStartLine = i;
        continue;
      }
    }

    // 4. 累积到当前普通 Markdown 文本段（可选按空行切分自然段）
    if (
      splitParagraphs &&
      line.trim() === "" &&
      mdLines.some((prev) => prev.trim() !== "")
    ) {
      flushMarkdown(i, false);
      mdStartLine = i + 1;
      i += 1;
      continue;
    }
    if (mdLines.length === 0) {
      mdStartLine = i;
    }
    mdLines.push(line);
    i += 1;
  }

  flushMarkdown(lines.length, true);
  return segments;
}
