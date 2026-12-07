// model 指令的 input 适配 + watch 选项（deep / immediate / once / 子类继承）
import { CompElem, Template, h, model, state, tag, watch } from 'compelem'

const wait = (ms = 80) => new Promise((r) => setTimeout(r, ms))
const host = () => document.getElementById('host')!
async function mount(el: HTMLElement) {
  host().appendChild(el)
  await wait()
  return el as any
}

// ── A) radio 组：标量模型 + 切换时取消旧项
@tag('mw-radio', true)
export class MwRadio extends CompElem {
  @state color = 'red'
  setColor(v: string) {
    this.color = v
  }
  render(): Template {
    return h`<div>
      <input type="radio" name="c" value="red" ${model(this.color)} />
      <input type="radio" name="c" value="green" ${model(this.color)} />
      <input type="radio" name="c" value="blue" ${model(this.color)} />
    </div>`
  }
}

// ── B) checkbox value="1" 往返（守卫卡死回归点）
@tag('mw-check', true)
export class MwCheck extends CompElem {
  @state n = true
  setN(v: boolean) {
    this.n = v
  }
  render(): Template {
    return h`<input id="cb" type="checkbox" value="1" ${model(this.n)} />`
  }
}

// ── C) watch 选项：deep / immediate / once，以及子类继承父类 watch
export const WREC: any[] = []

@tag('mw-parent', true)
export class MwParent extends CompElem {
  @state title = 'T'
  @state onceK = 0
  @state deepObj = { n: { v: 1 } }

  @watch('deepObj', { deep: true, immediate: true })
  onDeep(nv: any) {
    WREC.push(['p:deep', nv.n.v])
  }

  @watch('onceK', { immediate: true, once: true })
  onOnce(nv: number) {
    WREC.push(['p:once', nv])
  }

  @watch('title')
  onTitle(nv: string, ov: string) {
    WREC.push(['p:title', nv, ov])
  }

  render(): Template {
    return h`<div>${this.title}</div>`
  }
}

@tag('mw-child', true)
export class MwChild extends MwParent {
  @watch('title')
  onTitleChild(nv: string) {
    WREC.push(['c:title', nv])
  }
}

export function grpModel() {
  const a = document.createElement('mw-radio') as MwRadio
  host().appendChild(a)
  return wait().then(() => {
    const radios = [...a.shadowRoot!.querySelectorAll('input')] as HTMLInputElement[]
    const [red, green, blue] = radios
    const init = { redChecked: red.checked, color: a.color }

    green.checked = true
    green.dispatchEvent(new Event('change', { bubbles: true }))
    return wait().then(() => {
      const afterPick = { color: a.color, oldCancelled: !red.checked }
      a.setColor('blue')
      return wait().then(() => {
        const b = document.createElement('mw-check') as MwCheck
        host().appendChild(b)
        return wait().then(() => {
          const cb = b.shadowRoot!.querySelector('#cb') as HTMLInputElement
          const checkInit = cb.checked
          cb.checked = false
          cb.dispatchEvent(new Event('change', { bubbles: true }))
          return wait().then(() => {
            const modelFalse = b.n
            b.setN(true)
            return wait().then(() => ({
              init,
              afterPick,
              programmatic: { blue: blue.checked, green: !green.checked, red: !red.checked },
              checkInit,
              modelFalse,
              recheck: cb.checked
            }))
          })
        })
      })
    })
  })
}

export async function grpWatch() {
  WREC.length = 0
  const p = await mount(document.createElement('mw-parent'))
  const init = WREC.slice()

  p.title = 'T2'
  await wait()
  const afterTitle = WREC.slice()

  p.onceK = 1
  await wait()
  p.onceK = 2
  await wait()
  const afterOnce = WREC.slice()

  // deep 只是「整体引用变化时按 JSON 深比较决定是否触发」：
  // 就地改嵌套字段不会写信号，任何 effect 都观测不到；缓存的仍是上一次触发时的内容
  p.deepObj.n.v = 9
  await wait()
  const afterDeepMutate = WREC.filter((e) => e[0] === 'p:deep').length

  // 换成与缓存内容相同的新引用 → 不触发
  p.deepObj = { n: { v: 1 } }
  await wait()
  const afterSameRef = WREC.filter((e) => e[0] === 'p:deep').length

  // 换成内容不同的新引用 → 触发
  p.deepObj = { n: { v: 10 } }
  await wait()
  const afterNewValue = WREC.filter((e) => e[0] === 'p:deep').length

  WREC.length = 0
  const c = await mount(document.createElement('mw-child'))
  c.title = 'T3'
  await wait()
  return { init, afterTitle, afterOnce, afterDeepMutate, afterSameRef, afterNewValue, child: WREC.slice() }
}

;(window as any).__mw = { grpModel, grpWatch }
;(window as any).__ready = true
