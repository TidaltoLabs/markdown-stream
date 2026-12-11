import type {
  FenceRegistry,
  FenceStreamSegment,
  RenderedStreamSegment,
  RichStreamSegment,
  StreamingMarkdownPipeline,
} from "../../src/index.js";
import {
  createFenceRegistry,
  createStreamingMarkdownPipeline,
  defineCustomFence,
  parseRichStreamSegments,
  splitStreamingMarkdown,
} from "../../src/index.js";

interface MermaidPayload {
  layout: string;
  source: string;
}

const mermaidDef = defineCustomFence<MermaidPayload>({
  kind: "mermaid",
  match: "mermaid",
  behavior: "extract",
  parse: (body, ctx) => ({
    layout: typeof ctx.meta.flags["layout"] === "string" ? ctx.meta.flags["layout"] : "elk",
    source: body,
  }),
});

const reg: FenceRegistry = createFenceRegistry([mermaidDef]);
const segs = splitStreamingMarkdown("```mermaid layout=elk\nflowchart LR\n```", {
  isStreaming: false,
  fenceRegistry: reg,
});
const firstFence: FenceStreamSegment | undefined =
  segs[0]?.type === "fence" ? segs[0] : undefined;
void firstFence;

const pipe: StreamingMarkdownPipeline = createStreamingMarkdownPipeline({
  renderMarkdown: (s) => s,
  fenceRegistry: reg,
});
const rendered: RenderedStreamSegment[] = pipe.process("# Title", false);
void rendered;

const rich: RichStreamSegment[] = parseRichStreamSegments("# Title\n\n[[chart:c1]]", {
  isStreaming: false,
  extractTables: true,
});
void rich;
