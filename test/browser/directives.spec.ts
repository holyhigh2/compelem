import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('初值 undefined → 首个真值：ifTrue / ifElse 的子视图必须插进来（往返也要对）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'directives')

  const seq = await page.evaluate(() => (window as any).__dg.ifTrueCycle())
  expect(seq, 'undefined→真值→undefined→真值').toEqual([false, true, false, true])

  const els = await page.evaluate(() => (window as any).__dg.elseCycle())
  expect(els, 'ifElse：先 falsy 分支，再切换').toEqual(['no', 'yes', 'no'])

  expect(errors).toEqual([])
})

test('初值 undefined → 首个真值：show 与 html 也要真正生效', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'directives')

  const show = await page.evaluate(() => (window as any).__dg.showCycle())
  expect(show[0]).toBe('none')
  expect(show[1]).not.toBe('none')
  expect(show[2]).toBe('none')

  const html = await page.evaluate(() => (window as any).__dg.htmlCycle())
  expect(html[0]).toBe('')
  expect(html[1]).toContain('class="x"')
  expect(html[2]).toBe('')

  expect(errors).toEqual([])
})

test('styles 的数值 0 是有效值：既不能丢，也不能把上一轮声明移除', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'directives')

  const r = await page.evaluate(() => (window as any).__dg.stylesCycle())
  expect(r.seq, '0.5 → 0 → 0.5').toEqual(['0.5', '0', '0.5'])
  expect(r.zero, '初值就是 0 时也要写进 style').toEqual({ opacity: '0', width: '10px' })

  expect(errors).toEqual([])
})
