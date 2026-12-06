import type {
  CustomFenceDefinition,
  FenceInfoMeta,
  FenceMatcher,
  FenceRegistry,
  ResolvedFenceMatch,
} from "./types.js";

/**
 * 类型安全的自定义围栏声明辅助函数，帮助宿主在 TS 中推导出 `parse` 负载类型 `TData`。
 */
export function defineCustomFence<TData = unknown>(
  definition: CustomFenceDefinition<TData>,
): CustomFenceDefinition<TData> {
  return definition;
}

function matchesFence(
  matcher: FenceMatcher,
  lang: string,
  info: string,
  meta: FenceInfoMeta,
): boolean {
  if (typeof matcher === "string") {
    return lang === matcher.trim().toLowerCase();
  }
  if (Array.isArray(matcher)) {
    return matcher.some((item) => lang === item.trim().toLowerCase());
  }
  if (matcher instanceof RegExp) {
    matcher.lastIndex = 0;
    return matcher.test(lang);
  }
  return matcher(lang, info, meta);
}

interface InternalEntry {
  order: number;
  definition: CustomFenceDefinition;
}

/**
 * 创建可扩展的自定义围栏注册表。
 * 匹配规则按 `priority` 降序排序（数值高者优先），同优先级按注册先后顺延；
 * 允许随时动态注册新围栏（例如 mermaid / echarts / 业务卡片）或覆盖同名 kind。
 */
export function createFenceRegistry(
  initial: readonly CustomFenceDefinition[] = [],
): FenceRegistry {
  const entries = new Map<string, InternalEntry>();
  let sequence = 0;

  const sortedEntries = (): InternalEntry[] =>
    [...entries.values()].sort((a, b) => {
      const pa = a.definition.priority ?? 0;
      const pb = b.definition.priority ?? 0;
      if (pb !== pa) return pb - pa;
      return a.order - b.order;
    });

  const registry: FenceRegistry = {
    register<TData = unknown>(definition: CustomFenceDefinition<TData>): FenceRegistry {
      const normalizedKind = definition.kind.trim();
      if (!normalizedKind) {
        throw new Error("自定义围栏的 kind 不能为空");
      }
      const existing = entries.get(normalizedKind);
      entries.set(normalizedKind, {
        order: existing ? existing.order : sequence++,
        definition: { ...definition, kind: normalizedKind } as CustomFenceDefinition,
      });
      return registry;
    },

    registerAll(definitions: readonly CustomFenceDefinition[]): FenceRegistry {
      for (const def of definitions) {
        registry.register(def);
      }
      return registry;
    },

    unregister(kind: string): boolean {
      return entries.delete(kind.trim());
    },

    has(kind: string): boolean {
      return entries.has(kind.trim());
    },

    get(kind: string): CustomFenceDefinition | undefined {
      return entries.get(kind.trim())?.definition;
    },

    list(): readonly CustomFenceDefinition[] {
      return sortedEntries().map((item) => item.definition);
    },

    resolve(lang: string, info: string, meta: FenceInfoMeta): ResolvedFenceMatch | null {
      for (const entry of sortedEntries()) {
        if (matchesFence(entry.definition.match, lang, info, meta)) {
          return {
            definition: entry.definition,
            behavior: entry.definition.behavior ?? "extract",
          };
        }
      }
      return null;
    },

    clone(): FenceRegistry {
      return createFenceRegistry(registry.list());
    },
  };

  registry.registerAll(initial);
  return registry;
}
