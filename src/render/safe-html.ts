/**
 * `innerHTML` 的唯一写入入口（Trusted Types 收敛点）。
 *
 * 为什么必须收敛：`require-trusted-types-for 'script'` 下 `el.innerHTML = string`
 * 一律抛 TypeError —— 影响的不是 `html()` 一个指令，而是**所有组件的首屏建树**
 * （编译产物的 innerHTML 快路径）。宿主启用该 CSP 时只需在 `trusted-types`
 * 指令里放行 `compelem` 这个策略名，不必改组件代码。
 *
 * 纪律：策略**惰性创建**（不在模块顶层 `createPolicy`，否则整包不可摇除），
 * 且创建失败只告警不抛错 —— 环境没有 TT 策略（浏览器不支持 / 未启用 CSP）时
 * 仍按裸字符串写入。
 */

interface HtmlPolicy {
  createHTML(html: string): any
}

let policy: HtmlPolicy | undefined
let policyResolved = false
let warned = false

/** 取（或惰性创建）名为 `compelem` 的 Trusted Types 策略 */
function htmlPolicy(): HtmlPolicy | undefined {
  if (policyResolved) return policy
  policyResolved = true
  try {
    const tt = (globalThis as any).trustedTypes
    if (tt && typeof tt.createPolicy === 'function') {
      policy = tt.createPolicy('compelem', { createHTML: (s: string) => s }) as HtmlPolicy
    }
  } catch (e) {
    // 宿主用 `trusted-types` 白名单限定了可创建的策略名，且未包含 `compelem`
    policy = undefined
    if (process.env.DEV && !warned) {
      warned = true
      console.warn(
        `[compelem] Trusted Types policy "compelem" could not be created; ` +
        `add it to the CSP "trusted-types" directive (e.g. trusted-types compelem). ` +
        `Until then innerHTML writes will be rejected by require-trusted-types-for.`
      )
    }
  }
  return policy
}

/**
 * 写入原始 HTML。
 *
 * @param el 目标元素（或 `<template>`；template 的 innerHTML 同样是 TT 汇聚点）
 * @param html HTML 字符串（**不做转义**，调用方负责可信度）
 */
export function setHTML(el: Element, html: string): void {
  const p = htmlPolicy()
  ;(el as any).innerHTML = p ? p.createHTML(html) : html
}
