// @tag 的 shadow 配置面：closed 全链路（渲染/事件/@query/样式）、delegatesFocus、
// serializable+clonable（DSD 序列化前提）、closed + 插槽
import { CompElem, Csscope, Template, css, csscope, h, prop, query, slot, state, tag } from 'compelem'

export const out: Record<string, any> = {}
const host = () => document.getElementById('host')!

// ── A) closed：shadowRoot 恒 null，框架内部持有 root
@tag('ox-closed', { immediate: true, shadow: { mode: 'closed' } })
export class OxClosed extends CompElem {
  @state n = 0
  @query('.v') v!: HTMLElement | undefined

  @csscope(Csscope.INNER)
  static get css() {
    return css`.v { color: rgb(1, 2, 3); }`
  }

  render(): Template {
    return h`<div class="v" @click="${() => this.n++}">n=${this.n}</div>`
  }
}

// ── B) delegatesFocus：点宿主把焦点交给内部第一个可聚焦元素
@tag('ox-focus', { immediate: true, shadow: { delegatesFocus: true } })
export class OxFocus extends CompElem {
  render(): Template {
    return h`<div><span>前</span><input class="i" /></div>`
  }
}

// ── C) serializable + clonable：getHTML() / cloneNode 可序列化 shadow
@tag('ox-dsd', { immediate: true, shadow: { mode: 'open', serializable: true, clonable: true } })
export class OxDsd extends CompElem {
  @prop label = 'L'
  render(): Template {
    return h`<p class="d">${this.label}</p>`
  }
}

// ── D) closed + 函数型插槽：宿主 closed，插槽内容照常落地（light DOM slotted）
@tag('ox-closed-slot', { immediate: true, shadow: { mode: 'closed' } })
export class OxClosedSlot extends CompElem {
  render(): Template {
    return h`<section><slot name="body"></slot></section>`
  }
}

@tag('ox-slot-host', true)
export class OxSlotHost extends CompElem {
  render(): Template {
    return h`<ox-closed-slot>${slot(() => h`<b class="s">slotted</b>`, 'body')}</ox-closed-slot>`
  }
}

// ── E) 无 render（noView）：没有 shadow 可配，选项被忽略且有一次性提示
@tag('ox-plain', { immediate: true, shadow: { mode: 'closed', delegatesFocus: true } })
export class OxPlain extends CompElem {
  @state n = 0
}

export function run() {
  // closed 下拿 root 只能走内部句柄（白盒测试；业务代码面没有这个入口）
  const rootOf = (el: any): ShadowRoot => el._shadowRoot()

  // A
  const a = document.createElement('ox-closed') as OxClosed
  host().appendChild(a)
  const before = rootOf(a).querySelector('.v')!.textContent
  ;(rootOf(a).querySelector('.v') as HTMLElement).click()

  out.a = {
    shadowRootNull: a.shadowRoot === null,
    hasRoot: !!a._shadowRoot(),
    mode: (rootOf(a) as any)?.mode,
    before,
    after: rootOf(a).querySelector('.v')!.textContent,
    queryWorks: !!a.v && a.v === rootOf(a).querySelector('.v'),
    color: getComputedStyle(rootOf(a).querySelector('.v')!).color,
    styleCount: rootOf(a).querySelectorAll('style').length,
    adopted: rootOf(a).adoptedStyleSheets.length
  }

  // B
  const b = document.createElement('ox-focus') as OxFocus
  host().appendChild(b)
  b.focus()

  out.b = {
    hostIsActive: document.activeElement === b,
    innerIsActive: rootOf(b).activeElement === rootOf(b).querySelector('.i'),
    innerTag: (rootOf(b).activeElement as HTMLElement)?.tagName
  }

  // C
  const c = document.createElement('ox-dsd') as OxDsd
  c.setAttribute('label', 'X')
  host().appendChild(c)
  const cloned = c.cloneNode(true) as OxDsd

  out.c = {
    hasGetHTML: typeof (c as any).getHTML === 'function',
    // 序列化资格靠 root 的 serializable 标记，但仍需显式要求包含可序列化 root
    html: typeof (c as any).getHTML === 'function'
      ? (c as any).getHTML({ serializableShadowRoots: true })
      : '',
    cloneHasShadow: !!cloned.shadowRoot,
    cloneText: cloned.shadowRoot?.querySelector('.d')?.textContent ?? null
  }

  // D
  const d = document.createElement('ox-slot-host') as OxSlotHost
  host().appendChild(d)
  const inner = rootOf(d).querySelector('ox-closed-slot') as OxClosedSlot

  out.d = {
    childClosed: inner.shadowRoot === null,
    hasRoot: !!inner._shadowRoot(),
    slotted: (rootOf(inner).querySelector('slot') as HTMLSlotElement)
      .assignedElements()
      .map((n) => n.textContent)
  }

  // E) noView：不建 shadow、不崩，DEV 下每个类只提示一次
  const warns: string[] = []
  const origWarn = console.warn
  console.warn = (...a: any[]) => {
    warns.push(a.map(String).join(' '))
    origWarn.apply(console, a as any)
  }
  try {
    const e1 = document.createElement('ox-plain') as OxPlain
    const e2 = document.createElement('ox-plain') as OxPlain
    host().append(e1, e2)
    out.e = {
      rootUndefined: e1._shadowRoot(),
      shadowRootNull: e1.shadowRoot === null,
      text: e1.textContent,
      childCount: e1.childNodes.length,
      // 两个实例、同一个类：提示只出现一次
      noViewWarns: warns.filter((w) => w.includes('noView')).length,
      sameSchema: e2._shadowRoot() === undefined
    }
  } finally {
    console.warn = origWarn
  }

  return out
}

;(window as any).__shadowRun = run
;(window as any).__ready = true
