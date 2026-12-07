// 事件入口自动 batch + 多根委托
// 1) 一次 click 里连写 3 个 state，只应触发 1 次 afterUpdate
// 2) 多根模板里第二个根上的 @click 也必须走委托（根上有监听、按钮上没有）
import { CompElem, event, forEach, h, state, tag } from 'compelem'

@tag('batch-probe', true)
export class BatchProbe extends CompElem {
  @state a = 0
  @state b = 0
  @state c = 0
  updates = 0
  afterUpdate() {
    this.updates++
  }
  bump() {
    this.a++
    this.b++
    this.c++
  }
  render() {
    return h`<div>
      <button id="go" @click="${this.bump}">go</button>
      <i id="ta">${this.a}</i><i id="tb">${this.b}</i><i id="tc">${this.c}</i>
    </div>`
  }
}

@tag('multiroot-probe', true)
export class MultiRootProbe extends CompElem {
  @state hits = 0
  add() {
    this.hits++
  }
  render() {
    return h`<div class="r1"><button id="b1" @click="${this.add}">one</button></div>
      <div class="r2"><button id="b2" @click="${this.add}">two</button></div>
      <i id="hits">${this.hits}</i>`
  }
}

// 3) 嵌套 mutate.tree：内层变动时内外各收 1 次（同一记录不重复派发）
@tag('nested-mut-probe', true)
export class NestedMutProbe extends CompElem {
  outerN = 0
  innerN = 0
  render() {
    return h`<div class="outer" @mutate.tree="${() => { this.outerN++ }}">
      <div class="inner" @mutate.tree="${() => { this.innerN++ }}"><span id="t">x</span></div>
    </div>`
  }
}

// 4) 单绑定约定：同元素 @click + @click.capture 会被编译期拦（E-EVENT-DUP），
// 捕获与冒泡的互不重复由委托的 ::c / ::b 分桶保证 —— 见 test/browser/events.spec.ts 的说明。

// 5) slotChange 扇出：两个具名插槽，只往 a 里塞节点 ⇒ 只派发 a
@tag('fanout-probe', true)
export class FanoutProbe extends CompElem {
  events: string[] = []
  slotChange(_slot: Node, name: string) {
    this.events.push(name)
  }
  render() {
    return h`<div><slot name="a"></slot><slot name="b"></slot></div>`
  }
}

// 6) SVG 上的委托事件：注册侧不区分命名空间，派发侧也不能按 HTMLElement 过滤
@tag('svg-probe', true)
export class SvgProbe extends CompElem {
  @state n = 0
  render() {
    return h`<div>
      <svg viewBox="0 0 10 10"><circle id="c" cx="5" cy="5" r="4" @click="${() => this.n++}"></circle></svg>
      <button id="b" @click="${() => (this.n += 10)}">b</button>
      <i id="n">${this.n}</i>
    </div>`
  }
}

// 7) `.once` + 键盘过滤：不匹配的按键不能把监听消耗掉
@tag('once-key-probe', true)
export class OnceKeyProbe extends CompElem {
  @state n = 0
  render() {
    return h`<input id="i" @keydown.once.enter="${() => this.n++}" /><i id="n">${this.n}</i>`
  }
}

// 8) @event 的 targetFn 返回 Promise：类型上已不支持，运行期要出可读报错而不是 TypeError
@tag('event-promise-probe', true)
export class EventPromiseProbe extends CompElem {
  @state n = 0
  @event('click', () => Promise.resolve(window) as any)
  onWin() {
    this.n++
  }
  render() {
    return h`<div><i id="n">${this.n}</i></div>`
  }
}

// 9) forEach 行事件：首屏批次与增量新增都必须走 shadowRoot 委托，行节点上没有自有监听
@tag('each-event-probe', true)
export class EachEventProbe extends CompElem {
  @state list: string[] = ['a', 'b', 'c']
  @state hits = 0
  render() {
    return h`<ul>${forEach(
      this.list,
      (k: string) => k,
      (k: string) => h`<li class="row" id="r-${k}" @click="${() => this.hits++}">${k}</li>`
    )}<i id="hits">${this.hits}</i></ul>`
  }
}

;(window as any).__eventsApi = {
  nested: () => {
    const el = document.createElement('nested-mut-probe') as NestedMutProbe
    document.body.appendChild(el)
    const t = el.shadowRoot!.querySelector('#t')!
    t.textContent = 'y'
    return new Promise((res) => setTimeout(() => res({ outerN: el.outerN, innerN: el.innerN }), 120))
  },
  fanout: () => {
    const el = document.createElement('fanout-probe') as FanoutProbe
    document.body.appendChild(el)
    el.events = []
    const b = document.createElement('b')
    b.setAttribute('slot', 'a')
    b.textContent = 'A2'
    el.appendChild(b)
    return new Promise((res) => setTimeout(() => res({ events: el.events.slice() }), 120))
  },
  svg: async () => {
    const el = document.createElement('svg-probe') as SvgProbe
    document.body.appendChild(el)
    await new Promise((r) => setTimeout(r, 30))
    const c = el.shadowRoot!.querySelector('#c') as SVGElement
    c.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    await new Promise((r) => setTimeout(r, 20))
    const afterSvg = el.n
    ;(el.shadowRoot!.querySelector('#b') as HTMLElement).click()
    await new Promise((r) => setTimeout(r, 20))
    return { afterSvg, afterBtn: el.n }
  },
  onceKey: async () => {
    const el = document.createElement('once-key-probe') as OnceKeyProbe
    document.body.appendChild(el)
    await new Promise((r) => setTimeout(r, 30))
    const i = el.shadowRoot!.querySelector('#i') as HTMLInputElement
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }))
    await new Promise((r) => setTimeout(r, 10))
    const afterOther = el.n
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise((r) => setTimeout(r, 10))
    const afterEnter = el.n
    i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }))
    await new Promise((r) => setTimeout(r, 10))
    return { afterOther, afterEnter, afterSecondEnter: el.n }
  },
  eachEvents: async () => {
    const el = document.createElement('each-event-probe') as EachEventProbe
    document.body.appendChild(el)
    await new Promise((r) => setTimeout(r, 30))
    // 增量新增一项，覆盖 reconcileEach 的 add 分支
    el.list = ['a', 'b', 'c', 'd']
    await new Promise((r) => setTimeout(r, 30))
    const row = el.shadowRoot!.querySelector('#r-d') as HTMLElement
    row.click()
    await new Promise((r) => setTimeout(r, 10))
    return { hits: el.hits }
  },
  eventPromise: async () => {
    const warns: string[] = []
    const orig = console.error
    console.error = (...a: unknown[]) => {
      warns.push(a.map(String).join(' ').slice(0, 160))
      orig(...a)
    }
    const el = document.createElement('event-promise-probe') as EventPromiseProbe
    document.body.appendChild(el)
    await new Promise((r) => setTimeout(r, 40))
    console.error = orig
    return { warns, n: el.n }
  }
}

;(window as any).__ready = true
