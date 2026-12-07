// 结构指令 / 开关指令在「初值 undefined → 首个真值」这条路上的静默失效回归：
// 旧值槽由首屏 INIT 播种，之后按点自存，不能再用新值冒充旧值
import { CompElem, Template, h, html, ifElse, ifTrue, show, state, styles, tag } from 'compelem'

@tag('dg-if', true)
export class DgIf extends CompElem {
  @state v: any = undefined
  render(): Template {
    return h`<div>${ifTrue(this.v, () => h`<b class="u">got</b>`)}</div>`
  }
}

@tag('dg-show', true)
export class DgShow extends CompElem {
  @state v: any = undefined
  render(): Template {
    return h`<p class="s" ${show(this.v)}>shown</p>`
  }
}

@tag('dg-html', true)
export class DgHtml extends CompElem {
  @state v: any = undefined
  render(): Template {
    return h`<div class="h" ${html(this.v)}></div>`
  }
}

@tag('dg-else', true)
export class DgElse extends CompElem {
  @state v: any = undefined
  render(): Template {
    return h`<div>${ifElse(this.v, () => h`<b class="t">yes</b>`, () => h`<b class="f">no</b>`)}</div>`
  }
}

@tag('dg-styles', true)
export class DgStyles extends CompElem {
  @state o: any = 0.5
  render(): Template {
    return h`<div class="t" ${styles({ opacity: this.o })}>t</div>`
  }
}

@tag('dg-styles-zero', true)
export class DgStylesZero extends CompElem {
  @state o: any = 0
  render(): Template {
    return h`<div class="t" ${styles({ opacity: this.o, width: '10px' })}>t</div>`
  }
}

const host = () => document.getElementById('host')!
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mk = async (name: string) => {
  const el: any = document.createElement(name)
  host().appendChild(el)
  await wait(40)
  return el
}

async function ifTrueCycle() {
  const el = await mk('dg-if')
  const has = () => !!el.shadowRoot!.querySelector('.u')
  const seq = [has()]
  el.v = { a: 1 }
  await wait(40)
  seq.push(has())
  el.v = undefined
  await wait(40)
  seq.push(has())
  el.v = { a: 2 }
  await wait(40)
  seq.push(has())
  return seq
}

async function showCycle() {
  const el = await mk('dg-show')
  const st = () => (el.shadowRoot!.querySelector('.s') as HTMLElement).style.display
  const seq = [st()]
  el.v = 'x'
  await wait(40)
  seq.push(st())
  el.v = ''
  await wait(40)
  seq.push(st())
  return seq
}

async function htmlCycle() {
  const el = await mk('dg-html')
  const st = () => (el.shadowRoot!.querySelector('.h') as HTMLElement).innerHTML
  const seq = [st()]
  el.v = '<i class="x">hi</i>'
  await wait(40)
  seq.push(st())
  el.v = ''
  await wait(40)
  seq.push(st())
  return seq
}

async function elseCycle() {
  const el = await mk('dg-else')
  const st = () => el.shadowRoot!.textContent.trim()
  const seq = [st()]
  el.v = 1
  await wait(40)
  seq.push(st())
  el.v = 0
  await wait(40)
  seq.push(st())
  return seq
}

async function stylesCycle() {
  const el = await mk('dg-styles')
  const st = () => (el.shadowRoot!.querySelector('.t') as HTMLElement).style.opacity
  const seq = [st()]
  el.o = 0
  await wait(40)
  seq.push(st())
  el.o = 0.5
  await wait(40)
  seq.push(st())
  const zero = await mk('dg-styles-zero')
  const z = zero.shadowRoot!.querySelector('.t') as HTMLElement
  return { seq, zero: { opacity: z.style.opacity, width: z.style.width } }
}

;(window as any).__dg = { ifTrueCycle, showCycle, htmlCycle, elseCycle, stylesCycle }
;(window as any).__ready = true
