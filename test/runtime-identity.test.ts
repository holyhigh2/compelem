import { afterEach, describe, expect, it, vi } from 'vitest'

const TOKEN = Symbol.for('compelem.runtime.token')
const ECOSYSTEM = '__COMPELEM_ECOSYSTEM__'

/** 清掉上一轮模块实例留在 globalThis 上的握手状态 */
function resetGlobals() {
  const g = globalThis as any
  delete g[TOKEN]
  const ns = g[ECOSYSTEM]
  if (ns) {
    delete ns.warnedDuplicate
    delete ns.duplicates
  }
}

describe('runtime identity', () => {
  afterEach(() => {
    resetGlobals()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  it('首个实例不告警；第二份告警一次，后续副本不重复刷屏', async () => {
    resetGlobals()
    vi.resetModules()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const first = await import('../src/runtime-identity')
    expect(first.registerRuntime()).toBe(false)

    vi.resetModules()
    const second = await import('../src/runtime-identity')
    expect(second.registerRuntime()).toBe(true)

    vi.resetModules()
    const third = await import('../src/runtime-identity')
    expect(third.registerRuntime()).toBe(true)

    expect(warn).toHaveBeenCalledTimes(1)
    const message = String(warn.mock.calls[0]?.[0] ?? '')
    expect(message).toContain('multiple runtime instances')
    expect(message).toContain('v4')
  })
})
