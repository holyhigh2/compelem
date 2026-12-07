// 结构指令 / show / 插槽 / View Transitions 的过渡契约。
// 类名与时长由 TRANSITION_CSS 决定（fade = 180ms），断言只依赖契约本身。
import {
  CompElem,
  Csscope,
  TRANSITION_CSS,
  css,
  csscope,
  forEach,
  h,
  ifElse,
  ifTrue,
  show,
  slot,
  state,
  tag,
  withViewTransition
} from 'compelem'

/** 条件 / 延迟 / show / 列表增删 */
@tag('t-basic', true)
export class TBasic extends CompElem {
  @state open = false
  @state delayedOn = false
  @state shown = false
  @state branch = true
  @state items: number[] = []
  @state spinOn = false

  @csscope(Csscope.INNER)
  static get css() {
    // 长驻无限动画：它永远不结束，过渡落定不能等它
    return [TRANSITION_CSS, css`
      @keyframes t-spin { to { transform: rotate(360deg) } }
      .spin-box { animation: t-spin 1s infinite linear }
    `]
  }

  toggleOpen() {
    this.open = !this.open
  }

  toggleDelay() {
    this.delayedOn = !this.delayedOn
  }

  toggleShow() {
    this.shown = !this.shown
  }

  toggleBranch() {
    this.branch = !this.branch
  }

  addItems() {
    this.items = [1, 2, 3]
  }

  toggleSpin() {
    this.spinOn = !this.spinOn
  }

  render() {
    return h`<div>
      <button id="tg-open" @click="${() => this.toggleOpen()}">open</button>
      <div class="stage-open">
        ${ifTrue(this.open, () => h`<div class="box fade-box">A</div>`, { enter: 'fade', leave: 'fade' })}
      </div>

      <button id="tg-delay" @click="${() => this.toggleDelay()}">delay</button>
      <div class="stage-delay">
        ${ifTrue(this.delayedOn, () => h`<div class="box delayed-box">D</div>`, { enter: { name: 'fade', delay: 80 }, leave: 'fade' })}
      </div>

      <button id="tg-branch" @click="${() => this.toggleBranch()}">branch</button>
      <div class="stage-branch">
        ${ifElse(this.branch, () => h`<div class="box branch-true">T</div>`, () => h`<div class="box branch-false">F</div>`, {
          enter: 'fade',
          leave: 'fade'
        })}
      </div>

      <button id="tg-show" @click="${() => this.toggleShow()}">show</button>
      <div class="show-box" ${show(this.shown, { transition: 'fade' })}>S</div>
      <div class="show-none" style="display:none" ${show(this.shown, { transition: 'fade' })}>N</div>

      <button id="add-items" @click="${() => this.addItems()}">add</button>
      <ul class="list">
        ${forEach(this.items, i => i, i => h`<li class="li" key=${i}>${i}</li>`, { enter: 'fade', leave: 'fade' })}
      </ul>

      <button id="tg-spin" @click="${() => this.toggleSpin()}">spin</button>
      <div class="stage-spin">
        ${ifTrue(this.spinOn, () => h`<div class="box spin-box">S</div>`, { enter: 'fade', leave: 'fade' })}
      </div>
    </div>`
  }
}

/** 插槽宿主的过渡声明：旧内容先离场，新内容入场（两者短暂并存） */
@tag('t-slot-host', true)
export class TSlotHost extends CompElem {
  render() {
    return h`<div class="slot-host"><slot transition="fade" name="body"></slot></div>`
  }
}

/**
 * 函数型插槽换内容。
 * slotted 内容挂在宿主的 light DOM，而宿主本身在**本组件 shadow root** 里，
 * 所以 `.ce-*` 规则要进本组件 shadow（document 层进不来 shadow tree）。
 */
@tag('t-slot-parent', true)
export class TSlotParent extends CompElem {
  @state n = 1

  @csscope(Csscope.INNER)
  static get css() {
    return [TRANSITION_CSS]
  }

  swap() {
    this.n++
  }

  render() {
    return h`<div>
      <button id="swap" @click="${() => this.swap()}">swap</button>
      <t-slot-host>${slot(() => h`<div class="sbox">v${this.n}</div>`, 'body')}</t-slot-host>
    </div>`
  }
}

/** 原生 View Transitions：`data-ce-vt` 只在过渡期间挂在 documentElement 上 */
@tag('t-vt', true)
export class TVt extends CompElem {
  @state label = 'a'

  go() {
    withViewTransition(
      () => {
        this.label = this.label === 'a' ? 'b' : 'a'
      },
      { name: 'fade' }
    )
  }

  render() {
    return h`<div>
      <button id="vt" @click="${() => this.go()}">vt</button>
      <span class="vt-stage">${this.label}</span>
    </div>`
  }
}

;(window as any).__ready = true
