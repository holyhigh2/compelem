import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('离场动画 100ms × 3 次迭代：要等全部迭代结束才摘节点（兜底不按单次迭代算）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'iter')

  const r = await page.evaluate(async () => {
    const { runLeave } = (window as any).__api
    const stage = document.getElementById('stage')!
    stage.innerHTML = ''
    const el = document.createElement('div')
    el.className = 'probe-item'
    el.textContent = 'x'
    stage.appendChild(el)
    await new Promise((r) => requestAnimationFrame(r))

    const t0 = performance.now()
    let timing: any = null
    const sample = setInterval(() => {
      if (timing) return
      const a = (el as any).getAnimations?.()[0]
      if (!a?.effect) return
      const t = a.effect.getTiming()
      timing = {
        duration: t.duration,
        iterations: t.iterations,
        endTime: a.effect.getComputedTiming().endTime
      }
    }, 8)

    await new Promise<void>((resolve) => {
      runLeave([el], 'iter', () => {
        el.remove()
        resolve()
      })
    })
    clearInterval(sample)

    return { removedMs: Math.round(performance.now() - t0), timing }
  })

  // 三次迭代共 300ms；只等一次迭代的实现会在 ~100ms 落定
  expect(r.timing?.iterations, '动画应在 3 次迭代').toBe(3)
  expect(r.removedMs).toBeGreaterThanOrEqual(250)
  expect(r.removedMs).toBeLessThan(1200)

  expect(errors).toEqual([])
})

test('createViewTransition 未 commit 就被顶掉：finished 仍会结算，data-ce-vt 被清掉', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'iter')

  const r = await page.evaluate(async () => {
    const { createViewTransition } = (window as any).__api
    if (typeof (document as any).startViewTransition !== 'function') return { skipped: true } as any
    const root = document.documentElement
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

    // 第一条：永不 commit，update 的 promise 一直 pending
    const first = createViewTransition({ name: 'fade' })
    const t0 = performance.now()
    const state = { settled: false, ms: -1 }
    first.finished.then(() => {
      state.settled = true
      state.ms = Math.round(performance.now() - t0)
    })
    await wait(80)
    const attrWhilePending = root.getAttribute('data-ce-vt')

    // 第二条把它顶掉并正常跑完
    const second = createViewTransition({ name: 'scale' })
    second.commit()
    await second.finished
    await wait(250)

    return { attrWhilePending, settled: state.settled, ms: state.ms, attrAfter: root.getAttribute('data-ce-vt') }
  })

  if ((r as any).skipped) test.skip(true, '当前 Chrome 不支持 View Transitions')
  expect(r.attrWhilePending).toBe('fade')
  // 不兜住就会永久挂住（Chrome 连 skipTransition 都不结算原生 finished）
  expect(r.settled).toBe(true)
  expect(r.ms).toBeLessThan(3000)
  expect(r.attrAfter).toBeNull()

  expect(errors).toEqual([])
})
