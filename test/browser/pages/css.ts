// css 模板语义：动态/静态分流、实例隔离、同调用点去重、devtools 声明查询、销毁后清理
import { CompElem, Csscope, css, csscope, h, prop, tag } from 'compelem'

export const out: Record<string, any> = {}

const rgb = (el: Element | null) => (el ? getComputedStyle(el).color : 'NO_EL')

@tag('dyn-box', true)
export class DynBox extends CompElem {
  @prop color = 'red'
  lastSheet: CSSStyleSheet | null = null

  mounted() {
    this.paint(this.color)
  }

  paint(c: string) {
    this.lastSheet = this.insertStyleSheet(css`.t { color: ${c}; }`)
    return this.lastSheet
  }

  render() {
    return h`<span class="t">X</span>`
  }
}

const SHARED = css`.s { font-weight: 700; }`

@tag('static-box', true)
export class StaticBox extends CompElem {
  @csscope(Csscope.INNER)
  static get css() {
    return SHARED
  }

  render() {
    return h`<span class="s">S</span>`
  }
}

let dynColor = 'purple'

@tag('dyn-scope-box', true)
export class DynScopeBox extends CompElem {
  @csscope(Csscope.INNER)
  static get css() {
    return css`.d { color: ${dynColor}; }`
  }

  render() {
    return h`<span class="d">D</span>`
  }
}

export function run() {
  const core = (globalThis as any).__COMPELEM_ECOSYSTEM__?.core

  // A) 两实例的 insertStyleSheet 互不影响
  const b1 = document.createElement('dyn-box') as DynBox
  const b2 = document.createElement('dyn-box') as DynBox
  b2.setAttribute('color', 'blue')
  document.body.append(b1, b2)
  out.a = {
    box1Color: rgb(b1.shadowRoot!.querySelector('.t')),
    box2Color: rgb(b2.shadowRoot!.querySelector('.t')),
    sheetsDiffer: b1.lastSheet !== b2.lastSheet,
    box1Sheets: b1.shadowRoot!.adoptedStyleSheets.length
  }

  // B) 同调用点重复调用：sheet 复用 + 文本更新
  const sheets: Array<CSSStyleSheet | null> = []
  for (let i = 0; i < 5; i++) sheets.push(b1.paint('green'))
  out.b = {
    adoptedCount: b1.shadowRoot!.adoptedStyleSheets.length,
    sameSheet: sheets.every((s) => s === sheets[0]),
    colorAfter: rgb(b1.shadowRoot!.querySelector('.t')),
    box2Unaffected: rgb(b2.shadowRoot!.querySelector('.t')),
    sheetText: ((sheets[0] as CSSStyleSheet).cssRules[0] as CSSStyleRule).cssText
  }

  // C) 静态模板跨实例共享同一张 sheet
  const s1 = document.createElement('static-box') as StaticBox
  const s2 = document.createElement('static-box') as StaticBox
  document.body.append(s1, s2)
  const staticDecl = core?.cssScopeDecls(StaticBox)?.[0]
  const sharedSheet = staticDecl?.sheet
  out.c = {
    declFound: !!staticDecl,
    scopes: staticDecl?.scopes,
    inst1Adopts: !!sharedSheet && s1.shadowRoot!.adoptedStyleSheets.includes(sharedSheet),
    inst2Adopts: !!sharedSheet && s2.shadowRoot!.adoptedStyleSheets.includes(sharedSheet),
    weight: getComputedStyle(s1.shadowRoot!.querySelector('.s')!).fontWeight
  }

  // D) devtools 对「静态 getter 里返回动态 css」的兜底
  const d1 = document.createElement('dyn-scope-box') as DynScopeBox
  document.body.append(d1)
  const dynDecl = core?.cssScopeDecls(DynScopeBox)?.[0]
  out.d = {
    coreAvailable: !!core,
    text: dynDecl?.text,
    sheetFound: !!dynDecl?.sheet,
    scopes: dynDecl?.scopes,
    liveInShadow: !!dynDecl?.sheet && d1.shadowRoot!.adoptedStyleSheets.includes(dynDecl.sheet),
    color: rgb(d1.shadowRoot!.querySelector('.d'))
  }

  // E) css 模板本身：dynamic 标识、含插值每次新实例、无插值缓存、无 toString
  const mk = (x: string) => css`x { v: ${x}; }`
  const mkS = () => css`x { v: 1; }`
  const t1 = mk('one')
  const t2 = mk('two')
  out.e = {
    dynamicFlag: t1.dynamic === true && mkS().dynamic === false,
    freshInstances: t1 !== t2,
    freshText: t1.getCssText().includes('one') && t2.getCssText().includes('two'),
    staticCached: mkS() === mkS(),
    noToString: String(t1) === '[object Object]'
  }

  // F) 销毁后再 insertStyleSheet：落定路径无异常，返回 null
  b1.destroy()
  out.f = {
    insertAfterDestroy: b1.paint('black'),
    detached: !b1.isConnected,
    isDestroyed: b1.isDestroyed
  }

  return out
}

;(window as any).__cssRun = run
;(window as any).__ready = true
