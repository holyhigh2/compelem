import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

/**
 * 人工看板的冒烟用例。
 *
 * 页面本身是给人看的（`/pages/playground.html`），这里只守两件事：
 * 它引用的探针读数与框架的真实行为一致、且没有报错 —— 否则看板会静默腐烂成
 * 一份「看起来在演示、其实早就不成立」的说明书。
 */
test('人工看板：探针读数与框架行为一致', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'playground')

  const tags = ['pg-list-plain', 'pg-list-detached', 'pg-flip', 'pg-show', 'pg-slotbox', 'pg-secret']
  const mounted = await page.evaluate(
    (list: string[]) => list.map((t) => !!document.querySelector(t) && !!(document.querySelector(t) as any).renderRoot),
    tags
  )
  expect(mounted).toEqual(tags.map(() => true))

  // show：隐藏后先淡出，display 仍是 block 且带 data-ce-leaving；落定之后才 none
  await page.evaluate(() => (window as any).__pg.click('btn-show'))
  await page.waitForTimeout(250)
  expect(await page.evaluate(() => (window as any).__pg.out.show)).toEqual({ display: 'block', leaving: true })
  await page.waitForTimeout(1100)
  expect(await page.evaluate(() => (window as any).__pg.out.show)).toEqual({ display: 'none', leaving: false })

  // closed + delegatesFocus：页面读不到 root，焦点却自动落到内部第一个 input
  await page.evaluate(() => (window as any).__pg.click('btn-focus'))
  await page.waitForTimeout(200)
  expect(await page.evaluate(() => (window as any).__pg.out.secret)).toEqual({
    shadowRootIsNull: true,
    hasContent: true,
    hostIsActive: true,
    innerActive: 'INPUT'
  })

  // 插槽样式作用域：shadow 内的 .slotted 对 slotted 内容无效，document 层规则生效
  expect(await page.evaluate(() => (window as any).__pg.out.slot)).toEqual({
    shadowColor: 'rgb(200, 20, 20)',
    lightColor: 'rgb(0, 130, 60)'
  })

  // 离场占位：无脱流的列表在离场期间纹丝不动，落定瞬间才跳；有脱流的列表立刻开始补位
  // 用 offsetTop 而不是 getBoundingClientRect：后者会被滚动与滚动锚定带偏
  const lastRowTop = (sel: string) =>
    page.evaluate((s: string) => {
      const host = document.querySelector(s) as any
      const rows = [...host.shadowRoot.querySelectorAll('.row')] as HTMLElement[]
      return rows[rows.length - 1].offsetTop
    }, sel)

  const plainBefore = await lastRowTop('#plain')
  const detBefore = await lastRowTop('#detached')
  await page.evaluate(() => {
    const pg = (window as any).__pg
    pg.click('btn-plain')
    pg.click('btn-detached')
  })
  await page.waitForTimeout(250)
  const plainDuring = await lastRowTop('#plain')
  const detDuring = await lastRowTop('#detached')
  await page.waitForTimeout(1100)
  const plainAfter = await lastRowTop('#plain')
  const detAfter = await lastRowTop('#detached')

  expect(plainDuring).toBe(plainBefore)
  expect(plainAfter).toBeLessThan(plainBefore)
  expect(detDuring).toBeLessThan(detBefore)
  expect(detAfter).toBe(plainAfter)

  expect(errors).toEqual([])
})

test('人工看板：换分支 / 换内容 / emit-native / refreshing / 阶梯', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'playground')

  // 换分支：无脱流的新分支在落定瞬间左移；有脱流的不动
  const paneLeft = (sel: string) =>
    page.evaluate((s: string) => {
      const host = document.querySelector(s) as any
      const pane = [...host.shadowRoot.querySelectorAll('.pane')].find(
        (n: Element) => !n.hasAttribute('data-ce-leaving')
      ) as HTMLElement
      return Math.round(pane.getBoundingClientRect().left)
    }, sel)

  const bBefore = { plain: await paneLeft('#branch-plain'), det: await paneLeft('#branch-detach') }
  await page.evaluate(() => (window as any).__pg.click('btn-branch'))
  await page.waitForTimeout(200)
  const bDuring = { plain: await paneLeft('#branch-plain'), det: await paneLeft('#branch-detach') }
  await page.waitForTimeout(1100)
  const bAfter = { plain: await paneLeft('#branch-plain'), det: await paneLeft('#branch-detach') }

  // 离场期间新分支被并排的旧分支顶到右边，落定后回到原位
  expect(bDuring.plain).toBeGreaterThan(bBefore.plain)
  expect(bAfter.plain).toBe(bBefore.plain)
  expect(bDuring.det).toBe(bBefore.det)
  expect(bAfter.det).toBe(bBefore.det)

  // 块级容器换内容：无脱流时容器高度先涨后塌；有脱流恒定
  const hostHeight = (sel: string) =>
    page.evaluate((s: string) => {
      const host = document.querySelector(s) as any
      const box = host.shadowRoot.querySelector('pg-slot-host') as HTMLElement
      return Math.round(box.getBoundingClientRect().height)
    }, sel)

  const hBefore = { plain: await hostHeight('#slotswap-plain'), det: await hostHeight('#slotswap-detach') }
  await page.evaluate(() => (window as any).__pg.click('btn-slotswap'))
  await page.waitForTimeout(200)
  const hDuring = { plain: await hostHeight('#slotswap-plain'), det: await hostHeight('#slotswap-detach') }
  await page.waitForTimeout(1100)
  const hAfter = { plain: await hostHeight('#slotswap-plain'), det: await hostHeight('#slotswap-detach') }

  // 无脱流：离场期旧内容（3 行）与新内容（1 行）堆叠 → 高度比落定后多出一整块
  // 有脱流：旧内容脱离流，高度在切换当帧就已经是最终值
  expect(hAfter.plain).toBeLessThan(hBefore.plain)
  expect(hDuring.plain).toBeGreaterThan(hAfter.plain + 30)
  expect(hDuring.det).toBe(hAfter.det)
  expect(hAfter.det).toBe(hAfter.plain)

  // emit-native：只有直接挂在子元素上的监听收得到
  await page.evaluate(() => {
    const emit = (window as any).__pgEmit
    emit()
    emit()
  })
  await page.waitForTimeout(120)
  expect(await page.evaluate(() => (window as any).__pg.out.hits)).toEqual({
    onInner: 2,
    onHost: 0,
    onDocument: 0
  })

  // @resource：refreshing 期旧值必须留在屏幕上
  expect((await page.evaluate(() => (window as any).__pg.out.res)).status).toBe('ok')
  await page.evaluate(() => (window as any).__pg.click('btn-res'))
  await page.waitForTimeout(250)
  const refreshing = await page.evaluate(() => (window as any).__pg.out.res)
  expect(refreshing.status).toBe('refreshing')
  expect(refreshing.data).toBe('第 1 次请求的结果')
  await page.waitForTimeout(900)
  const done = await page.evaluate(() => (window as any).__pg.out.res)
  expect(done.status).toBe('ok')
  expect(done.data).toBe('第 2 次请求的结果')

  // --ce-i：同批插入按 0..4 分配，落定后清空
  await page.evaluate(() => (window as any).__pg.click('btn-stagger'))
  await page.waitForTimeout(150)
  const cei = await page.evaluate(() => {
    const host = document.querySelector('#stagger') as any
    return [...host.shadowRoot.querySelectorAll('.row')].map((n: HTMLElement) =>
      n.style.getPropertyValue('--ce-i')
    )
  })
  expect(cei).toEqual(['0', '1', '2', '3', '4'])
  await page.waitForTimeout(1200)
  const cleared = await page.evaluate(() => {
    const host = document.querySelector('#stagger') as any
    return [...host.shadowRoot.querySelectorAll('.row')].map((n: HTMLElement) => n.getAttribute('style'))
  })
  expect(cleared).toEqual(['', '', '', '', ''])

  expect(errors).toEqual([])
})
