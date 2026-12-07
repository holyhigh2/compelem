/**
 * 样式表注入点：全仓唯一写 `adoptedStyleSheets` 的地方。
 *
 * 只有 constructable stylesheets 一条路径。环境不支持时 `new CSSStyleSheet()` 直接抛
 * `Illegal constructor`（Safari < 16.4 / Firefox < 101），框架**不做降级**：要么升级
 * 浏览器，要么由宿主自己决定是否引入 polyfill。
 *
 * 三条纪律：
 * - 本模块顶层不碰 DOM / 不建表（建表只在被调用时发生）
 * - 注入入口统一为 `adoptStyleSheets`，调用方不再直接写 `adoptedStyleSheets`
 * - 合并不覆盖：target 上已有的表（预 attach 的、别处注入的）必须保留
 */

/** 由 CSS 文本建表（不触碰 DOM，纯内存对象） */
export function createSheet(text: string): CSSStyleSheet {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(text)
  return sheet
}

/** 取样式表文本（按规则序列化，与原始书写可能有格式差异）：devtools 的按文本比对用 */
export function sheetTextOf(sheet: CSSStyleSheet): string {
  try {
    return Array.from(sheet.cssRules).map(r => r.cssText).join('\n')
  } catch (e) {
    return ''
  }
}

/**
 * 把样式表并入 `target.adoptedStyleSheets`（幂等）。
 *
 * - 合并而非覆盖：`target` 原有的表全部保留（`adoptedStyleSheets` 每次赋值都是整体替换）
 * - 去重：已在其中的表跳过
 * - 一次赋值：整批算完只写一次，避免逐张赋值触发多次样式重算
 */
export function adoptStyleSheets(
  target: Document | ShadowRoot | null | undefined,
  sheets: readonly CSSStyleSheet[] | undefined
): void {
  if (!target || !sheets || sheets.length === 0) return

  const current = target.adoptedStyleSheets
  let next: CSSStyleSheet[] | undefined
  for (let i = 0; i < sheets.length; i++) {
    const sheet = sheets[i]
    if (current.indexOf(sheet) > -1) continue
    if (next === undefined) next = current.slice()
    // 批内重复也要跳过（`current` 是赋值前的旧表，查不到本批刚 push 的）
    else if (next.indexOf(sheet) > -1) continue
    next.push(sheet)
  }
  if (next !== undefined) target.adoptedStyleSheets = next
}
