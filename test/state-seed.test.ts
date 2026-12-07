import { describe, expect, it } from 'vitest'
import { CompElem } from '../src/CompElem'
import { signal } from '../src/signal'

/**
 * `@state page = this.pageSize` 的播种依赖编译器产出的
 * `__ce_static__.states[<name>].prop`（当前编译器 0.30.0-beta.13 仍产出该键）。
 * 运行时必须在 props 落定后按它深拷贝，否则播种值静默变成 undefined。
 *
 * 这里用最小静态元数据模拟编译产物，不依赖编译器即可覆盖该契约。
 */
class SeedNumber extends CompElem {
  static __ce_static__ = {
    props: { pageSize: { type: Number } },
    states: { page: { prop: 'pageSize' } },
    noView: true,
  } as any

  constructor() {
    super()
    // 编译器会为每个 state 注入信号；手工建出等价物
    ;(this as any).__s.page = signal(undefined)
  }

  get page() {
    return (this as any).__s.page.value
  }
}
customElements.define('test-state-seed-number', SeedNumber)

class SeedObject extends CompElem {
  static __ce_static__ = {
    props: { rows: { type: Object } },
    states: { view: { prop: 'rows' } },
    noView: true,
  } as any

  constructor() {
    super()
    ;(this as any).__s.view = signal(undefined)
  }

  get view() {
    return (this as any).__s.view.value
  }
}
customElements.define('test-state-seed-object', SeedObject)

class MixedTypeProp extends CompElem {
  static observedAttributes = ['mode']
  static __ce_static__ = {
    props: { mode: { type: [String, Number] } },
    noView: true,
  } as any
}
customElements.define('test-mixed-type-prop', MixedTypeProp)

class NumberOnlyProp extends CompElem {
  static observedAttributes = ['page-size']
  static __ce_static__ = {
    props: { pageSize: { type: Number } },
    noView: true,
  } as any
}
customElements.define('test-number-only-prop', NumberOnlyProp)

describe('@state 播种（兼容编译产物）', () => {
  it('props 落定后按 prop 播种（含类型转换）', () => {
    const el = document.createElement('test-state-seed-number') as SeedNumber
    el.setAttribute('page-size', '7')
    ;(el as any).setup()
    expect(el.page).toBe(7)
  })

  it('对象值深拷贝，不与源 prop 共享引用', () => {
    const rows = { a: 1 }
    const el = document.createElement('test-state-seed-object') as SeedObject
    ;(el as any).updateProps({ rows })
    ;(el as any).setup()
    expect(el.view).toEqual({ a: 1 })
    expect(el.view).not.toBe(rows)
  })

  it('没有 prop 播种时保持 undefined', () => {
    const el = document.createElement('test-state-seed-number') as SeedNumber
    ;(el as any).setup()
    expect(el.page).toBe(undefined)
  })
})

describe('prop 的 "undefined" 字面量', () => {
  it('type 含 String 时保留原文', () => {
    const el = document.createElement('test-mixed-type-prop') as any
    el.setup()
    el.setAttribute('mode', 'undefined')
    expect(el.__s.mode.value).toBe('undefined')
  })

  it('纯 Number prop 视为无值', () => {
    const el = document.createElement('test-number-only-prop') as any
    el.setup()
    el.setAttribute('page-size', 'undefined')
    expect(el.__s.pageSize.value).not.toBe('undefined')
  })
})
