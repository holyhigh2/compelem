// 函数值不得落成 DOM：prop 反射 / slot props（初值 + 更新）/ 文本 / class / style / cssVars 通道
import { CompElem, h, prop, tag } from 'compelem'
import { wClass, wStyle } from '../../../src/render/write'

const ICON = () => 'svg-icon'

/** 子组件：确认函数值仍能通过 .prop 抵达组件 */
@tag('fnattr-child', true)
export class FnattrChild extends CompElem {
  @prop({ type: [String, Function] as any }) icon: any = ''
  render() {
    return h`<span class="ic">${typeof this.icon === 'function' ? 'fn' : String(this.icon)}</span>`
  }
}

/** 更新路径：prop 先为字符串，测试中改成函数 */
@tag('fnattr-probe', true)
export class FnattrProbe extends CompElem {
  @prop({ type: [String, Function] as any }) icon: any = 'a'
  render() {
    return h`<div class="s"><slot name="body" .icon="${this.icon}"></slot></div>
      <fnattr-child .icon="${this.icon}"></fnattr-child>
      <div class="tpl" data-fn="${this.icon}"></div>`
  }
}

/** 初值路径：插槽 props 一开始就是函数（走 #applySlotProps） */
@tag('fnattr-initial', true)
export class FnattrInitial extends CompElem {
  render() {
    return h`<div class="s"><slot name="body" .icon="${ICON}"></slot></div>`
  }
}

/** 文本 / class / style / cssVars 通道：函数值不落 DOM */
const CHAN_FN = () => 'chan-fn'
@tag('fnattr-chan', true)
export class FnattrChan extends CompElem {
  fn = CHAN_FN
  get cssVars() {
    return { probeVar: this.fn } as any
  }
  mounted() {
    const root = this.shadowRoot as ShadowRoot
    const el = root.querySelector('[data-direct]')
    wClass(el as any, this.fn)
    wStyle(el as any, this.fn)
  }
  render() {
    return h`<p class="txt">${this.fn}</p><i data-direct>d</i>`
  }
}

;(window as any).__ready = true
