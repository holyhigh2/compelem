import { expect, test } from '@playwright/test'
import { click, open, watchErrors } from './helpers'

const slotState = (page: any) =>
  page.evaluate(() => {
    const parent = document.querySelector('#p')!
    const child = parent.shadowRoot!.querySelector('sp-child')!
    const slotEl = child.shadowRoot!.querySelector('slot[name="item"]') as HTMLSlotElement
    const assigned = slotEl
      .assignedNodes()
      .map((n) => (n as Element).outerHTML ?? n.textContent)
      .join('')
    return {
      assigned,
      hooks: Object.keys((child as any).slotHooks ?? {}),
      own: child.shadowRoot!.querySelector('.own')!.textContent
    }
  })

test('函数型插槽：内容经 assignedNodes 分发、钩子按名登记、props 从 <slot> 绑定更新', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'slot')

  const initial = await slotState(page)
  // 断言插槽内容必须查 assignedNodes（shadowRoot.innerHTML 里没有 slotted 节点）
  expect(initial.assigned).toContain('<b class="s"')
  expect(initial.assigned).toContain('>S</b>')
  expect(initial.hooks).toContain('item')
  expect(initial.own).toBe('3')

  // 父组件 state 变化 → <slot> 上的属性绑定重算 → 子组件 prop 更新
  await click(page, '#p', '#push')
  await expect.poll(async () => (await slotState(page)).own).toBe('4')

  expect(errors).toEqual([])
})
