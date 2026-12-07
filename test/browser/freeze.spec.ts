import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

const cellText = (page: any) =>
  page.evaluate(() => {
    const row = document.querySelector('q-probe')!.shadowRoot!.querySelector('.stage1 q-row')
    const cell = row?.shadowRoot?.querySelector('q-cell')
    return cell?.shadowRoot?.querySelector('.t')?.textContent ?? null
  })

const stage1Row = (page: any) =>
  page.evaluate(() => {
    const row = document.querySelector('q-probe')!.shadowRoot!.querySelector('.stage1 q-row')
    return row ? { kept: true, leaving: row.hasAttribute('data-ce-leaving') } : { kept: false, leaving: false }
  })

test('离场子树里的嵌套子组件被冻结：动画期间改 state 不重渲染', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'freeze')

  expect(await cellText(page)).toBe('cell-0')

  // 400ms 的离场：期间节点仍在、带 data-ce-leaving
  await page.evaluate(() => {
    ;(document.querySelector('q-probe') as any).c1 = false
  })
  await page.waitForTimeout(80)
  expect(await stage1Row(page)).toEqual({ kept: true, leaving: true })

  // 冻结判据：改子组件 state，文本必须不变
  await page.evaluate(() => {
    const row = document.querySelector('q-probe')!.shadowRoot!.querySelector('.stage1 q-row')!
    ;(row.shadowRoot!.querySelector('q-cell') as any).n = 42
  })
  await page.waitForTimeout(150)
  expect(await cellText(page)).toBe('cell-0')

  await expect.poll(async () => (await stage1Row(page)).kept, { timeout: 3000 }).toBe(false)

  expect(errors).toEqual([])
})

test('同帧两批离场：第一批 destroyed() 抛错不影响第二批落定', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'freeze')

  // 一次求值里连着改两个条件 = 同一批，两批离场互不干扰
  await page.evaluate(() => {
    const probe = document.querySelector('q-probe') as any
    probe.c2a = false
    probe.c2b = false
  })

  const state = () =>
    page.evaluate(() => {
      const sr = document.querySelector('q-probe')!.shadowRoot!
      const b = sr.querySelector('.stage2b q-plain')
      return { b: !!b, leaving: b?.hasAttribute('data-ce-leaving') ?? false }
    })

  // 第二批可以短暂处于离场态，但必须在兜底时限内落定
  await expect.poll(async () => (await state()).b, { timeout: 3000 }).toBe(false)
  // 第一批的抛错被隔离成一条错误，不阻断清理
  expect(errors.some((e) => e.includes('intentional: q-boom.destroyed threw'))).toBe(true)
  expect(errors.filter((e) => !e.includes('intentional: q-boom.destroyed threw'))).toEqual([])
})

test('慢帧下 -to 的切换要等起始状态真的画出来（双 rAF）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'freeze')

  const flipAt = await page.evaluate(async () => {
    const probe = document.querySelector('q-probe') as any
    const stage4 = document.querySelector('q-probe')!.shadowRoot!.querySelector('.stage4')!
    const realRaf = window.requestAnimationFrame.bind(window)
    const t0 = performance.now()
    // 一帧 150ms：写阶段必须等两帧之后；兜底定时器抢跑会把 -to 提前
    window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      setTimeout(() => cb(performance.now()), 150) as unknown as number) as typeof window.requestAnimationFrame
    const at = await new Promise<number>((res) => {
      probe.c4 = false
      const tick = () => {
        const el = stage4.querySelector('q-plain')
        if (el?.classList.contains('ce-slow2-leave-to')) return res(Math.round(performance.now() - t0))
        if (performance.now() - t0 > 3000) return res(-1)
        setTimeout(tick, 5)
      }
      tick()
    })
    window.requestAnimationFrame = realRaf
    return at
  })

  expect(flipAt).toBeGreaterThanOrEqual(250)
  expect(flipAt).toBeLessThan(3000)
  expect(errors).toEqual([])
})

test('CssTemplate → sheet 只有一套缓存：setDefaults 与 insertStyleSheet 拿到同一个 sheet', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'freeze')

  const result = await page.evaluate(() => {
    const { setDefaults, TRANSITION_CSS } = (window as any).__ce
    setDefaults({ css: [TRANSITION_CSS] })
    const host = document.createElement('q-plain')
    document.body.append(host)
    const base = [...(host.shadowRoot?.adoptedStyleSheets ?? [])]
    const inserted = host.insertStyleSheet(TRANSITION_CSS)
    const after = [...(host.shadowRoot?.adoptedStyleSheets ?? [])]
    return { baseCount: base.length, sameSheet: base.includes(inserted), afterCount: after.length }
  })

  expect(result).toEqual({ baseCount: 1, sameSheet: true, afterCount: 1 })
  expect(errors).toEqual([])
})
