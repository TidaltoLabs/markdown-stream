/**
 * 计算确定性 32 位 FNV-1a 十六进制摘要（8 字符小写），
 * 用于分段内容变化比对与渲染缓存稳健校验。
 */
export function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
