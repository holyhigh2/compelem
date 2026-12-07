// @resource 声明在基类、子类不重复声明：两代实例都要能用；
// 资源名撞 DOM 内建属性（title）时安装跳过 + 告警，内建属性不被劫持
import { CompElem, ResourceView, Template, h, resource, state, tag } from 'compelem'

@tag('x-res-base', true)
export class XResBase extends CompElem {
  @state touched = 0

  @resource((_self, _sig) => new Promise<number>((r) => setTimeout(() => r(7), 60)))
  rows!: ResourceView<number>

  render(): Template {
    return h`<div class="base">${this.rows.data}</div>`
  }
}

@tag('x-res-child', true)
export class XResChild extends XResBase {
  render(): Template {
    return h`<div class="child">${this.rows.data}</div>`
  }
}

// 编译期只拦 CompElem 与 Object.prototype 的成员；DOM 内建名要运行期才判得出
@tag('x-res-conflict', true)
export class XResConflict extends CompElem {
  @state touched = 0

  // 与 HTMLElement.title 的类型冲突是本用例的前提，故类型放宽到 any
  @resource((_self, _sig) => new Promise<number>((r) => setTimeout(() => r(1), 30)))
  title!: any

  render(): Template {
    return h`<div class="conflict"></div>`
  }
}

const txt = (el: any, cls: string) => el.shadowRoot?.querySelector(`.${cls}`)?.textContent?.trim()

export async function inheritProbe(order: 'child-first' | 'base-first') {
  document.body.innerHTML = '<div id="host"></div>'
  const child = document.createElement('x-res-child') as XResChild
  const base = document.createElement('x-res-base') as XResBase
  const host = document.getElementById('host')!
  if (order === 'child-first') {
    host.append(child)
    await new Promise((r) => setTimeout(r, 0))
    host.append(base)
  } else {
    host.append(base)
    await new Promise((r) => setTimeout(r, 0))
    host.append(child)
  }
  await new Promise((r) => setTimeout(r, 300))
  return {
    childData: child.rows?.data,
    baseData: base.rows?.data,
    childText: txt(child, 'child'),
    baseText: txt(base, 'base'),
    childOwnGetter: typeof Object.getOwnPropertyDescriptor(XResChild.prototype, 'rows')?.get === 'function',
    baseOwnGetter: typeof Object.getOwnPropertyDescriptor(XResBase.prototype, 'rows')?.get === 'function'
  }
}

export async function conflictProbe() {
  const warns: string[] = []
  const orig = console.warn
  console.warn = (...a: unknown[]) => {
    warns.push(a.map(String).join(' '))
    orig(...a)
  }
  document.body.innerHTML = '<div id="host"></div>'
  const host = document.getElementById('host')!
  const el = document.createElement('x-res-conflict') as any
  host.append(el)
  await new Promise((r) => setTimeout(r, 120))
  // 同类再建一个：安装是类级一次性，不应重复告警
  host.append(document.createElement('x-res-conflict'))
  await new Promise((r) => setTimeout(r, 0))
  console.warn = orig
  return {
    warns,
    ownGetter: typeof Object.getOwnPropertyDescriptor(XResConflict.prototype, 'title')?.get === 'function',
    titleType: typeof el.title,
    shadowText: el.shadowRoot?.querySelector('div')?.className
  }
}

;(window as any).__ri = { inheritProbe, conflictProbe }
;(window as any).__ready = true
