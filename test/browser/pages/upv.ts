// 同一子模板内：(a) 普通文本插值 (b) ifTrue 分支内容 (c) 内层 forEach 回调捕获行参
import { CompElem, Template, forEach, h, ifTrue, state, tag } from 'compelem'

interface Row { id: number; name: string; flag: boolean; cells: string[] }

@tag('upv-probe', true)
export class UpvProbe extends CompElem {
  @state rows: Row[] = [{ id: 1, name: 'n1', flag: true, cells: ['a', 'b'] }]

  replace() {
    this.rows = this.rows.map(r => ({ ...r, name: r.name + 'X', cells: r.cells.map(v => v + 'X') }))
  }

  render(): Template {
    return h`<div>
      <button id="rep" @click="${() => this.replace()}">rep</button>
      ${forEach(this.rows, r => r.id, r => h`<div class="row" data-id="${r.id}">
        <span class="nm">${r.name}</span>
        ${ifTrue(r.flag, () => h`<span class="cd">${r.name}</span>`)}
        ${forEach(r.cells, (c, i) => i, c => h`<i class="cl">${r.name}-${c}</i>`)}
      </div>`)}
    </div>`
  }
}

;(window as any).__ready = true
