import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('css 模板与 insertStyleSheet：实例隔离、同调用点去重、静态共享、动态 getter 兜底、销毁后清理', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'css')

  const out = await page.evaluate(() => (window as any).__cssRun())

  // A) 两实例的 insertStyleSheet 互不影响
  expect(out.a.box1Color).toBe('rgb(255, 0, 0)')
  expect(out.a.box2Color).toBe('rgb(0, 0, 255)')
  expect(out.a.sheetsDiffer).toBe(true)

  // B) 同调用点重复调用 5 次：仍是同一张 sheet，文本更新到最新，另一个实例不受影响
  expect(out.b.adoptedCount).toBe(1)
  expect(out.b.sameSheet).toBe(true)
  expect(out.b.colorAfter).toBe('rgb(0, 128, 0)')
  expect(out.b.box2Unaffected).toBe('rgb(0, 0, 255)')
  expect(out.b.sheetText).toContain('green')

  // C) 静态模板跨实例共享同一张 sheet，且 devtools 能查到 scopes
  expect(out.c.declFound).toBe(true)
  expect(out.c.scopes).toEqual(['inner'])
  expect(out.c.inst1Adopts).toBe(true)
  expect(out.c.inst2Adopts).toBe(true)
  expect(out.c.weight).toBe('700')

  // D) 静态 getter 返回带插值的 css：devtools 仍能拿到 sheet 与 scopes，样式真的进了 shadow
  expect(out.d.coreAvailable).toBe(true)
  expect(out.d.sheetFound).toBe(true)
  expect(out.d.scopes).toEqual(['inner'])
  expect(out.d.liveInShadow).toBe(true)
  expect(out.d.color).toBe('rgb(128, 0, 128)')

  // E) 模板语义
  expect(out.e.dynamicFlag).toBe(true)
  expect(out.e.freshInstances).toBe(true)
  expect(out.e.freshText).toBe(true)
  expect(out.e.staticCached).toBe(true)
  expect(out.e.noToString).toBe(true)

  // F) 销毁后再 insertStyleSheet 返回 null，元素已摘除
  expect(out.f.insertAfterDestroy).toBe(null)
  expect(out.f.detached).toBe(true)
  expect(out.f.isDestroyed).toBe(true)

  expect(errors).toEqual([])
})
