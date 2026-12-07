import { signal } from "./signal"

/**
 * 上下文键：Symbol（不带值类型）。
 *
 * 值的类型由 `provide<T>(key, value)` / `inject<T>(key, fallback)` 在调用处表达，
 * key 只负责“是谁”，不参与类型推导——避免把值类型绑死在 key 上。
 *
 * 只接受 `createContextKey()` 创建的 symbol 键：字符串键的拼写错误、跨库撞名在
 * 编译期不可见，而 inject 找不到 provider 是静默失败，排查成本高。
 */
export type ContextKey = symbol

/**
 * 创建一个上下文键。
 *
 * - `description` 用于 Symbol 描述与全局注册表键，便于调试与告警信息；
 *   建议带命名空间（如 `my-lib.theme`），避免不同库同名；
 * - 使用 `Symbol.for`：同一库被打包多份时两端仍能拿到同一个键（普通 Symbol 不行）。
 *
 * ```ts
 * export const THEME_KEY = createContextKey('theme')
 * ```
 */
export function createContextKey(description: string): ContextKey {
  return Symbol.for(`compelem:${description}`) as ContextKey
}

/**
 * `inject()` 的返回值：一个**惰性 + 响应式**的只读引用。
 *
 * 为什么不是直接返回值：
 * 1. 组件的字段初始化器在构造期执行，那时元素还没 `connect`、父组件链尚未建立，
 *    直接解析只能拿到 `undefined`；用 getter 把解析推迟到第一次读取（render / mounted）就没有这个坑。
 * 2. provider 侧的值存在 signal 里，getter 在 effect 中读取会自动建立依赖——
 *    provider 调 `provide(key, 新值)` 时，所有读它的组件会重新渲染；传裸值则只能读到首帧快照。
 *
 * ```ts
 * const THEME_KEY = createContextKey<string>('theme')
 * theme = this.inject(THEME_KEY, 'light')   // 字段初始化器里安全
 * render() { return h`<p class="${this.theme.value}">…</p>` }
 * ```
 */
export interface ContextRef<T = any> {
  readonly value: T
}

/**
 * 组件树查找起点：只要求能沿父链上溯（供单测用结构类型注入假节点）。
 */
export interface ContextHost {
  readonly wrapperComponent?: ContextHost | undefined
  readonly parentComponent?: ContextHost | undefined
}

/** provider 表挂在实例的 Symbol 键上：不进公开实例形状、不可枚举、不参与 JSON */
const CONTEXT = Symbol('compelem.context')

type ProviderTable = Map<ContextKey, { value: any }>

function tableOf(host: any): ProviderTable | undefined {
  return host?.[CONTEXT]
}

/**
 * 向上找 provider 的 signal 节点。
 *
 * 跳链规则是 `wrapperComponent ?? parentComponent`——**渲染 owner 优先**，不是 DOM 父节点。
 * 这两者在插槽场景正好相反：插槽内容的 DOM 父节点是子组件，但渲染它的却是外层父组件；
 * 按 Vue 的 provide/inject 语义，插槽内容应该看到**外层父组件**提供的值。
 */
function findNode(host: ContextHost, key: ContextKey) {
  let cur: ContextHost | undefined = host.wrapperComponent ?? host.parentComponent
  while (cur) {
    const node = tableOf(cur)?.get(key)
    if (node) return node
    cur = cur.wrapperComponent ?? cur.parentComponent
  }
}

/**
 * 在组件上登记一个上下文值（`CompElem#provide` 的实现）。
 *
 * 时机：必须早于**消费者第一次读取**。写在构造器、`propsReady`、`beforeMount` 都行；
 * 写到 `mounted()` 里就太晚了——子组件在父组件 setup 期间就挂载并读完了。
 * 重复 `provide` 同一个 key 是**更新**（signal 赋值），不是覆盖整张表。
 *
 * 更早的读取（provider 尚未出现）**不会建立依赖**：`inject()` 的 getter 每次读都
 * 沿父链重新查找，但「当时没找到」不会记住这个位置，之后 `provide` 也不会主动触发
 * 重渲染——新值只在消费者下一次渲染时可见。依赖稳定性的前提是先 provide 后读。
 */
export function provideContext(host: object, key: ContextKey, value: any): void {
  let table = tableOf(host)
  if (!table) {
    table = new Map()
    // 不可枚举：组件实例常被打印/序列化，上下文表不该出现在里面
    Object.defineProperty(host, CONTEXT, { value: table, configurable: true })
  }
  const node = table.get(key)
  if (node) node.value = value
  else table.set(key, signal(value))
}

/** 组件销毁时清表（signal 随之失去引用） */
export function disposeContext(host: object): void {
  tableOf(host)?.clear()
}

/**
 * 创建惰性注入引用（`CompElem#inject` 的实现）。
 *
 * `hasFallback` 必须由调用方按「实参个数」传入：`inject(KEY)` 与 `inject(KEY, undefined)`
 * 语义不同——后者是「明确以 undefined 兜底」，前者是「没提供就告警」。
 */
export function createInjection<T>(
  host: ContextHost,
  key: ContextKey,
  fallback?: T,
  hasFallback = false
): ContextRef<T> {
  let warned = false
  return {
    get value(): T {
      const node = findNode(host, key)
      if (node) return node.value
      if (hasFallback) return fallback as T
      if (process.env.DEV && !warned) {
        warned = true
        // 每处注入只提示一次：getter 会在每个渲染 effect 里跑
        console.warn(
          `[compelem] inject("${key.description ?? String(key)}") found no provider in the parent chain; ` +
          `pass a fallback (inject(key, fallback)) or provide it above.`
        )
      }
      return undefined as T
    }
  }
}
