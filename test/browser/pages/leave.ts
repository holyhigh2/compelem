// 离场节点的位置：删除头部时它们应停在原位，不随存活项上移
import { CompElem, Csscope, css, csscope, forEach, h, state, tag } from 'compelem'

@tag('q-leave', true)
export class QLeave extends CompElem {
  @state items: string[] = ['1', '2', '3', '4', '5', '6']

  del2() {
    this.items = this.items.slice(2)
  }

  @csscope(Csscope.INNER)
  static get css() {
    return css`
      .box { height: 24px; line-height: 24px; }
      .ce-q-enter-active, .ce-q-leave-active { transition: opacity 200ms linear; }
      .ce-q-enter-from, .ce-q-leave-to { opacity: 0; }
    `
  }

  render() {
    return h`<div>
      <button id="del2" @click="${() => this.del2()}">del2</button>
      <div class="list">
        ${forEach(this.items, (t: string) => t, (t: string) => h`<div class="box" data-t="${t}">${t}</div>`, {
          enter: 'q',
          leave: 'q'
        })}
      </div>
    </div>`
  }
}

;(window as any).__ready = true
