import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

test('逐项入场按 --ce-i 排队：计算延迟为 0/70/140ms，落定后变量与内联 delay 都不残留', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'stagger')

  await click(page, '#s', '#add')

  const r = await page.evaluate(async () => {
    const host = document.querySelector('#s')!
    const boxes = () => [...host.shadowRoot!.querySelectorAll('.box')] as HTMLElement[]

    // 直接读本批的计算延迟：CSS 阶梯是确定值，不依赖 rAF 采样（并发下会被主线程阻塞吞掉）
    const first = boxes().map((el) => ({
      text: el.textContent!.trim(),
      cei: el.style.getPropertyValue('--ce-i'),
      delay: getComputedStyle(el).transitionDelay,
    }))

    // 等落定（140ms 延迟 + 120ms 过渡 + 余量）
    await new Promise((res) => setTimeout(res, 900))
    const after = boxes()

    return {
      first,
      residualCei: after.filter((el) => el.style.getPropertyValue('--ce-i') !== '').length,
      residualDelay: after.filter((el) => el.style.transitionDelay !== '').length,
      count: after.length,
    }
  })

  expect(r.count).toBe(3)
  expect(r.first.map((x) => x.text).sort()).toEqual(['i1', 'i2', 'i3'])
  // --ce-i 是批内下标
  expect(r.first.map((x) => x.cei)).toEqual(['0', '1', '2'])
  // 70ms 阶梯落到真实的计算延迟上
  expect(r.first.map((x) => Math.round(Number.parseFloat(x.delay) * 1000))).toEqual([0, 70, 140])

  expect(r.residualCei, '--ce-i 必须清理').toBe(0)
  expect(r.residualDelay, '内联 transition-delay 必须清理').toBe(0)

  expect(errors).toEqual([])
})
