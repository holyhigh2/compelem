import { CssStyleSheetCacheMap } from "../constants";
import { createSheet } from "./style-sheet";

/**
 * Css模板
 * @author holyhigh2
 */
export class CssTemplate {
    strings: TemplateStringsArray;
    vars: Array<any>;
    cssText: string | undefined;
    constructor(strings: TemplateStringsArray, vars: Array<any>) {
        this.strings = strings
        this.vars = vars
    }
    getCssText() {
        // 用 `!== undefined` 判缓存：空模板（`css\`\``）的文本是空串，
        // falsy 判断会让它每次都重算
        if (this.cssText !== undefined) return this.cssText
        let cssText = ''
        let l = this.strings.length - 1;
        for (let i = 0; i <= l; i++) {
            const str = this.strings[i];
            let val = this.vars[i] ?? ''
            if (val instanceof CssTemplate) {
                val = val.getCssText()
            } else if (typeof val === 'function') {
                // 函数值不能字符串化：调用它的结果才是插值（与 t2s 的「函数值不落 DOM」同口径）
                val = ''
            }
            cssText = cssText + str + val;
        }
        this.cssText = cssText
        return cssText
    }
    get dynamic() {
        return this.vars.length > 0
    }
}

/**
 * CssTemplate → 样式表。
 *
 * 静态模板按 `strings` 共享一张表，多个组件、多个 shadow root 复用，不随实例数增长；
 * `css` 标签与 `?tmpl` 导入的静态模板走这条路径。
 *
 * 返回真正可共享的 `CSSStyleSheet`（不产生 `<style>` 节点）。运行环境需要支持
 * constructable stylesheets；不支持时应当直接失败，不做降级。
 */
export function sheetOfCssTemplate(tmpl: CssTemplate): CSSStyleSheet {
    if (tmpl.dynamic) {
        return createSheet(tmpl.getCssText())
    }
    let sheet = CssStyleSheetCacheMap.get(tmpl.strings)
    if (sheet) return sheet
    sheet = createSheet(tmpl.getCssText())
    CssStyleSheetCacheMap.set(tmpl.strings, sheet)
    return sheet
}
