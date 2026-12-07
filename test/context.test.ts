import { describe, expect, it, vi } from 'vitest'
import {
  ContextHost,
  ContextKey,
  ContextRef,
  createContextKey,
  createInjection,
  disposeContext,
  provideContext,
} from '../src/context'
import { effect } from '../src/signal'

const THEME = createContextKey('theme')
const LOCALE = createContextKey('locale')
const COUNT = createContextKey('count')
const MISSING = createContextKey('missing')
const KEY_A = createContextKey('a')
const KEY_B = createContextKey('b')
const VALUE_KEY = createContextKey('value')
const LATER = createContextKey('later')
const KEY_ONE = createContextKey('one')
const KEY_TWO = createContextKey('two')

/** 假组件节点：只需要 wrapperComponent / parentComponent 两个链接 */
interface Fake extends ContextHost {
  name: string
  wrapperComponent?: Fake
  parentComponent?: Fake
}

function fake(name: string, links: { wrapper?: Fake; parent?: Fake } = {}): Fake {
  const node: Fake = { name }
  if (links.wrapper) node.wrapperComponent = links.wrapper
  if (links.parent) node.parentComponent = links.parent
  return node
}

/** 模拟 `CompElem#inject`：hasFallback 由实参个数决定 */
function inject<T>(host: Fake, key: ContextKey, ...rest: [T?]): ContextRef<T> {
  return createInjection<T>(host, key, rest[0], rest.length > 0)
}

describe('provide/inject 解析', () => {
  it('直接父组件提供的值可读到', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, THEME, 'dark')
    expect(inject(child, THEME).value).toBe('dark')
  })

  it('祖先链多级上溯', () => {
    const grand = fake('grand')
    const parent = fake('parent', { parent: grand })
    const child = fake('child', { parent })
    provideContext(grand, LOCALE, 'zh-CN')
    expect(inject(child, LOCALE).value).toBe('zh-CN')
  })

  it('最近的 provider 遮蔽更远的同名 key', () => {
    const grand = fake('grand')
    const parent = fake('parent', { parent: grand })
    const child = fake('child', { parent })
    provideContext(grand, THEME, 'light')
    provideContext(parent, THEME, 'dark')
    expect(inject(child, THEME).value).toBe('dark')
  })

  it('插槽语义：渲染 owner（wrapperComponent）优先于 DOM 父组件', () => {
    // child 被 slots 渲染要求：DOM 父是子组件 slotHost，渲染 owner 是外层 outer
    const outer = fake('outer')
    const slotHost = fake('slotHost', { parent: outer })
    const child = fake('child', { parent: slotHost, wrapper: outer })
    provideContext(outer, THEME, 'outer-theme')
    provideContext(slotHost, THEME, 'slot-theme')
    // 沿 wrapper 走 → 命中 outer，而不是 DOM 链上的 slotHost
    expect(inject(child, THEME).value).toBe('outer-theme')
  })

  it('自身 provide 不算自己可见（与 Vue 一致）', () => {
    const self = fake('self')
    provideContext(self, THEME, 'own')
    expect(inject(self, THEME, 'fallback').value).toBe('fallback')
  })

  it('没有 provider 时用 fallback', () => {
    const child = fake('child', { parent: fake('parent') })
    expect(inject(child, MISSING, 'fallback').value).toBe('fallback')
  })

  it('provide 了 undefined 仍然命中，不再走 fallback', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, VALUE_KEY, undefined)
    expect(inject(child, VALUE_KEY, 'fallback').value).toBe(undefined)
  })

  it('无 provider 也没有 fallback：返回 undefined 并只告警一次', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const child = fake('child', { parent: fake('parent') })
      const ref = inject(child, MISSING)
      expect(ref.value).toBe(undefined)
      expect(ref.value).toBe(undefined)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0][0])).toContain('missing')
    } finally {
      warn.mockRestore()
    }
  })

  it('重复 provide 同一 key 是更新而不是覆盖整张表', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, KEY_A, 1)
    provideContext(parent, KEY_B, 2)
    provideContext(parent, KEY_A, 3)
    expect(inject(child, KEY_A).value).toBe(3)
    expect(inject(child, KEY_B).value).toBe(2)
  })

  it('不同的 ContextKey 互不干扰', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, KEY_ONE, 'one')
    provideContext(parent, KEY_TWO, 'two')
    expect(inject(child, KEY_ONE).value).toBe('one')
    expect(inject(child, KEY_TWO).value).toBe('two')
  })
})

describe('provide/inject 响应式', () => {
  it('provider 更新值后，读 ref.value 的 effect 重跑', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, COUNT, 0)
    const ref = inject<number>(child, COUNT)
    const seen: number[] = []
    effect(() => {
      seen.push(ref.value)
    })
    provideContext(parent, COUNT, 1)
    provideContext(parent, COUNT, 2)
    expect(seen).toEqual([0, 1, 2])
  })

  it('解析是惰性的：先 inject 后 provide 也能读到（字段初始化器场景）', () => {
    const parent = fake('parent')
    // 子组件字段初始化器阶段：父链已挂上，但父组件还没 provide
    const child = fake('child', { parent })
    const ref = inject(child, LATER, 'fallback')
    expect(ref.value).toBe('fallback')
    provideContext(parent, LATER, 'ready')
    expect(ref.value).toBe('ready')
  })

  it('provider 销毁清表后回落到 fallback', () => {
    const parent = fake('parent')
    const child = fake('child', { parent })
    provideContext(parent, THEME, 'dark')
    const ref = inject(child, THEME, 'fallback')
    expect(ref.value).toBe('dark')
    disposeContext(parent)
    expect(ref.value).toBe('fallback')
  })

  it('createContextKey 同一 description 返回同一 Symbol', () => {
    expect(typeof THEME).toBe('symbol')
    expect(createContextKey('theme')).toBe(THEME)
    expect(createContextKey('theme')).not.toBe(LOCALE)
    expect(Symbol.keyFor(THEME)).toBe('compelem:theme')
  })
})
