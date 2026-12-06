import type { FenceInfoMeta } from "./types.js";

/**
 * 解析围栏首行去掉起始反引号/波浪线后的 info 字符串：
 * - 提取小写主语言名（首个空白分隔词）
 * - 解析剩余参数串里的 `key=value`、`key="带空格 \"转义\""`、`key='single'` 以及独立旗标 `copyable`
 */
export function parseFenceInfo(rawInfo: string): {
  lang: string;
  info: string;
  meta: FenceInfoMeta;
} {
  const info = rawInfo.trim();
  if (!info) {
    return {
      lang: "",
      info: "",
      meta: { raw: "", flags: {} },
    };
  }

  const firstSpaceIdx = info.search(/\s/u);
  const langToken = firstSpaceIdx === -1 ? info : info.slice(0, firstSpaceIdx);
  const lang = langToken.toLowerCase();
  const rawArgs = firstSpaceIdx === -1 ? "" : info.slice(firstSpaceIdx + 1).trim();

  if (!rawArgs) {
    return {
      lang,
      info,
      meta: { raw: "", flags: {} },
    };
  }

  const flags: Record<string, string | true> = {};
  let i = 0;
  const len = rawArgs.length;

  while (i < len) {
    while (i < len && /\s/u.test(rawArgs[i]!)) {
      i += 1;
    }

    let key = "";
    while (i < len && !/[\s=]/u.test(rawArgs[i]!)) {
      key += rawArgs[i];
      i += 1;
    }

    if (!key) {
      i += 1;
      continue;
    }

    if (i >= len || rawArgs[i] !== "=") {
      flags[key] = true;
      continue;
    }

    // 跳过 '='
    i += 1;
    if (i >= len) {
      flags[key] = "";
      break;
    }

    const quote = rawArgs[i];
    if (quote === '"' || quote === "'") {
      i += 1;
      let val = "";
      while (i < len) {
        const ch = rawArgs[i]!;
        if (ch === "\\" && i + 1 < len) {
          val += rawArgs[i + 1];
          i += 2;
          continue;
        }
        if (ch === quote) {
          i += 1;
          break;
        }
        val += ch;
        i += 1;
      }
      flags[key] = val;
    } else {
      let val = "";
      while (i < len && !/\s/u.test(rawArgs[i]!)) {
        val += rawArgs[i];
        i += 1;
      }
      flags[key] = val;
    }
  }

  return {
    lang,
    info,
    meta: { raw: rawArgs, flags },
  };
}
