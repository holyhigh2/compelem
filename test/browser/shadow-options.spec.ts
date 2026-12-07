import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('@tag shadow 配置：closed 全链路、delegatesFocus、serializable/clonable、closed+插槽', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'shadow-options')

  const out = await page.evaluate(() => (window as any).__shadowRun())

  // A) closed：外部拿不到 root，内部能力（渲染/事件/@query/样式）全部照常
  expect(out.a.shadowRootNull).toBe(true)
  expect(out.a.hasRoot).toBe(true)
  expect(out.a.mode).toBe('closed')
  expect(out.a.before).toBe('n=0')
  expect(out.a.after).toBe('n=1')
  expect(out.a.queryWorks).toBe(true)
  expect(out.a.color).toBe('rgb(1, 2, 3)')
  // 样式注入只有 adopted 一条路径：不产生 <style> 节点
  expect(out.a.adopted).toBeGreaterThan(0)
  expect(out.a.styleCount).toBe(0)

  // B) delegatesFocus：宿主获得焦点，实际落点在内部 input
  expect(out.b.hostIsActive).toBe(true)
  expect(out.b.innerIsActive).toBe(true)
  expect(out.b.innerTag).toBe('INPUT')

  // C) serializable + clonable：getHTML 能序列化 shadow，clone 带 shadow
  expect(out.c.hasGetHTML).toBe(true)
  expect(out.c.html).toContain('class="d"')
  expect(out.c.cloneHasShadow).toBe(true)
  expect(out.c.cloneText).toBe('X')

  // D) closed 子组件 + 函数型插槽：内容照常分配到 slot
  expect(out.d.childClosed).toBe(true)
  expect(out.d.hasRoot).toBe(true)
  expect(out.d.slotted).toEqual(['slotted'])

  // E) 无 render（noView）：不建 shadow、不崩、选项被忽略；每类只提示一次
  expect(out.e.rootUndefined).toBe(undefined)
  expect(out.e.shadowRootNull).toBe(true)
  expect(out.e.text).toBe('')
  expect(out.e.childCount).toBe(0)
  expect(out.e.sameSchema).toBe(true)
  expect(out.e.noViewWarns).toBe(1)

  expect(errors).toEqual([])
})
