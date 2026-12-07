// 回归集合：插槽替换销毁、mutate 槽路由、组件默认 props、空属性转换、
// setup 抛错重试、首屏 slotChange、混合模板 attr/文本、watch source 实参
import { CompElem, Template, h, prop, setDefaults, slot, state, tag, watch } from 'compelem'

const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms))
const host = () => document.getElementById('host')!
async function mount(el: HTMLElement) {
  host().appendChild(el)
  await wait(90)
  return el as any
}

// 组件级默认 props：必须在元素创建前登记
setDefaults({ css: [], 'r4-cfg': { label: 'from-defaults' } })

let leafDestroyed = 0

// A) 函数型插槽内容被替换时，无更新点覆盖的静态嵌套组件必须销毁
// （替换由子组件的 slot prop 变动触发：`.n` → wProp → _updateSlot → view.run()）
@tag('r4-leaf', true)
class R4Leaf extends CompElem {
  destroyed() { leafDestroyed++ }
  render(): Template { return h`<i>leaf</i>` }
}

@tag('r4-child', true)
class R4Child extends CompElem {
  @state m = 0
  setM(v: number) { this.m = v }
  render(): Template { return h`<div><slot .n="${this.m}"></slot></div>` }
}

@tag('r4-parent', true)
class R4Parent extends CompElem {
  render(): Template {
    return h`<r4-child>${slot((ctx: any) => h`<section><r4-leaf></r4-leaf><b>${ctx?.n}</b></section>`)}</r4-child>`
  }
}

// B) 单绑定约定：多类型观测写组合修饰符，同一 handler 进多个槽，
// 运行期按记录去重；具体槽只收浅层，tree 槽全收（深层只进 tree）
@tag('r4-mut', true)
class R4Mut extends CompElem {
  attrN = 0
  childN = 0
  treeN = 0
  render(): Template {
    return h`<div id="m" @mutate.tree.attr.child="${(d: any) => {
      this.treeN++
      if (d.deep) return
      if (d.type === 'attr') this.attrN++
      else if (d.type === 'child') this.childN++
    }}"><span id="s">x</span></div>`
  }
}

// B2) .char 单独注册：characterData 变动发生在 Text 子节点上，必须开 subtree 才收得到；
// char 槽浅语义 = 只收直接文本子节点
@tag('r4-char', true)
class R4Char extends CompElem {
  charN = 0
  render(): Template {
    return h`<div id="cm" @mutate.char="${() => { this.charN++ }}">t<span id="cs">x</span></div>`
  }
}

// C) setDefaults 组件默认 < 外部属性；覆盖类字段默认值
@tag('r4-cfg', true)
class R4Cfg extends CompElem {
  @prop({ type: String }) label = 'field'
  render(): Template { return h`<p>${this.label}</p>` }
}

// D) 空属性对 Number = 转换失败，回退默认值；"0" 仍是 0
@tag('r4-num', true)
class R4Num extends CompElem {
  @prop({ type: Number }) v = 7
  render(): Template { return h`<p>${this.v}</p>` }
}

// E) setup 抛错后 #initiating 复位，重连可完成初始化
@tag('r4-retry', true)
class R4Retry extends CompElem {
  static attempts = 0
  propsReady() {
    if (R4Retry.attempts++ === 0) throw new Error('boom (expected)')
  }
  render(): Template { return h`<u>ok</u>` }
}

// F) 首屏 slotChange（light DOM 子节点先于连接放入）
@tag('r4-slots', true)
class R4Slots extends CompElem {
  events: string[] = []
  slotChange(_s: any, name: string) { this.events.push(name) }
  render(): Template { return h`<div><slot name="a"></slot></div>` }
}

// G) 混合模板 attr（多插值 + 静态文本）与文本拆分计划
@tag('r4-mixed', true)
class R4Mixed extends CompElem {
  @state n = 1
  bump() { this.n++ }
  render(): Template {
    return h`<div><span title="pre ${this.n} post">t</span><p>a ${this.n} b ${this.n} c</p><p>${this.n}</p></div>`
  }
}

// H) watch handler 的 source 实参由编译器序列化产出
@tag('r4-watch', true)
class R4Watch extends CompElem {
  @state n = 0
  seen: any[] = []
  @watch('n')
  onN(nv: number, ov: number, source: string) { this.seen.push([nv, ov, source]) }
  bump() { this.n++ }
  render(): Template { return h`<p>${this.n}</p>` }
}

export async function grpSlotSwap() {
  const a = await mount(document.createElement('r4-parent'))
  const aChild = a.shadowRoot!.querySelector('r4-child')!
  const leaves = () => aChild.querySelectorAll('r4-leaf').length
  const before = { destroyed: leafDestroyed, leaves: leaves(), ok: leafDestroyed === 0 && leaves() === 1 }
  aChild.setM(1)
  await wait(90)
  return {
    before,
    destroyed: leafDestroyed,
    leaves: leaves(),
    text: aChild.querySelector('b')?.textContent
  }
}

export async function grpMutate() {
  const b = await mount(document.createElement('r4-mut'))
  const m = b.shadowRoot.querySelector('#m') as HTMLElement
  const s = b.shadowRoot.querySelector('#s') as HTMLElement
  m.setAttribute('data-x', '1')
  await wait(90)
  const afterAttr = { attrN: b.attrN, childN: b.childN, treeN: b.treeN }
  m.appendChild(document.createElement('em'))
  await wait(90)
  const afterChild = { attrN: b.attrN, childN: b.childN, treeN: b.treeN }
  s.setAttribute('data-y', '2') // 深层变动：只有 tree（subtree）能收到
  await wait(90)
  const afterDeep = { attrN: b.attrN, childN: b.childN, treeN: b.treeN }
  return { afterAttr, afterChild, afterDeep }
}

export async function grpMutateChar() {
  const b2 = await mount(document.createElement('r4-char'))
  const cm = b2.shadowRoot.querySelector('#cm') as HTMLElement
  const cs = b2.shadowRoot.querySelector('#cs') as HTMLElement
  ;(cm.firstChild as Text).data = 't2'
  await wait(90)
  const afterDirect = b2.charN
  ;(cs.firstChild as Text).data = 'y'
  await wait(90)
  return { afterDirect, afterDeep: b2.charN }
}

export async function grpDefaults() {
  const c1 = await mount(document.createElement('r4-cfg'))
  const c2el = document.createElement('r4-cfg')
  c2el.setAttribute('label', 'attr')
  const c2 = await mount(c2el)
  const d1el = document.createElement('r4-num')
  d1el.setAttribute('v', '')
  const d1 = await mount(d1el)
  const d2el = document.createElement('r4-num')
  d2el.setAttribute('v', '0')
  const d2 = await mount(d2el)
  return { c1: c1.label, c2: c2.label, d1: d1.v, d2: d2.v }
}

export async function grpRetry() {
  const e = document.createElement('r4-retry') as any
  let threw = false
  try { e.setup() } catch { threw = true }
  const firstFailed = e.__inited === false
  await mount(e)
  return { threw, firstFailed, inited: e.__inited === true && !!e.shadowRoot, attempts: (R4Retry as any).attempts }
}

export async function grpSlotChange() {
  const f = document.createElement('r4-slots') as R4Slots
  const bb = document.createElement('b')
  bb.setAttribute('slot', 'a')
  bb.textContent = 'A'
  f.appendChild(bb)
  await mount(f)
  return { events: f.events.slice(), slotsLen: f.slots.a?.length ?? 0, sameNode: f.slots.a?.[0] === bb }
}

export async function grpMixed() {
  const g = await mount(document.createElement('r4-mixed'))
  const gs = g.shadowRoot.querySelector('span')!
  const ps = g.shadowRoot.querySelectorAll('p')
  const first = {
    title: gs.getAttribute('title'),
    mixed: ps[0].textContent,
    only: ps[1].textContent,
    pCount: ps.length
  }
  g.bump()
  await wait(90)
  const second = { title: gs.getAttribute('title') }
  g.bump()
  await wait(90)
  return { first, second, mixed: ps[0].textContent, only: ps[1].textContent }
}

export async function grpWatch() {
  const hw = await mount(document.createElement('r4-watch'))
  hw.bump()
  await wait(90)
  return { seen: hw.seen }
}

;(window as any).__r4 = {
  grpSlotSwap,
  grpMutate,
  grpMutateChar,
  grpDefaults,
  grpRetry,
  grpSlotChange,
  grpMixed,
  grpWatch
}
;(window as any).__ready = true
