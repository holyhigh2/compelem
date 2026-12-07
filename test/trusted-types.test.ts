// Trusted Types：策略惰性创建、策略名、失败降级
import { afterEach, expect, test, vi } from 'vitest'

const g = globalThis as any

afterEach(() => {
  delete g.trustedTypes
  vi.resetModules()
})

async function load() {
  vi.resetModules()
  return import('../src/render/safe-html')
}

test('无 trustedTypes：按裸字符串写入 innerHTML', async () => {
  const m = await load()
  const el: any = { innerHTML: '' }
  m.setHTML(el, '<b>x</b>')
  expect(el.innerHTML).toBe('<b>x</b>')
})

test('有 trustedTypes：写入的是策略 createHTML 的产物，策略名固定为 compelem', async () => {
  const created: Array<{ name: string; rules: any }> = []
  g.trustedTypes = {
    createPolicy(name: string, rules: any) {
      created.push({ name, rules })
      return { createHTML: (s: string) => ({ __trusted: s, ...rules }) }
    },
  }
  const m = await load()
  const el: any = { innerHTML: '' }
  m.setHTML(el, '<i>y</i>')
  expect(created.length).toBe(1)
  expect(created[0].name).toBe('compelem')
  expect(typeof created[0].rules.createHTML).toBe('function')
  expect(el.innerHTML.__trusted).toBe('<i>y</i>')

  // 策略只创建一次（后续写入复用）
  m.setHTML(el, '<i>z</i>')
  expect(created.length).toBe(1)
})

test('策略创建失败：退回裸字符串写入，不让组件建树整体崩', async () => {
  g.trustedTypes = {
    createPolicy() {
      throw new TypeError('policy not allowed')
    },
  }
  const m = await load()
  const el: any = { innerHTML: '' }
  expect(() => m.setHTML(el, '<p>ok</p>')).not.toThrow()
  expect(el.innerHTML).toBe('<p>ok</p>')
})
