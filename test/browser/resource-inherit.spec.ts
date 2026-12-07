import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('@resource 声明在基类：两种实例化顺序下父子都能取数、getter 都装得上', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-inherit')

  const childFirst = await page.evaluate(() => (window as any).__ri.inheritProbe('child-first'))
  expect(childFirst.childData, '子类拿得到数据').toBe(7)
  expect(childFirst.childText, '子类视图渲染出值').toBe('7')
  expect(childFirst.baseData, '父类随后照常取数').toBe(7)
  expect(childFirst.childOwnGetter, '父类尚未实例化时子类原型也装了 getter').toBe(true)

  const baseFirst = await page.evaluate(() => (window as any).__ri.inheritProbe('base-first'))
  expect(baseFirst.baseOwnGetter, '父类原型持有 getter').toBe(true)
  expect(baseFirst.childData, '父类先实例化时子类仍取到数据').toBe(7)

  expect(errors).toEqual([])
})

test('@resource 撞 DOM 内建属性：告警一次、不安装访问器、内建属性不被劫持', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-inherit')

  const r = await page.evaluate(() => (window as any).__ri.conflictProbe())

  const hit = (r.warns ?? []).filter((w: string) => w.includes("@resource 'title'"))
  expect(hit, '同一类只告警一次').toHaveLength(1)
  expect(r.ownGetter, '不安装访问器').toBe(false)
  expect(r.titleType, 'this.title 仍是内建的 string').toBe('string')
  expect(r.shadowText, '组件照常渲染').toBe('conflict')

  expect(errors).toEqual([])
})
