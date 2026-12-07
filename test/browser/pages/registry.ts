// 注册表原型污染（Object.create(null)）与 @csscope 求值时的 this 绑定。
import { CompElem, Csscope, css, csscope, h, tag } from 'compelem'
import { DefinitionComponentMap, DefinitionTagMap } from '../../../src/constants'

const BASE = css`
  .x {
    color: rgb(1, 2, 3);
  }
`

/**
 * 静态 getter 里读 `this.base`：`@csscope` 求值时不绑定 target 会直接抛 TypeError。
 */
@tag('t-csscope-this', true)
export class TCsscopeThis extends CompElem {
  static base = BASE

  @csscope(Csscope.INNER)
  static get styles() {
    return [this.base]
  }

  render() {
    return h`<div class="x">x</div>`
  }
}

;(window as any).__registry = {
  tagProto: Object.getPrototypeOf(DefinitionTagMap),
  compProto: Object.getPrototypeOf(DefinitionComponentMap),
  // 原型键不能被当成「已注册的组件」
  ctorTag: DefinitionTagMap['constructor'],
  toStringComp: DefinitionComponentMap['toString'],
  protoTag: DefinitionTagMap['__proto__'],
}
;(window as any).__ready = true
