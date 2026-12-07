import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

// loader 故意不理会 AbortSignal（abort 不会让它 reject），否则换参时旧 promise 立刻结算，
// current 是 pending 还是 null 就观测不出来。去掉 resource.ts 跳过分支里的 `current = null`，
// 第 3 条会从 0ms 变成 ~148ms（挂在无关的请求上）。
test('source 未就绪时 load() 立即返回，不挂到在飞的请求上，迟到响应不落地', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'resource')

  const v = await page.evaluate(async () => {
    const { createResource, signal } = (window as any).__resApi
    const gate = signal('a')
    let calls = 0
    const res = createResource(
      () => {
        const k = gate.value
        return new Promise((resolve) => setTimeout(() => { calls++; resolve(k) }, 200))
      },
      () => gate.value
    )

    await new Promise((r) => setTimeout(r, 30))
    const inflightStatus = res.status.value

    gate.value = undefined
    await new Promise((r) => setTimeout(r, 30))
    const skippedStatus = res.status.value

    const t0 = performance.now()
    await res.load()
    const cost = Math.round(performance.now() - t0)
    const dataAtSkip = res.data.value

    await new Promise((r) => setTimeout(r, 260))
    const dataAfterLate = res.data.value

    gate.value = 'b'
    await new Promise((r) => setTimeout(r, 300))
    const recovered = res.data.value

    return { inflightStatus, skippedStatus, cost, dataAtSkip, dataAfterLate, recovered, calls }
  })

  expect(v.inflightStatus).toBe('loading')
  expect(v.skippedStatus).toBe('idle')
  expect(v.cost, '跳过分支不该等那次请求').toBeLessThan(100)
  expect(v.dataAtSkip).toBeUndefined()
  expect(v.dataAfterLate, '迟到响应被 seq/abort 丢弃').toBeUndefined()
  expect(v.recovered, '参数恢复后照常取到值').toBe('b')

  expect(errors).toEqual([])
})
