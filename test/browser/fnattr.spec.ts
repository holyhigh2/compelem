import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('函数值不进 DOM：prop 反射 / slot props / 模板属性 / 文本 / class / style / cssVars', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'fnattr')

  // 初始：icon = 'a'（字符串）应反射到特性
  expect(await page.evaluate(() => document.querySelector('#p')!.getAttribute('icon'))).toBe('a')
  expect(await page.evaluate(() => document.querySelector('#p')!.querySelector('.light')!.getAttribute('icon'))).toBe('a')
  expect(
    await page.evaluate(
      () => document.querySelector('#p')!.shadowRoot!.querySelector('fnattr-child')!.shadowRoot!.querySelector('.ic')!.textContent
    )
  ).toBe('a')

  // 切成函数值（外部赋值 → prop setter）
  await page.evaluate(() => (((document.querySelector('#p') as any).icon = () => 'svg-icon')))
  await page.waitForTimeout(150)

  // prop 反射与 slot props 都跳过写值（旧值残留），函数仍能经 .prop 抵达子组件
  expect(await page.evaluate(() => document.querySelector('#p')!.getAttribute('icon'))).toBe('a')
  expect(await page.evaluate(() => document.querySelector('#p')!.querySelector('.light')!.getAttribute('icon'))).toBe('a')
  expect(
    await page.evaluate(
      () => document.querySelector('#p')!.shadowRoot!.querySelector('fnattr-child')!.shadowRoot!.querySelector('.ic')!.textContent
    )
  ).toBe('fn')

  // 模板属性插值（wAttrT）：跳过写值并 DEV 报一次
  expect(
    await page.evaluate(() => document.querySelector('#p')!.shadowRoot!.querySelector('.tpl')!.getAttribute('data-fn'))
  ).toBe('a')
  expect(errors.filter((e) => e.includes(`attribute 'data-fn' received a function value`))).toHaveLength(1)

  // 初值路径：一开始就是函数
  expect(await page.evaluate(() => document.querySelector('#i')!.getAttribute('icon'))).toBeNull()
  expect(await page.evaluate(() => document.querySelector('#i')!.querySelector('.light2')!.getAttribute('icon'))).toBeNull()

  // 文本 / class / style / cssVars 通道：函数值渲染为空，不出现 `() =>` 源码
  expect(await page.evaluate(() => document.querySelector('#c')!.shadowRoot!.querySelector('.txt')!.textContent)).toBe('')
  expect(await page.evaluate(() => document.querySelector('#c')!.shadowRoot!.querySelector('[data-direct]')!.className)).toBe('')
  expect(
    await page.evaluate(() => document.querySelector('#c')!.shadowRoot!.querySelector('[data-direct]')!.getAttribute('style'))
  ).toBe('')
  expect(await page.evaluate(() => (document.querySelector('#c') as any).style.getPropertyValue('--probe-var'))).toBe('initial')
  expect(await page.evaluate(() => document.querySelector('#c')!.getAttribute('style'))).toBe('--probe-var: initial;')

  for (const ch of ['text', 'class', 'style', 'cssVars']) {
    expect(errors.filter((e) => e.includes(`${ch} received a function value`)), `${ch} 通道应 DEV 报一次`).toHaveLength(1)
  }

  expect(errors.filter((e) => !/function value|not serialized/.test(e))).toEqual([])
})
