import { describe, expect, it } from 'vitest'
import { batch, effect, signal } from '../src/signal'

describe('signal 调度语义', () => {
  it('batch 内多次写只跑一轮 effect', () => {
    const a = signal(0)
    const b = signal(0)
    let runs = 0
    effect(() => {
      a.value
      b.value
      runs++
    })
    const base = runs
    batch(() => {
      a.value = 1
      b.value = 1
      a.value = 2
    })
    expect(runs - base).toBe(1)
    expect(a.value).toBe(2)
    expect(b.value).toBe(1)
  })

  it('不包 batch 时每次写各自 flush 一轮', () => {
    const a = signal(0)
    const b = signal(0)
    let runs = 0
    effect(() => {
      a.value
      b.value
      runs++
    })
    const base = runs
    a.value = 1
    b.value = 1
    expect(runs - base).toBe(2)
  })

  it('batch 嵌套按最外层收口', () => {
    const s = signal(0)
    let runs = 0
    effect(() => {
      s.value
      runs++
    })
    const base = runs
    batch(() => {
      s.value = 1
      batch(() => {
        s.value = 2
      })
      // 内层结束不应 flush
      expect(runs - base).toBe(0)
    })
    expect(runs - base).toBe(1)
  })

  it('batch 内抛错仍然收口并落定副作用', () => {
    const s = signal(0)
    let seen = -1
    effect(() => {
      seen = s.value
    })
    expect(() =>
      batch(() => {
        s.value = 7
        throw new Error('boom')
      }),
    ).toThrow('boom')
    expect(seen).toBe(7)
  })

  it('同值写入被 Object.is 短路', () => {
    const s = signal(1)
    let runs = 0
    effect(() => {
      s.value
      runs++
    })
    const base = runs
    s.value = 1
    expect(runs - base).toBe(0)
  })
})
