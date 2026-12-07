import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('函数型插槽换内容：被替换子树里的静态嵌套组件会销毁，新内容只有一个', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'round4')

  const r = await page.evaluate(() => (window as any).__r4.grpSlotSwap())

  expect(r.before.ok, '首屏一个 leaf、还没销毁过').toBe(true)
  expect(r.destroyed, '旧 leaf 被销毁一次').toBe(1)
  expect(r.leaves, 'DOM 里只剩新内容的一个 leaf').toBe(1)
  expect(r.text, 'slot prop 已流入新内容').toBe('1')

  expect(errors).toEqual([])
})

test('mutate 组合修饰符：按记录去重，浅层槽只收自身变动，深层只进 tree', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'round4')

  const r = await page.evaluate(() => (window as any).__r4.grpMutate())
  expect(r.afterAttr, '属性变动：attr 槽 + tree 槽各一次').toEqual({ attrN: 1, childN: 0, treeN: 1 })
  expect(r.afterChild, '子节点变动：child 槽 + tree 槽').toEqual({ attrN: 1, childN: 1, treeN: 2 })
  expect(r.afterDeep, '深层变动只有 tree 收到').toEqual({ attrN: 1, childN: 1, treeN: 3 })

  const c = await page.evaluate(() => (window as any).__r4.grpMutateChar())
  expect(c.afterDirect, '.char 单注册能收到直接文本变动').toBe(1)
  expect(c.afterDeep, '.char 是浅语义，深层文本不派发').toBe(1)

  expect(errors).toEqual([])
})

test('默认 props / 空属性转换 / setup 抛错重试 / 首屏 slotChange', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'round4')

  const d = await page.evaluate(() => (window as any).__r4.grpDefaults())
  expect(d.c1, 'setDefaults 覆盖类字段默认值').toBe('from-defaults')
  expect(d.c2, '外部属性优先于 setDefaults').toBe('attr')
  expect(d.d1, '空属性对 Number 是转换失败 → 回退默认值').toBe(7)
  expect(d.d2, '"0" 仍是 0').toBe(0)

  const e = await page.evaluate(() => (window as any).__r4.grpRetry())
  expect(e.threw, '首次 propsReady 抛错').toBe(true)
  expect(e.firstFailed, '#initiating 已复位（未标已初始化）').toBe(true)
  expect(e.inited, '重连后完成初始化').toBe(true)

  const f = await page.evaluate(() => (window as any).__r4.grpSlotChange())
  expect(f.events, '首屏 slotChange 收到一次 named slot').toEqual(['a'])
  expect(f.slotsLen).toBe(1)
  expect(f.sameNode, 'slots 信号里就是那个节点').toBe(true)

  expect(errors).toEqual([])
})

test('混合模板：attr 多插值与文本拆分计划（多占位符 + 单占位符快路径）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'round4')

  const r = await page.evaluate(() => (window as any).__r4.grpMixed())

  expect(r.first.title).toBe('pre 1 post')
  expect(r.first.mixed, '多占位符文本按段 trim 后拼接').toBe('a1b1c')
  expect(r.first.only, '整段单占位符走快路径').toBe('1')
  expect(r.first.pCount).toBe(2)

  expect(r.second.title, 'attr 插值更新').toBe('pre 2 post')
  expect(r.mixed, '多占位符文本更新').toBe('a3b3c')
  expect(r.only, '单占位符文本更新').toBe('3')

  expect(errors).toEqual([])
})

test('watch handler 的第 3 个实参是监视来源名', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'round4')

  const r = await page.evaluate(() => (window as any).__r4.grpWatch())
  expect(r.seen).toEqual([[1, 0, 'n']])

  expect(errors).toEqual([])
})
