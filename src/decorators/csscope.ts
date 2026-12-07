import { each, isArray } from "myfx";
import { CssScopeCacheMap, CssScopeGetterMap } from "../constants";
import { CssTemplate, sheetOfCssTemplate } from "../render/CssTemplate";
import { adoptStyleSheets } from "../render/style-sheet";

/**
 * 样式应用区域范围
 */
export enum Csscope {
  INNER = 'inner',//组件内样式
  HOST = 'host',//组件宿主样式
  GLOBAL = 'global'//全局样式
}
/**
 * 样式表应用区域注解
 * @param scopes 应用区域，取值见 `Csscope`（inner / host / global 可任意组合）
 *
 * 求值静态 getter 时必须显式绑定 `this = target`：`descriptor.get!()` 直接调用会让
 * getter 里的 `this` 变成 undefined（严格模式），返回 `[this.xxx, css``]` 这类
 * 依赖静态字段的写法会直接抛 TypeError。
 *
 * 样式表在这里**只建表**：GLOBAL 域立刻注入 `document`（`@csscope(GLOBAL)` 的语义就是
 * 「定义即生效」），INNER / HOST 只登记，由组件 setup / 连接时注入各自的 root。
 */
export function csscope(...scopes: string[]): any {
  return (target: any, _name: any, descriptor: PropertyDescriptor) => {
    // 登记 getter 名：devtools 只对这里出现过的 getter 求值
    let getterSet = CssScopeGetterMap.get(target)
    if (!getterSet) {
      getterSet = new Set()
      CssScopeGetterMap.set(target, getterSet)
    }
    if (typeof _name === 'string') getterSet.add(_name)

    let getterRs = descriptor.get!.call(target)
    let css = isArray(getterRs) ? getterRs : [getterRs]
    css.forEach(cs => {
      let styleSheet: CSSStyleSheet | undefined
      if (cs instanceof CssTemplate) {
        styleSheet = sheetOfCssTemplate(cs)
      } else if (cs instanceof CSSStyleSheet) {
        styleSheet = cs
      }
      if (!styleSheet) return

      if (scopes.indexOf(Csscope.GLOBAL) > -1) {
        adoptStyleSheets(document, [styleSheet])
      }

      let scopeMap = CssScopeCacheMap.get(target)
      if (!scopeMap) {
        scopeMap = new Map()
        CssScopeCacheMap.set(target, scopeMap)
      }
      each(scopes, sc => {
        if (sc === Csscope.GLOBAL) return
        let list = scopeMap!.get(sc)
        if (!list) {
          list = []
          scopeMap!.set(sc, list)
        }
        if (list.indexOf(styleSheet!) < 0) list.push(styleSheet!)
      })
    })
    return descriptor
  };
}
