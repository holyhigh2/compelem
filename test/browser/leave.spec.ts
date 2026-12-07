import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

test('删除头部：离场节点停在原位（不被存活项挤走），终态只剩存活项且顺序不变', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'leave')

  const before = await page.evaluate(() =>
    [...document.querySelector('#l')!.shadowRoot!.querySelectorAll('.box')].map((el) => el.textContent!.trim())
  )
  expect(before).toEqual(['1', '2', '3', '4', '5', '6'])

  await click(page, '#l', '#del2')

  const mid = await page.evaluate(async () => {
    const host = document.querySelector('#l')!
    const snap = () =>
      [...host.shadowRoot!.querySelectorAll('.box')].map((el, i) => ({
        t: el.textContent!.trim(),
        leaving: el.hasAttribute('data-ce-leaving'),
        i,
        top: Math.round(el.getBoundingClientRect().top)
      }))
    const frames: Array<ReturnType<typeof snap>> = []
    const t0 = performance.now()
    while (performance.now() - t0 < 1200) {
      await new Promise((r) => requestAnimationFrame(r))
      frames.push(snap())
    }
    const withLeaving = frames.find((f) => f.some((b) => b.leaving))
    return {
      frame: withLeaving ?? frames[0],
      end: snap()
    }
  })

  const leaving = mid.frame.filter((b) => b.leaving)
  expect(leaving.map((b) => b.i), '离场节点应停在原下标 [0, 1]').toEqual([0, 1])
  expect(mid.frame.filter((b) => !b.leaving).map((b) => b.t), '中段存活项顺序').toEqual(['3', '4', '5', '6'])
  expect(mid.frame.length, '中段应为 4 存活 + 2 离场').toBe(6)

  // 离场项仍在列表顶部（top 小于存活项），不是被挪到末尾
  expect(Math.max(...leaving.map((b) => b.top))).toBeLessThan(Math.min(...mid.frame.filter((b) => !b.leaving).map((b) => b.top)))

  await expect
    .poll(async () =>
      page.evaluate(() =>
        [...document.querySelector('#l')!.shadowRoot!.querySelectorAll('.box')].map((el) => el.textContent!.trim())
      )
    )
    .toEqual(['3', '4', '5', '6'])

  expect(errors).toEqual([])
})

test('连点两次删除（两批离场并存）：各自落定，终态无残留', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'leave')

  await click(page, '#l', '#del2')
  await page.waitForTimeout(150)
  await click(page, '#l', '#del2')

  const midCount = await page.evaluate(() => {
    const boxes = [...document.querySelector('#l')!.shadowRoot!.querySelectorAll('.box')]
    return boxes.filter((el) => el.hasAttribute('data-ce-leaving')).length
  })
  expect(midCount, '两批离场应同时在 DOM 里').toBeGreaterThanOrEqual(2)

  await expect
    .poll(async () =>
      page.evaluate(() =>
        [...document.querySelector('#l')!.shadowRoot!.querySelectorAll('.box')].map((el) => el.textContent!.trim())
      )
    )
    .toEqual(['5', '6'])

  const residual = await page.evaluate(
    () =>
      [...document.querySelector('#l')!.shadowRoot!.querySelectorAll('.box')].filter((el) =>
        el.hasAttribute('data-ce-leaving')
      ).length
  )
  expect(residual).toBe(0)

  expect(errors).toEqual([])
})
