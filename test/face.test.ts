import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CompElem } from '../src/CompElem'

/**
 * happy-dom 不实现 `ElementInternals`，这里只替换 `attachInternals` 本身：
 * 我们要验证的是「基类什么时候 attach、attach 之后怎么透出」，
 * 而不是浏览器里 setFormValue/setValidity 的真实表单语义（那需要真浏览器，属 harness 探针范畴）。
 */
const proto = HTMLElement.prototype as any
const originalAttach = proto.attachInternals

function installStub(): void {
  proto.attachInternals = function attachInternalsStub() {
    return { setFormValue() {}, setValidity() {}, form: null }
  }
}

beforeEach(() => {
  installStub()
})

afterEach(() => {
  if (originalAttach === undefined) delete proto.attachInternals
  else proto.attachInternals = originalAttach
})

class FaceField extends CompElem {
  static formAssociated = true
  resetCalls = 0
  formResetCallback() {
    this.resetCalls++
  }
}
customElements.define('test-face-field', FaceField)

class PlainField extends CompElem {}
customElements.define('test-face-plain', PlainField)

class SafeThrowingField extends CompElem {
  static formAssociated = true
}
customElements.define('test-face-safe', SafeThrowingField)

describe('FACE（表单关联）', () => {
  it('声明 formAssociated 的组件拿到 internals', () => {
    const el = document.createElement('test-face-field') as FaceField
    expect(el.internals).toBeDefined()
    expect(typeof el.internals!.setFormValue).toBe('function')
  })

  it('未声明 formAssociated 的组件不 attach', () => {
    const el = document.createElement('test-face-plain') as PlainField
    expect(el.internals).toBeUndefined()
  })

  it('环境不支持 attachInternals 时静默为 undefined', () => {
    delete proto.attachInternals
    try {
      const el = document.createElement('test-face-safe') as SafeThrowingField
      expect(el.internals).toBeUndefined()
    } finally {
      installStub()
    }
  })

  it('attachInternals 抛错不阻断构造', () => {
    proto.attachInternals = () => {
      throw new Error('boom')
    }
    try {
      const el = document.createElement('test-face-safe') as SafeThrowingField
      expect(el.internals).toBeUndefined()
    } finally {
      installStub()
    }
  })

  it('四个 form 钩子在基类上都是可覆盖的空实现', () => {
    const el = document.createElement('test-face-field') as FaceField
    const base: any = new PlainField()
    for (const name of ['formAssociatedCallback', 'formDisabledCallback', 'formResetCallback', 'formStateRestoreCallback']) {
      expect(typeof (base as any)[name]).toBe('function')
      expect(() => (base as any)[name]()).not.toThrow()
    }
    // 覆盖生效
    el.formResetCallback()
    expect(el.resetCalls).toBe(1)
  })

  it('销毁后 internals 释放', () => {
    const el = document.createElement('test-face-safe') as SafeThrowingField
    expect(el.internals).toBeDefined()
    el.destroy()
    expect(el.internals).toBeUndefined()
  })
})
