import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

const leafText = (page: any) =>
  page.evaluate(() =>
    document.querySelector('#p')!.shadowRoot!.querySelector('#leaf')!.shadowRoot!.querySelector('b')!.textContent
  )

const slottedText = (page: any) =>
  page.evaluate(() => {
    const host = document.querySelector('#p')!.shadowRoot!.querySelector('#host')!
    const leaf = host.querySelector('#slotted')!
    return leaf.shadowRoot!.querySelector('b')!.textContent
  })

test('provide / inject：父子读取、插槽 owner 优先、更新即重渲染、无 provider 走 fallback', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'context')

  // 1. 首帧读到父组件 provide 的值
  expect(await leafText(page)).toBe('light')

  // 2. 插槽内容读「渲染 owner（外层父组件）」的值，不是 slot host 的
  expect(await slottedText(page)).toBe('light')

  // 3. 父组件更新 → 子组件（含插槽里的）一起重渲染
  await click(page, '#p', '#flip')
  await expect.poll(() => leafText(page)).toBe('dark')
  expect(await slottedText(page)).toBe('dark')

  // 4. 再切回来，排除「只更新一次」
  await click(page, '#p', '#flip')
  await expect.poll(() => leafText(page)).toBe('light')

  // 5. 没有 provider 时走 fallback（独立创建一个叶节点）
  const fallback = await page.evaluate(() => {
    const el = document.createElement('ctx-leaf')
    document.body.appendChild(el)
    return el.shadowRoot!.querySelector('b')!.textContent
  })
  expect(fallback).toBe('fallback')

  expect(errors).toEqual([])
})
