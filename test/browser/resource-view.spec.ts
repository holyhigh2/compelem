import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('@resource 状态机：idle → loading → ok → refreshing 保旧值 → error 保旧数据 → timeout 上报 symbol', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpStateMachine())

  expect(r.idle).toMatchObject({ status: 'idle', n: 0, started: 0, busy: false })

  expect(r.loading, '首拉为 loading 且 busy').toMatchObject({ status: 'loading', busy: true, started: 1 })
  expect(r.ok, '数据落地后 ok').toMatchObject({ status: 'ok', busy: false, n: 1, first: 'a', started: 1 })

  expect(r.refreshing, '二次拉取是 refreshing，旧数据还在').toMatchObject({
    status: 'refreshing',
    n: 1,
    first: 'a',
    started: 2
  })
  expect(r.refreshed.status).toBe('ok')

  expect(r.failed.status).toBe('error')
  expect(r.failed.err).toContain('500')
  expect(r.failed.n, '失败不清空上一次成功的数据').toBe(1)
  expect(r.failed.busy).toBe(false)

  expect(r.hanging, 'hang 模式仍在飞').toMatchObject({ status: 'refreshing', busy: true })
  expect(r.timedOut.status).toBe('error')
  expect(r.timedOut.errSymbol, '超时错误是 RESOURCE_TIMEOUT symbol 而非带文案的 Error').toBe(true)
  expect(r.timedOut.n, '超时也保留旧数据').toBe(1)

  expect(r.recovered, '超时后能再次成功，error 被清空').toMatchObject({ status: 'ok', err: null, n: 1, busy: false })

  expect(errors).toEqual([])
})

test('@resource 换参：旧请求被 abort，取消不算失败，终态取新参数的数据', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpAbort())

  expect(r.inflight, '慢请求在飞').toMatchObject({ status: 'loading', busy: true })
  expect(r.switched, '旧请求 abort 后新请求接管，不闪 error').toMatchObject({
    status: 'loading',
    busy: true,
    aborted: 1,
    err: null
  })
  expect(r.settled.status, '新请求落定 ok').toBe('ok')
  expect(r.settled.first, '落地的是新参数的数据').toBe('b')
  expect(r.settled.busy).toBe(false)
  expect(r.settled.aborted, 'abort 只发生一次').toBe(1)

  expect(errors).toEqual([])
})

test('@resource 随组件销毁回收：在飞的资源不会复活', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpDestroy())

  expect(r.inflight, '销毁前在飞').toMatchObject({ busy: true })
  expect(r.destroyed).toBe(true)
  expect(r.after).toMatchObject({ status: 'idle', busy: false, n: 0 })

  expect(errors).toEqual([])
})

test('连续换参的竞态：迟到响应被丢弃，终态属于最后一次参数；空结果也落定', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpRace())

  // a(200ms) → ab(120ms) → abb(40ms) 三次快速换参，最慢的 a 最晚返回
  expect(r.settled, 'a 的迟到响应不会覆盖 abb 的结果').toMatchObject({
    status: 'ok',
    first: 'abb',
    n: 1,
    busy: false
  })
  expect(r.settled.started, '三次都发起了').toBe(3)
  expect(r.settled.aborted, '前两次被取消').toBe(2)

  expect(r.empty, '空结果落定为 ok、data 为空，不卡在上一轮数据').toMatchObject({
    status: 'ok',
    n: 0,
    first: null,
    busy: false
  })

  expect(errors).toEqual([])
})

test('事件 handler 里 await load()：拿到的是本次取数的结算（batch 下不能返回旧 promise）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpBatch())

  expect(r.mid.after, 'await 之前还没落定').toBe(null)
  expect(r.mid.started, '确实发起了请求').toBe(1)
  expect(r.end, 'await 之后读到的是本次的数据').toMatchObject({ after: 'x', started: 1, status: 'ok' })

  expect(errors).toEqual([])
})

test('track loader 读自身 data/status 不成依赖：只取一次，不自激重取', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpSelfRead())

  expect(r.init, '一个自读的 loader 只跑一次').toEqual({ started: 1, n: 1, status: 'ok' })
  // 正常依赖（tick）仍然生效：改一次只多取一次
  expect(r.afterTick).toEqual({ started: 2, n: 2, status: 'ok' })

  expect(errors).toEqual([])
})

test('async loader 的依赖边界：只有 await 之前同步段的读取成为依赖，之后读不算（source 显式接管）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource-view')

  const r = await page.evaluate(() => (window as any).__rv.grpDeps())

  expect(r.init).toEqual({
    started: { late: 1, early: 1, sourced: 1 },
    late: 'a/x',
    early: 'a/e',
    src: 'a/s'
  })

  // 改 q：early（同步段读了 q）与 sourced（source 声明了 q）重取；late 零依赖不动、保留旧值
  expect(r.afterQ.started).toEqual({ late: 1, early: 2, sourced: 2 })
  expect(r.afterQ.late, '读在 await 之后 —— 不重取、不报错，停在旧值').toBe('a/x')
  expect(r.afterQ.early).toBe('b/e')
  expect(r.afterQ.src).toBe('b/s')

  // 改 mode：三者都没在同步段读 mode，故一个都不重取
  expect(r.afterMode.started).toEqual({ late: 1, early: 2, sourced: 2 })
  expect(r.afterMode.late).toBe('a/x')
  expect(r.afterMode.early).toBe('b/e')

  expect(errors).toEqual([])
})
