// 上下文（provide / inject）的浏览器用例页
// 1) 子组件读到父组件 provide 的值，父组件更新后自动重渲染
// 2) 插槽内容看到的是「渲染 owner（外层父组件）」的值，不是 DOM 父组件（slot host）的值
import { CompElem, createContextKey, h, state, tag } from 'compelem'

const THEME = createContextKey('theme')

/** 叶子：只读注入值 */
@tag('ctx-leaf', true)
export class CtxLeaf extends CompElem {
  theme = this.inject(THEME, 'fallback')
  render() {
    return h`<b class="${this.constructor.name}-t">${this.theme.value}</b>`
  }
}

/** 插槽宿主：自己也 provide 一份，用来验证「渲染 owner 优先」 */
@tag('ctx-slot-host', true)
export class CtxSlotHost extends CompElem {
  propsReady() {
    this.provide(THEME, 'from-slot-host')
  }
  render() {
    return h`<div class="host"><slot></slot></div>`
  }
}

/** 父组件：provide 主题 + 切换按钮 */
@tag('ctx-parent', true)
export class CtxParent extends CompElem {
  @state theme = 'light'
  propsReady() {
    this.provide(THEME, this.theme)
  }
  flip() {
    this.theme = this.theme === 'light' ? 'dark' : 'light'
    this.provide(THEME, this.theme)
  }
  render() {
    return h`<div>
      <ctx-leaf id="leaf"></ctx-leaf>
      <ctx-slot-host id="host">
        <ctx-leaf id="slotted"></ctx-leaf>
      </ctx-slot-host>
      <button id="flip" @click="${this.flip}">flip</button>
    </div>`
  }
}

;(window as any).__ready = true
