import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('model 指令：radio 组单选同步、切换取消旧项；checkbox 布尔往返', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'model-watch')

  const r = await page.evaluate(() => (window as any).__mw.grpModel())

  expect(r.init).toEqual({ redChecked: true, color: 'red' })
  expect(r.afterPick).toEqual({ color: 'green', oldCancelled: true })
  expect(r.programmatic, '程序化改值后只有对应的 radio 选中').toEqual({ blue: true, green: true, red: true })

  expect(r.checkInit, 'checkbox 初值跟随 state').toBe(true)
  expect(r.modelFalse, '取消勾选写回 false').toBe(false)
  expect(r.recheck, '程序化改回 true 后勾选恢复').toBe(true)

  expect(errors).toEqual([])
})

test('watch：immediate / once / deep 的比较语义与子类继承', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'model-watch')

  const r = await page.evaluate(() => (window as any).__mw.grpWatch())

  // immediate：构造后立刻各触发一次，ov 为 undefined
  expect(r.init).toEqual([
    ['p:deep', 1],
    ['p:once', 0]
  ])

  // 普通 watch 收到 (nv, ov)
  expect(r.afterTitle.filter((e: any) => e[0] === 'p:title')).toEqual([['p:title', 'T2', 'T']])

  // once：只触发一次，第二次改值不再记录
  const onceCalls = r.afterOnce.filter((e: any) => e[0] === 'p:once')
  expect(onceCalls).toEqual([['p:once', 0]])

  // deep 语义：就地改嵌套字段不写信号 → 不触发
  expect(r.afterDeepMutate, '就地改嵌套字段观测不到').toBe(1)
  // 换成内容相同的新引用 → JSON 相同 → 不触发
  expect(r.afterSameRef, '内容相同的新引用不复触发').toBe(1)
  // 换成内容不同的新引用 → 触发
  expect(r.afterNewValue, '内容变化后触发').toBe(2)

  // 继承：子类实例化时父类那两个 immediate 的 watch 也各跑一次，改 title 后两个 handler 都收到
  const childSaw: string[] = r.child.map((e: any) => e[0]).sort()
  expect(childSaw, '子类自己的 watch 与父类的都执行').toEqual(['c:title', 'p:deep', 'p:once', 'p:title'])
  expect(r.child.filter((e: any) => e[0] === 'c:title')).toEqual([['c:title', 'T3']])

  expect(errors).toEqual([])
})
