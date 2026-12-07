// 函数型插槽：首屏内容经原生 <slot name> 分发，钩子按名登记，props 从 <slot> 上的绑定传入
import { CompElem, Template, h, prop, slot, state, tag } from 'compelem'

@tag('sp-child', true)
export class SpChild extends CompElem {
  @prop({ type: Number }) n = 0

  render(): Template {
    return h`<div class="c"><slot name="item"></slot><em class="own">${this.n}</em></div>`
  }
}

@tag('sp-parent', true)
export class SpParent extends CompElem {
  @state list = ['a', 'b', 'c']

  push() {
    this.list = [...this.list, 'd']
  }

  render(): Template {
    return h`<div>
      <button id="push" @click="${() => this.push()}">push</button>
      <sp-child n=${this.list.length}>${slot(() => h`<b class="s">S</b>`, 'item')}</sp-child>
    </div>`
  }
}

;(window as any).__ready = true
