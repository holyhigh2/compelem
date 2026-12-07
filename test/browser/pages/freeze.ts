// 离场冻结、批次隔离、慢帧时序、CssTemplate → sheet 缓存复用
import { CompElem, TRANSITION_CSS, h, ifTrue, setDefaults, state, tag } from 'compelem'

@tag('q-cell', true)
export class QCell extends CompElem {
  @state n = 0

  render() {
    return h`<span class="t">cell-${this.n}</span>`
  }
}

@tag('q-row', true)
export class QRow extends CompElem {
  render() {
    return h`<div class="row"><q-cell class="cell"></q-cell></div>`
  }
}

/** 落定时故意抛错：模拟用户 `destroyed()` 钩子里的 bug */
@tag('q-boom', true)
export class QBoom extends CompElem {
  destroyed() {
    throw new Error('intentional: q-boom.destroyed threw')
  }

  render() {
    return h`<span class="boom">boom</span>`
  }
}

@tag('q-plain', true)
export class QPlain extends CompElem {
  render() {
    return h`<span class="plain">plain</span>`
  }
}

@tag('q-probe', true)
export class QProbe extends CompElem {
  @state c1 = true
  @state c2a = true
  @state c2b = true
  @state c4 = true

  render() {
    return h`<div>
      <div class="stage1">${ifTrue(this.c1, () => h`<q-row class="r1"></q-row>`, {
        leave: { name: 'slow', duration: 400 }
      })}</div>
      <div class="stage2a">${ifTrue(this.c2a, () => h`<q-boom class="boom"></q-boom>`, { leave: 'noop' })}</div>
      <div class="stage2b">${ifTrue(this.c2b, () => h`<q-plain class="plain"></q-plain>`, { leave: 'noop' })}</div>
      <div class="stage4">${ifTrue(this.c4, () => h`<q-plain class="slow"></q-plain>`, {
        leave: { name: 'slow2', duration: 200 }
      })}</div>
    </div>`
  }
}

/** D5 需要从页面侧调到的入口 */
;(window as any).__ce = { setDefaults, TRANSITION_CSS }
;(window as any).__ready = true
