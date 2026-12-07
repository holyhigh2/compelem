// 跨层子模板：行对象替换但 key / 条件不变时，分支与内层列表数据必须跟着刷新
import { CompElem, Template, forEach, h, ifTrue, show, state, tag } from 'compelem'

interface Cell { cid: number; v: string }
interface Row { id: number; flag: boolean; name: string; cells: Cell[] }

@tag('stale-nested', true)
export class StaleNested extends CompElem {
  @state rows: Row[] = [
    { id: 1, flag: true, name: 'n1', cells: [{ cid: 1, v: 'a' }, { cid: 2, v: 'b' }] },
    { id: 2, flag: true, name: 'n2', cells: [{ cid: 1, v: 'c' }] },
  ]

  replaceRows() {
    this.rows = this.rows.map(r => ({
      ...r,
      name: r.name + 'X',
      cells: r.cells.map(c => ({ ...c, v: c.v + 'X' })),
    }))
  }

  addRow() {
    const id = this.rows.length + 1
    this.rows = [...this.rows, { id, flag: true, name: 'n' + id, cells: [{ cid: 1, v: 'z' }] }]
  }

  render(): Template {
    return h`<div>
      <button id="rep" @click="${() => this.replaceRows()}">rep</button>
      <button id="add" @click="${() => this.addRow()}">add</button>
      ${forEach(this.rows, r => r.id, r => h`
        <div class="row" data-id="${r.id}">
          ${ifTrue(r.flag, () => h`<span class="nm">${r.name}</span>`)}
          ${forEach(r.cells, c => c.cid, c => h`<i class="cl" data-cid="${c.cid}">${c.v}</i>`)}
        </div>`)}
    </div>`
  }
}

// 主模板结构指令回归：条件不变时分支数据刷新、REMOVE / REPLACE 与 TAG 位 show 守卫不受影响
@tag('stale-prelude', true)
export class StalePrelude extends CompElem {
  @state name = 'alpha'
  @state open = true

  rename() { this.name = this.name === 'alpha' ? 'beta' : 'alpha' }
  toggle() { this.open = !this.open }

  render(): Template {
    return h`<div>
      <button id="rn" @click="${() => this.rename()}">rn</button>
      <button id="tg" @click="${() => this.toggle()}">tg</button>
      ${ifTrue(this.open, () => h`<b class="lb">${this.name.toUpperCase()}</b>`)}
      <p id="sh" ${show(this.open)}>vis</p>
    </div>`
  }
}

// 行对象替换但 cells 数组引用不变：内层 forEach 跨层捕获 r.name 仍须刷新
@tag('stale-ref', true)
export class StaleRef extends CompElem {
  @state rows: Array<{ id: number; name: string; cells: string[] }> = [{ id: 1, name: 'n1', cells: ['a', 'b'] }]

  replaceKeepCells() {
    this.rows = this.rows.map(r => ({ ...r, name: r.name + 'X' }))
  }

  render(): Template {
    return h`<div>
      <button id="rk" @click="${() => this.replaceKeepCells()}">rk</button>
      ${forEach(this.rows, r => r.id, r => h`<div class="row">
        ${forEach(r.cells, (c, i) => i, c => h`<i class="cl">${r.name}-${c}</i>`)}
      </div>`)}
    </div>`
  }
}

;(window as any).__ready = true
