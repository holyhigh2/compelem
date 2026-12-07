import { describe, expect, it } from 'vitest'
import { t2s, wClass, wStyle, wText } from '../src/render/write'

describe('t2s - 值 → 文本', () => {
  it('null / undefined → 空串', () => {
    expect(t2s(null)).toBe('')
    expect(t2s(undefined)).toBe('')
  })

  it('保留 -0 的符号', () => {
    expect(t2s(-0)).toBe('-0')
    expect(t2s(0)).toBe('0')
  })

  it('字符串 / 数字 / 布尔 / symbol', () => {
    expect(t2s('a')).toBe('a')
    expect(t2s(12)).toBe('12')
    expect(t2s(false)).toBe('false')
    expect(t2s(Symbol('s'))).toBe('Symbol(s)')
  })

  it('函数不字符串化（源码不进 DOM）', () => {
    expect(t2s(() => 'x')).toBe('')
    expect(t2s(function namedFn() { return 1 })).toBe('')
  })

  it('普通对象保持 [object Object]（与 Lit 一致）', () => {
    expect(t2s({ a: 1 })).toBe('[object Object]')
  })
})

describe('写入通道不落函数源码', () => {
  it('wText 把函数写成空串', () => {
    const el = document.createElement('span')
    el.textContent = 'old'
    wText(el, () => 'x')
    expect(el.textContent).toBe('')
  })

  it('wClass 把函数写成空 class', () => {
    const el = document.createElement('div')
    el.className = 'old'
    wClass(el, () => 'x')
    expect(el.className).toBe('')
  })

  it('wStyle 把函数写成空 style', () => {
    const el = document.createElement('div')
    el.setAttribute('style', 'color:red')
    wStyle(el, () => 'x')
    expect(el.getAttribute('style') ?? '').toBe('')
  })

  it('对象在文本通道保留 [object Object]（行为不变，仅 DEV 提示）', () => {
    const el = document.createElement('span')
    wText(el, { a: 1 })
    expect(el.textContent).toBe('[object Object]')
  })
})
