// keyed diff 的顺序：存活项必须等于数据顺序，离场项不参与重排（停在原位）
import { CompElem, Csscope, css, csscope, forEach, h, state, tag } from 'compelem'

export const START = ['a', 'b', 'c', 'd', 'e', 'f'] as const

@tag('q-diff', true)
export class QDiff extends CompElem {
  @state items: string[] = [...START]

  @csscope(Csscope.INNER)
  static get css() {
    // 400ms：离场节点在动画期间留在 DOM 里，中段才能读到顺序
    return css`
      :host { display: block; }
      .row { height: 30px; line-height: 30px; }
      .ce-slow-enter-active,
      .ce-slow-leave-active { transition: opacity 400ms linear; }
      .ce-slow-enter-from,
      .ce-slow-leave-to { opacity: 0; }
    `
  }

  render() {
    return h`<div class="list">
      ${forEach(this.items, (k: string) => k, (k: string) => h`<div class="row" data-k="${k}">${k}</div>`, {
        enter: 'slow',
        leave: 'slow'
      })}
    </div>`
  }
}

;(window as any).__START = START
;(window as any).__ready = true
