import { expect, test } from '@playwright/test'
import { click, listenerTypes, open, watchErrors } from './helpers'

const updates = (page: any) => page.evaluate(() => (document.querySelector('#p') as any).updates)

const texts = (page: any) =>
  page.evaluate(() =>
    ['#ta', '#tb', '#tc'].map((s) => document.querySelector('#p')!.shadowRoot!.querySelector(s)!.textContent)
  )

test('一次事件里的多次 state 写入只 flush 一轮', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const before = await updates(page)
  await click(page, '#p', '#go')
  await expect.poll(() => texts(page)).toEqual(['1', '1', '1'])
  expect((await updates(page)) - before).toBe(1)

  // 再点一次，确认不是只有首轮合并
  const before2 = await updates(page)
  await click(page, '#p', '#go')
  await expect.poll(() => texts(page)).toEqual(['2', '2', '2'])
  expect((await updates(page)) - before2).toBe(1)

  expect(errors).toEqual([])
})

test('多根模板的第二个根也走 shadowRoot 委托，按钮上没有自有监听', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  await click(page, '#m', '#b1')
  await click(page, '#m', '#b2')
  const hits = () => page.evaluate(() => document.querySelector('#m')!.shadowRoot!.querySelector('#hits')!.textContent)
  await expect.poll(hits).toBe('2')

  expect(await listenerTypes(page, `document.querySelector('#m').shadowRoot`)).toContain('click')
  expect(await listenerTypes(page, `document.querySelector('#m').shadowRoot.querySelector('#b2')`)).not.toContain('click')

  expect(errors).toEqual([])
})

test('嵌套 mutate.tree：内层变动时内外各派发一次', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const nested = await page.evaluate(() => (window as any).__eventsApi.nested())
  expect(nested, '内层文本变动：内外各 1 次，不重复').toEqual({ outerN: 1, innerN: 1 })

  expect(errors).toEqual([])
})

test('slotChange 扇出：只往一个具名插槽塞节点时只派发该槽', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const r = await page.evaluate(() => (window as any).__eventsApi.fanout())
  expect(r.events.length).toBeGreaterThan(0)
  expect(r.events.every((n: string) => n === 'a')).toBe(true)

  expect(errors).toEqual([])
})

test('SVG 元素上的委托事件也要触发（注册侧不区分命名空间）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const r = await page.evaluate(() => (window as any).__eventsApi.svg())
  expect(r.afterSvg, '<circle @click> 命中 1 次').toBe(1)
  expect(r.afterBtn, '同组件 <button @click> 再 +10').toBe(11)

  expect(errors).toEqual([])
})

test('forEach 行事件走 shadowRoot 委托：首屏与增量新增的行节点都没有自有监听', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const r = await page.evaluate(() => (window as any).__eventsApi.eachEvents())
  expect(r.hits, '增量新增行的事件可触发').toBe(1)

  // 首屏批次与 reconcileEach add 分支的节点都必须落到委托（行上无 click 监听）
  expect(
    await listenerTypes(page, `document.querySelector('each-event-probe').shadowRoot.querySelector('#r-a')`)
  ).not.toContain('click')
  expect(
    await listenerTypes(page, `document.querySelector('each-event-probe').shadowRoot.querySelector('#r-d')`)
  ).not.toContain('click')
  expect(await listenerTypes(page, `document.querySelector('each-event-probe').shadowRoot`)).toContain('click')

  expect(errors).toEqual([])
})

test('.once + 键盘过滤：不匹配的按键不消耗监听', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const r = await page.evaluate(() => (window as any).__eventsApi.onceKey())
  expect(r.afterOther, '按 a 不触发').toBe(0)
  expect(r.afterEnter, '按 Enter 触发一次').toBe(1)
  expect(r.afterSecondEnter, '第二次 Enter 不再触发（once 生效）').toBe(1)

  expect(errors).toEqual([])
})

test('@event 的 targetFn 返回 Promise：出可读报错，不抛 TypeError', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'events')

  const r = await page.evaluate(() => (window as any).__eventsApi.eventPromise())
  expect(r.warns.join('\n')).toContain('不支持 Promise')
  expect(r.n, '不注册任何处理器').toBe(0)
  // 这里唯一允许的 console 错误就是那条可读报错
  expect(errors.every((e) => e.includes('不支持 Promise'))).toBe(true)
})
