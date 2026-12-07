import { isBlank, isNil } from 'myfx'
import { CompElem } from '../CompElem'
import { CompElemHelper } from '../helpers'
import { getCssVarKey, showError } from '../utils'

/**
 * 函数值守卫（属性 / 文本 / class / style / cssVars 共用）。
 *
 * 函数（图标工厂、Template、handler）没有可用的字符串形态：`v + ''` 会把函数源码
 * 写进 DOM（形如 `icon="() => …<svg …>"`、文本里出现整段源码），既污染 DOM 又会
 * 被 CSS/选择器误命中。所有写入通道一律不序列化函数值；DEV 下每个 (node, channel)
 * 只提示一次，避免每轮 flush 刷屏。需要传函数请用属性绑定（`.prop`），那条通道不
 * 经过字符串化。
 */
const WarnedValues = new WeakMap<Node, Set<string>>()
/** DEV 下按 (node, key) 去重提示，避免每轮 flush 刷屏；生产构建整段 DCE */
function warnOnce(node: any, key: string, message: string): void {
  if (!process.env.DEV) return
  let seen = WarnedValues.get(node)
  if (!seen) WarnedValues.set(node, seen = new Set())
  if (seen.has(key)) return
  seen.add(key)
  showError(message)
}

function warnFnValue(node: any, channel: string, hint: string): void {
  warnOnce(node, 'fn:' + channel, `${channel} received a function value; function values are not rendered (${hint})`)
}

/** 属性通道：返回 true 表示「函数值，调用方应跳过写入」 */
function isFunctionAttr(node: any, attrName: string, v: any): boolean {
  if (typeof v !== 'function') return false
  warnFnValue(node, `attribute '${attrName}'`, 'bind it as a property instead')
  return true
}

//转换为字符串（null/undefined → ''，-0 → '-0'，其他类型按 JS 规则转）
//函数一律转空串：函数源码既不是文本也不是样式，任何通道都不该把 `() => …` 落到 DOM
export function t2s(v: any): string {
  if (v == null) return ''
  if (v === 0 && 1 / v < 0) return '-0'
  const type = typeof v
  if (type === 'function') return ''
  if (type === 'string') return v
  if (type === 'number' || type === 'boolean') return String(v)
  if (type === 'symbol') return v.toString()
  return v.toString ? v.toString() : Object.prototype.toString.call(v)
}

//设置节点文本内容
export function wText(node: any, v: any): void {
  const t = typeof v
  // 函数与普通对象都没有有意义的文本形态：函数输出空串（源码不进 DOM），
  // 对象保持 '[object Object]'（与 Lit 一致），两者 DEV 下各提示一次
  if (t === 'function') {
    warnFnValue(node, 'text', 'call it or pass the result')
  } else if (v !== null && t === 'object' && Object.prototype.toString.call(v) === '[object Object]') {
    warnOnce(node, 'text:object', 'text received a plain object; it renders as "[object Object]" (pass a string or one of its fields)')
  }
  const s = t2s(v)
  if (s !== node.textContent) node.textContent = s
}

//设置属性
export function wAttr(node: any, attrName: string, v: any): void {
  if (isFunctionAttr(node, attrName, v)) return
  if (v == null) {
    node.removeAttribute(attrName)
  } else {
    // 走 t2s 而不是 v + ''：symbol 拼接会抛 TypeError，nullish 也不会写成 "null" 字面量
    node.setAttribute(attrName, t2s(v))
  }
}

//设置混合模板属性点：`pre + (v + '') + post`（pre/post 是编译器切好的常量）
export function wAttrT(node: any, attrName: string, pre: string, post: string, v: any): void {
  if (isFunctionAttr(node, attrName, v)) return
  // 同上：nullish 段插值成空串（`pre + post`），不再出现 "null"/"undefined" 字样
  node.setAttribute(attrName, pre + t2s(v) + post)
}

//设置 classes 指令点
export function wClass(node: any, v: any): void {
  if (typeof v === 'function') warnFnValue(node, 'class', 'call it or pass a class string')
  node.className = t2s(v)
}

/**
 * styles 指令点
 * cssText 整写会清掉 cssVars 自定义属性 → 失效宿主镜像，故先把子组件上的
 * 缓存置为 undefined，让它按新样式重建。
 */
export function wStyle(node: any, v: any): void {
  if (typeof v === 'function') warnFnValue(node, 'style', 'call it or pass a style string')
  if (node instanceof CompElem) (node as any).__cssVarVals = undefined
  node.style.cssText = t2s(v)
}

// 设置display样式
export function wShow(node: any, v: any): void {
  node.style.display = v ? '' : 'none'
}

// toggle 属性点（`?disabled=${v}`）
export function wToggleProp(node: any, attrName: string, val: boolean): void {
  node.toggleAttribute(attrName, val)
  if (node instanceof CompElem) CompElemHelper.updatePropOne(node, attrName, val)
}

// prop 点（`.pv=${v}`）
export function wProp(comp: CompElem<any>, node: any, attrName: string, val: any): void {
  if (node instanceof CompElem) {
    CompElemHelper.updatePropOne(node, attrName, val)
  } else if (node instanceof HTMLSlotElement) {
    ; (comp as any)._updateSlot(node.getAttribute('name') || 'default', attrName, val)
  }
}

/**
 * cssVars 宿主镜像同步
 */
export function wCssVars(comp: CompElem<any>): void {
  const cssVarObj = comp.cssVars
  const keys = Object.keys(cssVarObj)
  const style = comp.style
  const prev = comp.__cssVarVals as Record<string, string> | undefined
  const next: Record<string, string> = {}
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    let v = cssVarObj[k]
    const cssVarKey = getCssVarKey(comp.constructor, k)
    if (typeof v === 'function') {
      // 函数不能作自定义属性值：`'' + v` 会把源码写进 style
      warnFnValue(comp, 'cssVars', `call it or return a string for '${k}'`)
      v = 'initial'
    } else if (isBlank(v) || isNil(v)) v = 'initial'
    else v = '' + v
    next[cssVarKey] = v
    if (prev?.[cssVarKey] === v) continue
    style.setProperty(cssVarKey, v)
  }
  if (prev !== undefined) {
    for (const oldKey in prev) {
      if (next[oldKey] === undefined) style.removeProperty(oldKey)
    }
  }
  comp.__cssVarVals = next
}
