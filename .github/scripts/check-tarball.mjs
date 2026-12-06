import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [archive] = process.argv.slice(2);
if (!archive) {
  throw new Error("请指定待验证的 npm 压缩包路径");
}

const consumer = mkdtempSync(join(tmpdir(), "markdown-stream-consumer-"));
try {
  writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
  execFileSync("pnpm", ["add", "--ignore-scripts", resolve(archive)], {
    cwd: consumer,
    stdio: "inherit"
  });
  execFileSync(process.execPath, ["--input-type=module", "-"], {
    cwd: consumer,
    stdio: ["pipe", "inherit", "inherit"],
    input: `
      import assert from "node:assert/strict";
      import {
        createFenceRegistry,
        createStreamingMarkdownPipeline,
        defineCustomFence,
        remendStreamingMarkdown,
        splitStreamingMarkdown,
      } from "@tidaltolabs/markdown-stream";

      const registry = createFenceRegistry([
        defineCustomFence({ kind: "mermaid", match: "mermaid", behavior: "extract" }),
        defineCustomFence({
          kind: "metric-card",
          match: "metric-card",
          behavior: "extract",
          parse: (body) => JSON.parse(body),
        }),
      ]);

      const pipeline = createStreamingMarkdownPipeline({
        renderMarkdown: (src) => "<p>" + src + "</p>",
        fenceStrategy: "extract-matched-only",
        fenceRegistry: registry,
        extractTables: true,
      });

      const out = pipeline.process("# 标题\\n\\n\`\`\`metric-card title=\\\"核心\\\"\\n{\\\"value\\\":42}\\n\`\`\`", false);
      assert.equal(out.length, 2);
      assert.equal(out[1].type, "fence");
      assert.equal(out[1].kind, "metric-card");
      assert.deepEqual(out[1].parsed, { value: 42 });
      assert.equal(typeof remendStreamingMarkdown, "function");
      assert.equal(typeof splitStreamingMarkdown, "function");
    `
  });
  console.log("已从 npm 压缩包验证 @tidaltolabs/markdown-stream 导出、类型与自定义围栏能力");
} finally {
  rmSync(consumer, { recursive: true, force: true });
}
