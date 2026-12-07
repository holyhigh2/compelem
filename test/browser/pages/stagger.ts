// 逐项过渡的排队：--ce-i 供使用者写 calc 阶梯，CSS 延迟应真的把起跑时间拉开
import { CompElem, Csscope, css, csscope, forEach, h, state, tag } from 'compelem'

@tag('q-stagger', true)
export class QStagger extends CompElem {
  @state items: number[] = []

  @csscope(Csscope.INNER)
  static get css() {
    return css`
      .box { height: 20px; }
      .ce-q-enter-active, .ce-q-leave-active {
        transition: opacity 120ms linear;
        transition-delay: calc(var(--ce-i, 0) * 70ms);
      }
      .ce-q-enter-from, .ce-q-leave-to { opacity: 0; }
    `
  }

  add() {
    this.items = [1, 2, 3]
  }

  render() {
    return h`<div>
      <button id="add" @click="${() => this.add()}">add</button>
      ${forEach(this.items, (i: number) => i, (i: number) => h`<div class="box" key=${i}>i${i}</div>`, {
        enter: 'q',
        leave: 'q'
      })}
    </div>`
  }
}

;(window as any).__ready = true
