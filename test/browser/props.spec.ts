import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('继承的 prop：自有 boolean 默认 false，attribute:false 的继承 prop 仍能从 attribute 取初值', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpInheritedProps())
  expect(r.shown).toBe('L/3/false/i/o')

  expect(errors).toEqual([])
})

test('model prop：父端绑定改动单向流入，computed 跟随，attribute:false 不反射', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpModel())

  expect(r.state.initValue).toBe(1)
  expect(r.state.initTwice).toBe('2')
  expect(r.state.keepAttr, 'attribute:false 的 prop 不落到特性上').toBe(false)

  // 父端 pv 1 → 11：值流入子组件，computed 重算
  expect(r.afterBump.pv).toBe(11)
  expect(r.afterBump.value).toBe(11)
  expect(r.afterBump.twice).toBe('22')

  // 父端接了 update:value 但拒绝回写：子组件不应自行写入本地
  expect(r.before.got).toBe(0)
  expect(r.before.value).toBe(1)
  expect(r.before.twice).toBe('2')

  expect(errors).toEqual([])
})

test('query 家族：@query 命中、@queryAll 全量、QueryCache.ONCE 缓存非空结果', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpQuery())
  expect(r.bold).toBe('B')
  expect(r.italics).toEqual(['1', '2'])
  expect(r.once).toBe('U')

  expect(errors).toEqual([])
})

test('skipInjection 子类：继承父视图，自有 state 的 @watch 照常生效', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpSkip())
  expect(r.before.viewInherited, '无 own render 的子类复用父类视图').toBe('L')
  expect(r.before.sk).toBe('s')
  expect(r.mark, '自有 @watch 在 skipInjection 子类里仍被注入').toBe(5)

  expect(errors).toEqual([])
})

test('连续两层无自有 prop 的子类仍保留父类 prop 定义；bind() 查得到 prop 表', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpNoOwnProps())

  expect(r.leaf).toEqual({ label: 'LL', value: '4', twice: '8' })
  expect(r.bind).toEqual({ label: 'B', value: '9', twice: '18' })
  expect(r.midHelper).toBe('mid')

  expect(errors).toEqual([])
})

test('兄弟类隔离：未重声明 prop 共享父类选项对象，type 推断不互相污染', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpSiblings())

  expect(r.base, '基类默认值 1 → Number').toEqual({ v: '1', type: 'number' })
  expect(r.a, '子类重声明 x = "str" → String').toEqual({ v: 'str', type: 'string' })
  expect(r.b, '兄弟未重声明，仍是 Number').toEqual({ v: '1', type: 'number' })
  expect(r.c, '孙类继承子类的重声明').toEqual({ v: 'str', type: 'string' })

  expect(errors).toEqual([])
})

test('跨文件基类与 mixin：prop 沿原型链继承，模板都读得到', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const r = await page.evaluate(() => (window as any).__props.grpCrossFile())
  expect(r.sub).toEqual({ own: 'own', xb: 'XB', xn: '7' })
  expect(r.mix).toEqual({ xm: 'XM', xb: 'XB' })

  expect(errors).toEqual([])
})

test('observedAttributes：只收 attribute:true 的 prop，且沿继承链传递', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'props')

  const attrs = await page.evaluate(() => (window as any).__props.ATTRS)

  expect(attrs.box).toContain('value')
  expect(attrs.box).toContain('label')
  expect(attrs.box, 'attribute:false 的 keep 不进 observedAttributes').not.toContain('keep')
  expect(attrs.leaf, '两层无自有 prop 的子类继承同一批特性').toEqual(attrs.box)
  expect(attrs.child).toEqual(attrs.box)
  expect(attrs.skip).toContain('sk')
  expect(attrs.xsub, '跨文件基类的 xb 也在表里').toContain('xb')
  expect(attrs.xsub).toContain('xown')

  expect(errors).toEqual([])
})
