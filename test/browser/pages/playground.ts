// 人工看板：把「自动断言看不见」的那几件事摆出来，肉眼验收
import {
  CompElem, Csscope, TRANSITION_CSS, css, csscope, emits, forEach, h, ifElse, query, resource,
  setDefaults, show, slot, state, tag, type ResourceView
} from 'compelem'

// 过渡类只在 TRANSITION_CSS 里定义；不注入的话 shadow 内的动画不会发生
setDefaults({ css: [TRANSITION_CSS] })

type Item = { id: number; label: string }
const ITEMS: Item[] = [
  { id: 1, label: '第 1 项' },
  { id: 2, label: '第 2 项' },
  { id: 3, label: '第 3 项' },
  { id: 4, label: '第 4 项' }
]

const BASE = css`
  :host { display: block; font: 13px/1.5 system-ui, -apple-system, sans-serif; }
  .wrap { position: relative; margin: 0; padding: 0; list-style: none; }
  .row {
    margin: 0 0 6px; padding: 9px 12px; border: 1px solid #dde3ea; border-radius: 8px;
    background: #fff; color: #26303f;
  }
`

/** 离场节点脱流：`[data-ce-leaving]` 在落定前仍在原位占位，不脱流就会把后面的项挤着 */
const DETACH = css`
  [data-ce-leaving] { position: absolute; left: 0; right: 0; top: 0; }
`

/** 900ms 的淡入淡出 —— 手速慢一点也能看清「谁先动、谁后动」
 *  `duration` 只是兜底预算，真正的时长由 CSS 的 `transition` 决定，所以这里自带一套类 */
const SLOW = { name: 'pg-slow', duration: 900 }
/** 剩余的项补位：450ms 的 FLIP */
const MOVE = { duration: 450 }

const SLOW_CSS = css`
  .ce-pg-slow-enter-from, .ce-pg-slow-leave-to { opacity: 0; }
  .ce-pg-slow-enter-active, .ce-pg-slow-leave-active { transition: opacity 900ms ease; }
`

class FadeList extends CompElem {
  @state items: Item[] = ITEMS

  removeSecond() {
    this.items = this.items.filter((it) => it.id !== 2)
  }

  reset() {
    this.items = ITEMS
  }

  render() {
    return h`<ul class="wrap">${forEach(
      this.items,
      (it: Item) => it.id,
      (it: Item) => h`<li class="row">${it.label}</li>`,
      { enter: SLOW, leave: SLOW, move: MOVE }
    )}</ul>`
  }
}

/** 无脱流：删除中间项时，离场项先占位 900ms，落定瞬间剩余项整体上跳 */
@tag('pg-list-plain', true)
export class PgListPlain extends FadeList {
  @csscope(Csscope.INNER)
  static get css() {
    return [BASE, SLOW_CSS]
  }
}

/** 有脱流：同样的删除，剩余项原地不动（离场项自己漂到容器顶部淡出） */
@tag('pg-list-detached', true)
export class PgListDetached extends FadeList {
  @csscope(Csscope.INNER)
  static get css() {
    return [BASE, DETACH, SLOW_CSS]
  }
}

/** FLIP：重排时元素从旧位置滑到新位置，中间的位移是 WAAPI 算的，不是 CSS transition */
@tag('pg-flip', true)
export class PgFlip extends CompElem {
  @state items: Item[] = ITEMS

  reverse() {
    this.items = [...this.items].reverse()
  }

  shuffle() {
    const next = [...this.items]
    const first = next.shift()!
    next.push(first)
    this.items = next
  }

  render() {
    return h`<ul class="wrap">${forEach(
      this.items,
      (it: Item) => it.id,
      (it: Item) => h`<li class="row">${it.label}</li>`,
      { move: { duration: 700 } }
    )}</ul>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [BASE]
  }
}

/** show 的时序：隐藏时先淡出、`display:none` 在落定之后才写 */
@tag('pg-show', true)
export class PgShow extends CompElem {
  @state visible = true
  @query('.box') box!: HTMLElement | undefined

  toggle() {
    this.visible = !this.visible
  }

  probe() {
    const el = this.box
    if (!el) return { display: '-', leaving: false }
    return {
      display: getComputedStyle(el).display,
      leaving: el.hasAttribute('data-ce-leaving')
    }
  }

  render() {
    return h`<div ${show(this.visible, { transition: SLOW })} class="box">这块内容由 show 控制</div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [SLOW_CSS, css`
      .box {
        padding: 18px 14px; border-radius: 8px; text-align: center;
        background: #eaf2ff; color: #17406f; font-weight: 600;
      }
    `]
  }
}

/** slotted 内容在宿主 light DOM：子组件 shadow 内的 `.slotted` 规则对它无效 */
@tag('pg-slotbox', true)
export class PgSlotBox extends CompElem {
  render() {
    return h`<div><div class="line"><span class="inside">shadow 内的 .inside</span></div><slot></slot></div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; font: 13px/1.8 system-ui, sans-serif; }
      .inside, .slotted { font-weight: 700; }
      /* 这条写在 shadow 里：插槽内容是宿主 light DOM 的节点，匹配不到 */
      .slotted { color: rgb(200, 20, 20); }
      .inside { color: rgb(200, 20, 20); }
    `]
  }

  probe() {
    const shadowColor = this.shadowRoot?.querySelector('.inside')
      ? getComputedStyle(this.shadowRoot.querySelector('.inside')!).color : '-'
    const light = this.querySelector('.slotted')
    const lightColor = light ? getComputedStyle(light).color : '-'
    return { shadowColor, lightColor }
  }
}

/** closed + delegatesFocus：外部拿不到 root，焦点自动落到内部第一个可聚焦元素 */
@tag('pg-secret', { immediate: true, shadow: { mode: 'closed', delegatesFocus: true } })
export class PgSecret extends CompElem {
  render() {
    return h`<div class="s">
      <input placeholder="closed 内第 1 个 input">
      <input placeholder="第 2 个">
    </div>`
  }

  probe() {
    // `this._shadowRoot()` 是框架内部句柄：closed 模式下 `this.shadowRoot` 恒为 null
    const root = this._shadowRoot()
    const active = root?.activeElement as HTMLElement | null
    return {
      shadowRootIsNull: this.shadowRoot === null,
      hasContent: !!root?.firstElementChild,
      hostIsActive: document.activeElement === this,
      innerActive: active?.tagName ?? '-'
    }
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; font: 13px/1.5 system-ui, sans-serif; }
      .s { display: grid; gap: 6px; padding: 4px; border: 1px dashed #c9d2dd; border-radius: 8px; }
      input { padding: 6px 8px; border: 1px solid #d7dee7; border-radius: 6px; font: inherit; }
    `]
  }
}

/////////////////////////////////////////////////////////// 换分支：并排 → 落定后横跳

/** `.row` 是 flex：新旧分支在落定前**并排**占两格宽度，落定瞬间整体横跳 */
@tag('pg-branch', true)
export class PgBranch extends CompElem {
  @state mode = 'a'

  toggle() {
    this.mode = this.mode === 'a' ? 'b' : 'a'
  }

  render() {
    return h`<div class="row">${ifElse(
      this.mode === 'a',
      () => h`<div class="pane">A 分支<br>三行里的第二行<br>第三行</div>`,
      () => h`<div class="pane alt">B 分支 · 一行</div>`,
      { enter: SLOW, leave: SLOW }
    )}</div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [SLOW_CSS, css`
      :host { display: block; font: 13px/1.5 system-ui, sans-serif; }
      .row { display: flex; gap: 10px; }
      .pane {
        flex: 0 0 auto; padding: 10px 12px; border-radius: 8px;
        background: #eaf2ff; color: #17406f; border: 1px solid #cfe0f7;
      }
      .alt { background: #fff3e6; color: #7a4a12; border-color: #f0dcc4; }
      /* 脱流：离场分支退出 flex 流，新分支直接落位，横跳消失 */
      :host([detach]) .row { position: relative; }
      :host([detach]) [data-ce-leaving] { position: absolute; left: 0; top: 0; }
    `]
  }
}

/////////////////////////////////////////////////////////// 函数型插槽换内容：块级堆叠 → 高度塌陷

@tag('pg-slot-host', true)
export class PgSlotHost extends CompElem {
  render() {
    return h`<div class="box"><slot transition="fade" name="body"></slot></div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [SLOW_CSS, css`
      /* 不加 padding：脱流基准是宿主，padding 会让离场项整体偏移，干扰观察 */
      :host { display: block; border: 1px dashed #cbd6e2; border-radius: 8px; }
      .box { display: block; }
    `]
  }
}

@tag('pg-slot-swap', true)
export class PgSlotSwap extends CompElem {
  @state big = true

  toggle() {
    this.big = !this.big
  }

  render() {
    // 回调里只能有一个 h`` 模板（编译期强约束），变化放在模板内部的 ifElse 上
    return h`<pg-slot-host>${slot(
      () => h`<div class="inner">${ifElse(
        this.big,
        () => h`<div class="big">高内容<br>第二行<br>第三行</div>`,
        () => h`<div class="small">矮内容</div>`,
        { enter: SLOW, leave: SLOW }
      )}</div>`,
      'body'
    )}</pg-slot-host>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; font: 13px/1.5 system-ui, sans-serif; }
      .big, .small { padding: 8px 12px; background: #eef7ee; color: #1d4d24; border-radius: 6px; }
      .small { background: #fdf0f0; color: #6b1f1f; }
      /* 脱流基准是宿主元素：容器要定位，离场项脱离块流 */
      :host([detach]) pg-slot-host { position: relative; }
      :host([detach]) pg-slot-host [data-ce-leaving] { position: absolute; left: 0; top: 0; }
    `]
  }
}

/////////////////////////////////////////////////////////// emit-native：composed/冒泡都是 false

@emits('hit')
@tag('pg-inner', true)
export class PgInner extends CompElem {
  @state n = 0

  fire() {
    this.n += 1
    this.emit('hit', { n: this.n })
  }

  render() {
    return h`<button class="btn" @click="${() => this.fire()}">inner 按钮 · 已 emit ${this.n} 次</button>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; }
      .btn {
        font: inherit; font-size: 13px; padding: 7px 14px; border-radius: 7px; cursor: pointer;
        border: 1px solid #b9d5f5; background: #eaf2ff; color: #17406f;
      }
    `]
  }
}

@tag('pg-outer', true)
export class PgOuter extends CompElem {
  render() {
    return h`<div class="wrap"><pg-inner emit-native></pg-inner></div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; }
      .wrap { padding: 10px; border: 1px dashed #cbd6e2; border-radius: 8px; background: #fbfcfe; }
    `]
  }
}

/////////////////////////////////////////////////////////// @resource：refreshing 期保旧值

const sleep = (ms: number, sig: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms)
    sig.addEventListener('abort', () => {
      clearTimeout(t)
      rej(new Error('aborted'))
    })
  })

@tag('pg-res', true)
export class PgRes extends CompElem {
  // 字段名不要叫 `id`：HTMLElement.id 是 string，会撞类型
  @state seq = 1

  next() {
    this.seq += 1
  }

  @resource(
    (self, sig) => {
      const id = self.seq // 同步段读取 → 成为 track 依赖，seq 变了自动重取
      return sleep(900, sig).then(() => `第 ${id} 次请求的结果`)
    },
    { immediate: true }
  )
  rows!: ResourceView<string>

  render() {
    return h`<div class="res">
      <div class="line"><span>status</span><b>${this.rows.status}</b></div>
      <div class="line"><span>busy</span><b>${String(this.rows.busy)}</b></div>
      <div class="value">${this.rows.data ?? '（暂无数据）'}</div>
    </div>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [css`
      :host { display: block; font: 13px/1.5 system-ui, sans-serif; }
      .res { display: grid; gap: 6px; }
      .line { display: flex; gap: 10px; font: 12px/1.6 ui-monospace, Menlo, monospace; color: #7b8794; }
      .line b { color: #1c2430; font-weight: 600; }
      .value { padding: 12px; border-radius: 8px; background: #eef7ee; color: #1d4d24; font-weight: 600; }
    `]
  }
}

/////////////////////////////////////////////////////////// --ce-i 阶梯延迟

const STAGGER_CSS = css`
  .ce-pg-slow-enter-from { opacity: 0; }
  .ce-pg-slow-enter-active {
    transition: opacity 600ms ease;
    transition-delay: calc(var(--ce-i, 0) * 90ms);
  }
`

@tag('pg-stagger', true)
export class PgStagger extends CompElem {
  @state items: string[] = []

  fill() {
    this.items = ['一', '二', '三', '四', '五']
  }

  clear() {
    this.items = []
  }

  render() {
    return h`<ul class="wrap">${forEach(
      this.items,
      (t: string) => t,
      (t: string) => h`<li class="row">第 ${t} 项</li>`,
      { enter: SLOW }
    )}</ul>`
  }

  @csscope(Csscope.INNER)
  static get css() {
    return [STAGGER_CSS, css`
      :host { display: block; font: 13px/1.5 system-ui, sans-serif; }
      .wrap { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 6px; }
      .row { padding: 7px 12px; border-radius: 8px; background: #fff; border: 1px solid #dde3ea; }
    `]
  }
}

/////////////////////////////////////////////////////////// 页面驱动

export const out: Record<string, any> = {}
const errors: string[] = []

window.addEventListener('error', (e) => errors.push(String(e.message)))
window.addEventListener('unhandledrejection', (e: any) => errors.push(String(e.reason)))

const $ = <T extends Element>(sel: string) => document.querySelector(sel) as T
const rows = (dl: HTMLElement, parts: Array<[string, any]>) => {
  dl.textContent = ''
  for (const [k, v] of parts) {
    const dt = document.createElement('dt')
    const dd = document.createElement('dd')
    dt.textContent = k
    dd.textContent = String(v)
    dl.append(dt, dd)
  }
}

const plain = $<PgListPlain>('#plain')
const detached = $<PgListDetached>('#detached')
const flip = $<PgFlip>('#flip')
const showBox = $<PgShow>('#showbox')
const slotBox = $<PgSlotBox>('#slotbox')
const secret = $<PgSecret>('#secret')
const branchPlain = $<PgBranch>('#branch-plain')
const branchDetach = $<PgBranch>('#branch-detach')
const slotSwapPlain = $<PgSlotSwap>('#slotswap-plain')
const slotSwapDetach = $<PgSlotSwap>('#slotswap-detach')
const resBox = $<PgRes>('#resbox')
const stagger = $<PgStagger>('#stagger')

$('#btn-plain').addEventListener('click', () => plain.removeSecond())
$('#btn-detached').addEventListener('click', () => detached.removeSecond())
$('#btn-reset').addEventListener('click', () => {
  plain.reset()
  detached.reset()
})
$('#btn-reverse').addEventListener('click', () => flip.reverse())
$('#btn-shuffle').addEventListener('click', () => flip.shuffle())
$('#btn-show').addEventListener('click', () => showBox.toggle())
$('#btn-focus').addEventListener('click', () => secret.focus())
$('#btn-branch').addEventListener('click', () => {
  branchPlain.toggle()
  branchDetach.toggle()
})
$('#btn-slotswap').addEventListener('click', () => {
  slotSwapPlain.toggle()
  slotSwapDetach.toggle()
})
$('#btn-res').addEventListener('click', () => resBox.next())
$('#btn-stagger').addEventListener('click', () => stagger.fill())
$('#btn-stagger-clear').addEventListener('click', () => stagger.clear())

// emit-native 的三处监听：只有直接挂在子元素上的那个收得到
const emitOuter = $<PgOuter>('#emit-outer')
const emitInner = emitOuter.shadowRoot!.querySelector('pg-inner') as PgInner
const hits = { onInner: 0, onHost: 0, onDocument: 0 }
emitInner.addEventListener('hit', () => {
  hits.onInner += 1
  paintHits()
})
emitOuter.addEventListener('hit', () => {
  hits.onHost += 1
  paintHits()
})
document.addEventListener('hit', () => {
  hits.onDocument += 1
  paintHits()
})

function paintHits() {
  out.hits = { ...hits }
  rows($('#probe-emit'), [
    ['监听 pg-inner 本身', hits.onInner],
    ['监听 pg-outer（宿主）', hits.onHost],
    ['监听 document', hits.onDocument]
  ])
}

;(window as any).__pgEmit = () => emitInner.fire()
$('#btn-emit').addEventListener('click', () => emitInner.fire())
paintHits()

// 每 100ms 刷一次观察面板：show 的 display 时序、closed 的焦点落点、slotted 的颜色、资源状态
setInterval(() => {
  const s = showBox.probe()
  out.show = s
  rows($('#probe-show'), [['display', s.display], ['data-ce-leaving', String(s.leaving)]])

  const k = secret.probe()
  out.secret = k
  rows($('#probe-secret'), [
    ['shadowRoot', String(k.shadowRootIsNull) + '（null 即外部不可见）'],
    ['内容', String(k.hasContent)],
    ['宿主聚焦', String(k.hostIsActive)],
    ['内部落点', k.innerActive]
  ])

  const c = slotBox.probe()
  out.slot = c
  rows($('#probe-slot'), [['shadow 内 .inside', c.shadowColor], ['slotted 内容', c.lightColor]])

  const r = { status: resBox.rows.status, data: resBox.rows.data }
  out.res = r
  rows($('#probe-res'), [['status', r.status], ['data', r.data ?? '（空）']])
})

;(window as any).__pg = {
  errors,
  out,
  click: (id: string) => (document.getElementById(id) as HTMLElement).click()
}
;(window as any).__ready = true
