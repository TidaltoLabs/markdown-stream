---
title: M01 · 初始工程化版本与自定义围栏内核
type: milestone
status: completed
updated: 2026-12-06
related:
  - "[[ROADMAP]]"
  - "[[D1-custom-fence-architecture]]"
---

# M01：@tidaltolabs/markdown-stream v0.1.0

## 复用与边界定位
- 提炼自 `big-data-project` 生产验证的增量分块与尾部语法修补逻辑，剔除 UI 框架与固定 `echarts` 硬编码；
- 与 `@tidaltolabs/markdown-block-styler` 严格正交：本包负责时间维度分片、哈希与缓存，`block-styler` 负责空间维度静态块 HTML 与自定义围栏插件渲染。

## 验收门禁
- [x] 工程骨架、TypeScript 严格配置与 Apache-2.0 / NOTICE 齐备
- [x] `src/**/*.ts` 逐文件 100% 语句/分支/函数/行覆盖率达标
- [x] `streaming-fuzz.test.ts` 随机 SSE 切片回归与类型契约校验通过
- [x] `pnpm pack` 独立消费者冒烟通过
