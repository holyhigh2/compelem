import { describe, expect, it } from 'vitest'
import { createResource, untrackIfInTrackLoader } from '../src/resource'
import { effect, signal } from '../src/signal'

describe('createResource 生命周期', () => {
  it('dispose 后 load() 立即结算，不留下永不落定的等待者', async () => {
    const res = createResource(async () => 1)
    await res.load()
    res.dispose()

    // 关键契约：dispose 已退订 effect，此时不能再把 resolve 丢进等待队列
    await expect(res.load()).resolves.toBeUndefined()
    expect(res.status.value).toBe('idle')
  })

  it('dispose 幂等', () => {
    const res = createResource(async () => 1)
    res.dispose()
    expect(() => res.dispose()).not.toThrow()
    expect(res.status.value).toBe('idle')
  })

  it('嵌套 track loader：内层结束后外层同步段仍按 track 状态读取', async () => {
    const self = signal(0)
    let runs = 0

    const outer = createResource(
      async () => {
        // 内层 track loader 的同步段进出一次，随后外层继续同步执行
        createResource(async () => 1, undefined, { track: true })
        effect(() => {
          runs++
          untrackIfInTrackLoader(() => self.value)
        })
        return 1
      },
      undefined,
      { track: true },
    )

    expect(runs).toBe(1)
    self.value++
    await Promise.resolve()
    // 内层 finally 不得把外层的深度计数提前归零，否则 self 会被登记为依赖
    expect(runs).toBe(1)

    outer.dispose()
  })
})
