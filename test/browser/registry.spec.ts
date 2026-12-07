import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('注册表用无原型对象：constructor / toString / __proto__ 不会被当成已注册组件', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'registry')

  const reg = await page.evaluate(() => (window as any).__registry)
  expect(reg.tagProto).toBeNull()
  expect(reg.compProto).toBeNull()
  expect(reg.ctorTag).toBeUndefined()
  expect(reg.toStringComp).toBeUndefined()
  expect(reg.protoTag).toBeUndefined()

  expect(errors).toEqual([])
})

test('@csscope 求值静态 getter 时 this 指向类本身（可读静态字段）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'registry')

  const res = await page.evaluate(() => {
    const el = document.querySelector('#cs') as any
    const sr: ShadowRoot = el.shadowRoot
    const div = sr.querySelector('.x') as HTMLElement
    return {
      sheets: sr.adoptedStyleSheets.length,
      color: getComputedStyle(div).color,
    }
  })
  expect(res.sheets).toBeGreaterThan(0)
  expect(res.color).toBe('rgb(1, 2, 3)')

  expect(errors).toEqual([])
})
