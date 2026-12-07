// 跨文件基类与 mixin 工厂：编译器的 compileFile 是单文件分析，
// 跨文件基类的 @prop 只能靠子类字面量里的 Reflect.getPrototypeOf(this).__ce_static__ 在运行期取回。
import { CompElem, Constructor, Template, h, prop, state } from 'compelem'

export class XBase extends CompElem {
  @prop({ type: String }) xb = 'XB'
  @prop xn = 7
  @state xs = 0

  render(): Template {
    return h`<div><span id="xb">${this.xb}</span><span id="xn">${this.xn}</span><span id="xs">${this.xs}</span></div>`
  }
}

// ⚠️ 必须是 class 声明（class 表达式上不能写装饰器），装饰器实参里也不能用 super
export function XMixin<T extends Constructor<any>>(superClass: T) {
  class XMixin extends superClass {
    @prop({ type: String }) xm = 'XM'

    render(): Template {
      return h`<div><span id="xm">${this.xm}</span></div>`
    }
  }
  return XMixin
}

// attribute 驱动的 prop；count 是 attribute:false 的继承 prop（初值仍可从 attribute 取）
export class PpBase extends CompElem {
  @prop({ type: String }) label = 'base'
  @prop({ type: Number, attribute: false }) count = 0
  @state inner = 'i'

  render(): Template {
    return h`<div><span class="v">${this.label}/${this.count}/${this.inner}</span></div>`
  }
}
