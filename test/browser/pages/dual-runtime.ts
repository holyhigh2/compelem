/**
 * 单实例契约页：把 `src/runtime-identity.ts` 以 **两个独立模块实例**
 * 加载进同一个浏览器 realm，复现「宿主里两份 compelem」的形态。
 *
 * 两条 import 靠 `?dup=` 查询串区分——Vite dev 以「URL+query」为模块键，
 * 同一文件的两个 query 变体是两个互不相干的实例（各自的模块级 `ownToken`）。
 * 每个实例各调一次 `registerRuntime()`，等价于两个运行时副本在宿主里各自完成入口登记。
 *
 * 若查询串机制失效、两条 import 落到同一实例，`registerRuntime` 会返回
 * `[false, false]` 且计数缺失——spec 会红，不存在静默假绿。
 *
 * `?dup=` 说明符由 Vite 解析（tsconfig 已排除 spec，但本文件在 typecheck 范围内），
 * tsc 无法解析带 query 的路径，用 @ts-ignore 跳过。
 */
// @ts-ignore vite 改写该说明符为两个模块 URL
const a = await import('../../../src/runtime-identity.ts?dup=1')
// @ts-ignore 同上
const b = await import('../../../src/runtime-identity.ts?dup=2')

const first = a.registerRuntime()
const second = b.registerRuntime()

;(window as any).__dupe = {
  first,
  second,
  duplicates: (globalThis as any).__COMPELEM_ECOSYSTEM__?.duplicates ?? null
}
;(window as any).__ready = true
