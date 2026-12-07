// props 继承与配置：attribute:false、boolean 默认、model 三路分派、query 家族、
// skipInjection 子类、连续两层无自有 prop、bind() 查表、兄弟类 type 推断隔离、跨文件基类/mixin
import {
  CompElem,
  QueryCache,
  Template,
  bind,
  computed,
  emits,
  h,
  model,
  prop,
  query,
  queryAll,
  state,
  tag,
  watch
} from 'compelem'
import { PpBase, XBase, XMixin } from './props-base'

const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms))
const host = () => document.getElementById('host')!
async function mount(el: HTMLElement, attrs: Record<string, string> = {}) {
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  host().appendChild(el)
  await wait()
  return el as any
}

// ── A) 继承的 prop：自有的 boolean 默认 false，继承的 attribute:false 仍能从 attribute 取初值
@tag('pp-box', true)
export class PpBox extends PpBase {
  @prop({ type: Boolean }) flag = false
  @state own = 'o'

  render(): Template {
    return h`<div><span class="v">${this.label}/${this.count}/${this.flag}/${this.inner}/${this.own}</span></div>`
  }
}

// ── B) model prop + computed + query 家族
@tag('fp-box', true)
@emits('update:*')
export class FpBox extends CompElem {
  @prop({ type: Number, model: true }) value = 1
  @prop({ attribute: false }) keep = 'k'
  @prop({ type: String }) label = 'L'
  @state n = 0

  @computed get twice() {
    return this.value * 2
  }

  @query('b') boldEl!: HTMLElement
  @queryAll('i') italics!: NodeListOf<Element>
  @query('u', QueryCache.ONCE) onceEl!: HTMLElement | null

  render(): Template {
    return h`<div><span id="l">${this.label}</span><span id="v">${this.value}</span><span id="t">${this.twice}</span><span id="n">${this.n}</span><b>B</b><i>1</i><i>2</i><u>U</u></div>`
  }
}

@tag('fp-child', true)
export class FpChild extends FpBox {
  @state extra = 100

  render(): Template {
    return h`<div><span id="c">${this.label}:${this.extra}</span></div>`
  }
}

// ── C) 父端接 update:value 但故意不回写：模拟校验失败
@tag('fp-host-reject', true)
export class FpHostReject extends CompElem {
  @state got = 0

  onUpdate() {
    this.got = this.got + 1
  }

  render(): Template {
    return h`<div><span id="rgot">${this.got}</span><fp-box @update:value="${this.onUpdate}"></fp-box></div>`
  }
}

// ── D) 父端 model 双向绑定
@tag('fp-host', true)
export class FpHost extends CompElem {
  @state pv = 1

  bump() {
    this.pv = this.pv + 10
  }

  render(): Template {
    return h`<div><span id="pv">${this.pv}</span><fp-box ${model(this.pv)}></fp-box></div>`
  }
}

// ── E) 无 own render（skipInjection）：继承父视图，自有 prop/state/watch 照常注入
@tag('fp-skip', true)
export class FpSkip extends FpBox {
  @prop({ type: String }) sk = 's'
  @state skn = 0
  skMark = -1

  @watch('skn') onSk(nv: number) {
    this.skMark = nv
  }
}

// ── F) 连续两层无自有 prop：prop 定义只存在于 FpBox，不得因中间层无声明而丢表
@tag('fp-mid', true)
export class FpMid extends FpBox {
  helperTag() {
    return 'mid'
  }
}

@tag('fp-leaf', true)
export class FpLeaf extends FpMid {
  render(): Template {
    return h`<div><span id="lm">${this.label}</span><span id="vm">${this.value}</span><span id="tm">${this.twice}</span></div>`
  }
}

// ── G) bind()：Bind.ts 查 el.constructor 的 prop 表
@tag('fp-bindhost', true)
export class FpBindHost extends CompElem {
  render(): Template {
    return h`<div><fp-leaf id="lf" ${bind({ label: 'B', value: 9 })}></fp-leaf></div>`
  }
}

// ── H) 兄弟类隔离：未重声明的 key 与父类共享同一个 PropOption 对象，
// 先初始化的兄弟不得把类型推断结论泄漏给另一个
@tag('fp-sibbase', true)
export class FpSibBase extends CompElem {
  @prop x: number | string = 1
  render(): Template {
    return h`<div><span id="base">${this.x}</span></div>`
  }
}

@tag('fp-sib-a', true)
export class FpSibA extends FpSibBase {
  @prop x = 'str'
  render(): Template {
    return h`<div><span id="a">${this.x}</span></div>`
  }
}

@tag('fp-sib-b', true)
export class FpSibB extends FpSibBase {
  render(): Template {
    return h`<div><span id="b">${this.x}</span></div>`
  }
}

@tag('fp-sib-c', true)
export class FpSibC extends FpSibA {
  render(): Template {
    return h`<div><span id="c2">${this.x}</span></div>`
  }
}

// ── I) 跨文件基类 / 跨文件 mixin（super 是 CallExpression，编译器静态无从解析）
@tag('fp-xsub', true)
export class FpXSub extends XBase {
  @prop xown = 'own'
  render(): Template {
    return h`<div><span id="xo">${this.xown}</span><span id="xb3">${this.xb}</span><span id="xn3">${this.xn}</span></div>`
  }
}

@tag('fp-xmix', true)
export class FpXMix extends XMixin(XBase) {
  render(): Template {
    return h`<div><span id="xm2">${this.xm}</span><span id="xb4">${this.xb}</span></div>`
  }
}

/** 模块求值期快照：observedAttributes 在任何实例化之前就定型 */
export const ATTRS = {
  box: (FpBox as any).observedAttributes as string[],
  child: (FpChild as any).observedAttributes as string[],
  mid: (FpMid as any).observedAttributes as string[],
  leaf: (FpLeaf as any).observedAttributes as string[],
  skip: (FpSkip as any).observedAttributes as string[],
  xsub: (FpXSub as any).observedAttributes as string[]
}

const text = (el: any, sel: string) => el.shadowRoot!.querySelector(sel)?.textContent ?? null

export async function grpInheritedProps() {
  const box = await mount(document.createElement('pp-box'), { label: 'L', count: '3' })
  return { shown: box.shadowRoot.querySelector('.v')!.textContent }
}

export async function grpModel() {
  const h1 = await mount(document.createElement('fp-host'))
  const child = h1.shadowRoot.querySelector('fp-box') as any
  const state = {
    initValue: child.value,
    initPv: h1.pv,
    initTwice: text(child, '#t'),
    keepAttr: child.hasAttribute('keep')
  }
  h1.bump()
  await wait()
  const afterBump = { pv: h1.pv, value: child.value, twice: text(child, '#t') }

  const h2 = await mount(document.createElement('fp-host-reject'))
  const rejected = h2.shadowRoot.querySelector('fp-box') as any
  const before = { got: h2.got, value: rejected.value, twice: text(rejected, '#t') }

  return { state, afterBump, before }
}

export async function grpQuery() {
  const box = await mount(document.createElement('fp-box'))
  return {
    bold: box.boldEl?.tagName ?? null,
    italics: [...box.italics].map((n: Element) => n.textContent),
    once: box.onceEl?.tagName ?? null
  }
}

export async function grpSkip() {
  const s = await mount(document.createElement('fp-skip'))
  const before = { viewInherited: text(s, '#l'), sk: s.sk }
  s.skn = 5
  await wait()
  return { before, mark: s.skMark }
}

export async function grpNoOwnProps() {
  const leaf = await mount(document.createElement('fp-leaf'), { label: 'LL', value: '4' })
  const bindHost = await mount(document.createElement('fp-bindhost'))
  const lf = bindHost.shadowRoot.querySelector('#lf') as any
  return {
    leaf: { label: text(leaf, '#lm'), value: text(leaf, '#vm'), twice: text(leaf, '#tm') },
    bind: { label: text(lf, '#lm'), value: text(lf, '#vm'), twice: text(lf, '#tm') },
    midHelper: (document.querySelector('fp-leaf') as any).constructor.prototype.helperTag?.()
  }
}

export async function grpSiblings() {
  const base = await mount(document.createElement('fp-sibbase'))
  const a = await mount(document.createElement('fp-sib-a'))
  const b = await mount(document.createElement('fp-sib-b'))
  const c = await mount(document.createElement('fp-sib-c'))
  return {
    base: { v: text(base, '#base'), type: typeof base.x },
    a: { v: text(a, '#a'), type: typeof a.x },
    b: { v: text(b, '#b'), type: typeof b.x },
    c: { v: text(c, '#c2'), type: typeof c.x }
  }
}

export async function grpCrossFile() {
  const sub = await mount(document.createElement('fp-xsub'))
  const mix = await mount(document.createElement('fp-xmix'))
  return {
    sub: { own: text(sub, '#xo'), xb: text(sub, '#xb3'), xn: text(sub, '#xn3') },
    mix: { xm: text(mix, '#xm2'), xb: text(mix, '#xb4') }
  }
}

;(window as any).__props = {
  ATTRS,
  grpInheritedProps,
  grpModel,
  grpQuery,
  grpSkip,
  grpNoOwnProps,
  grpSiblings,
  grpCrossFile
}
;(window as any).__ready = true
