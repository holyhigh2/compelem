import { each, flatMap, isString } from "myfx"
import { CssScopeCacheMap } from "./constants"
import { Csscope } from "./decorators/csscope"
import { CssTemplate, sheetOfCssTemplate } from "./render/CssTemplate"
import { createSheet } from "./render/style-sheet"
import type { DefaultProps } from "./types"

//全局/组件默认属性
let DefaultCss: CSSStyleSheet[] = []
let DefaultComponentProps: Record<string, Record<string, any>> = {}

/**
 * 设置全局/组件默认属性
 *
 * 组件默认 props 的键必须是**含连字符的小写 tag 名**；`css` / `global` 为保留键。
 */
export function setDefaults(options: DefaultProps) {
  if (options.css !== undefined) {
    DefaultCss = flatMap<CssTemplate | string | CSSStyleSheet, CSSStyleSheet>(options.css, c => {
      if (c instanceof CssTemplate) {
        return sheetOfCssTemplate(c)
      } else if (isString(c)) {
        return createSheet(c)
      } else if (c instanceof CSSStyleSheet) {
        return c
      }
      return []
    })
  }

  each(options, (v, k) => {
    if (k === 'css' || k === 'global') return
    if (k.includes('-')) {
      DefaultComponentProps[k] = v as Record<string, any>
      return
    }
    // 静默丢弃最坑：写错键名（`MyButton` / `button`）时默认 props 一声不响地不生效
    if (process.env.DEV) {
      console.warn(`[compelem] setDefaults: "${k}" is not a custom-element tag name, ignored (must be lowercase and contain a hyphen, e.g. "x-button")`)
    }
  })

  BaseSheetsCacheMap = new WeakMap()
}

let BaseSheetsCacheMap: WeakMap<Function, CSSStyleSheet[]> = new WeakMap()
export function getBaseSheets(ctor: Function): CSSStyleSheet[] {
  let sheets = BaseSheetsCacheMap.get(ctor)
  if (!sheets) {
    sheets = [...getDefaultCss(), ...(CssScopeCacheMap.get(ctor)?.get(Csscope.INNER) ?? [])]
    BaseSheetsCacheMap.set(ctor, sheets)
  }
  return sheets
}

export const getDefaultCss = (): CSSStyleSheet[] => DefaultCss
export const getDefaultComponentProps = (tag: string): Record<string, any> | undefined => DefaultComponentProps[tag]
