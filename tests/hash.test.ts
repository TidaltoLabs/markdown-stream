import { describe, expect, it } from "vitest";

import { fnv1aHash } from "../src/index.js";

describe("fnv1aHash", () => {
  it("对相同输入输出确定的 8 位小写十六进制摘要，不同输入生成不同摘要", () => {
    const h1 = fnv1aHash("# 统计概览\n\n正常正文");
    const h2 = fnv1aHash("# 统计概览\n\n正常正文");
    const h3 = fnv1aHash("# 统计概览\n\n略有变化");
    expect(h1).toMatch(/^[0-9a-f]{8}$/u);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(fnv1aHash("")).toBe("811c9dc5");
  });
});
