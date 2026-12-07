// 销毁路径：forEach 删除 / html() 覆盖 / 结构指令收敛后，
// 子组件的 __dirNodeMap 与宿主更新点表都不得残留已销毁节点；
// 同时守「销毁时自动释放 @computed」——否则长命上游信号的 links 会把实例钉住
import { CompElem, Template, computed, forEach, h, html, ifTrue, prop, signal, state, tag } from 'compelem'

@tag('td-cell', true)
export class TdCell extends CompElem {
  @prop({ type: String }) k = ''

  render(): Template {
    // 内部带一个结构指令，确保子组件自己也有 __dirNodeMap 条目
    return h`<span class="v">${ifTrue(true, () => h`<i class="i">${this.k}</i>`)}</span>`
  }
}

// 长命上游：模块级 signal，生命周期长于任何组件实例
const upstream = signal(1)
let computedRuns = 0

@tag('td-comp', true)
export class TdComp extends CompElem {
  @computed
  get doubled(): number {
    computedRuns++
    return upstream.value * 2
  }

  render(): Template {
    return h`<b class="d">${this.doubled}</b>`
  }
}

@tag('td-host', true)
export class TdHost extends CompElem {
  @state list: string[] = ['a', 'b', 'c']
  @state raw = '<td-cell k="x"></td-cell>'
  @state rawText = '<td-cell k="t"></td-cell>'
  @state cond = true

  render(): Template {
    return h`<div>
      <div class="rows">${forEach(
        this.list,
        (k: string) => k,
        // 行根是普通元素：嵌套组件没有对应更新点，只能靠子树扫描销毁
        (k: string) => h`<div class="row-wrap"><td-cell class="row" k="${k}"></td-cell></div>`
      )}</div>
      <div class="raw" ${html(this.raw)}></div>
      <div class="rawtext">${html(this.rawText)}</div>
      <div class="cond">${ifTrue(this.cond, () => h`<td-cell class="c" k="c"></td-cell>`)}</div>
      <td-comp class="cpt"></td-comp>
    </div>`
  }
}

;(window as any).__td = {
  upstream,
  get runs() {
    return computedRuns
  }
}
;(window as any).__ready = true
