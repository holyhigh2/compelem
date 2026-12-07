// FLIP 连续重排：动画进行中再重排一次，交接帧不应出现屏幕位移跳变
import { CompElem, Csscope, css, csscope, forEach, h, state, tag } from 'compelem'

const ORDER = [0, 1, 2, 3, 4]

@tag('q-flip', true)
export class QFlip extends CompElem {
  @state order: number[] = [...ORDER]

  @csscope(Csscope.INNER)
  static get css() {
    return css`
      :host { display: block; }
      .item { height: 40px; line-height: 40px; }
    `
  }

  render() {
    return h`<div class="list">
      ${forEach(this.order, (k: number) => String(k), (k: number) => h`<div class="item" data-k="${k}">${k}</div>`, {
        move: { duration: 200 }
      })}
    </div>`
  }
}

;(window as any).__ORDER = ORDER
;(window as any).__ready = true
