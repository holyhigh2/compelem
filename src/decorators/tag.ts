import { CompElem } from "../CompElem";
import { DefinitionComponentMap, DefinitionTagMap, TagShadowOptionsMap } from "../constants";
import type { ShadowInit } from "../types";

/**
 * `@tag` 的选项对象
 */
export interface TagOptions {
  /** 立即 `customElements.define`，等价旧签名 `tag(name, true)` */
  immediate?: boolean
  /**
   * `attachShadow()` 的选项：`mode` / `delegatesFocus` / `slotAssignment` /
   * `serializable` / `clonable` 等。缺省 `{ mode: 'open' }`。
   *
   * - `delegatesFocus: true`：点击宿主非可聚焦区域时把焦点交给内部第一个可聚焦元素
   * - `mode: 'closed'`：`element.shadowRoot` 恒为 null，框架内部持有 root，事件委托、
   *   `@query` 与插槽照常工作；外部拿不到 root（这是 closed 的定义）
   * - `slotAssignment: 'manual'`：**与函数型插槽（`slot(cbk)`）互斥**，
   *   manual 模式下浏览器不自动分配，框架没有 `slot.assign()` 调用点
   */
  shadow?: ShadowInit
}

/**
 * class装饰器：注册自定义元素，可选立即 define
 *
 * ```ts
 * @tag('x-foo')                                  // 默认 open shadow
 * @tag('x-foo', true)                            // 立即 define（旧签名，保持兼容）
 * @tag('x-foo', { immediate: true, shadow: { delegatesFocus: true } })
 * ```
 *
 * @param name 自定义元素名
 * @param options 旧签名为布尔 `immediate`；新签名为 `TagOptions`
 */
export function tag(name: string, options?: boolean | TagOptions) {
  const immediate = options === true || (typeof options === 'object' && options !== null && options.immediate === true)
  const shadow = typeof options === 'object' && options !== null ? options.shadow : undefined
  return (target: typeof CompElem<any>) => {
    if (target) {
      DefinitionTagMap[target.name] = name
      DefinitionComponentMap[name] = target
      // 按构造器登记：`defineComponents()` 延迟注册时 setup 仍读得到
      if (shadow) TagShadowOptionsMap.set(target, shadow)
      if (immediate) {
        if (!customElements.get(name)) customElements.define(name, target)
      }
    }
  }
}
