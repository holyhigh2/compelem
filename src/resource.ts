/**
 * 异步资源
 *
 * 把「一次可能失败、可能被取消、可能重来」的异步读取接进响应式图。
 * 它补的是 `signal / computed / effect` 缺失的那一维：**时间**。三者只有同步语义，
 * 模型里没有「还没有返回」这个状态；一旦接入网络，「请求在飞、值不确定」就必须可被观测、
 * 可被渲染（骨架屏、刷新指示、失败重试）。
 *
 * 负责：
 * - 状态流转（idle / loading / refreshing / ok / error）
 * - source 驱动重取：依赖一变自动重来，不必在调用点手动 `load()`
 * - 生命周期：owner 销毁即 abort，不必手写退订
 * - 竞态：换参时主动 abort 旧请求，只有最新一次的响应能落地
 * - 刷新期保留旧值（refreshing），避免重取时闪回骨架屏
 *
 */
import {
  batch,
  effect,
  onCleanup,
  signal,
  untrack,
  type EffectNode,
  type SignalNode,
} from './signal'

/**
 * 资源状态。
 *
 * `loading` 与 `refreshing` 必须分开：前者表示「还没有值」，后者表示「有旧值、正在更新」。
 * 合成一个布尔 `loading` 会在重取时让界面闪回骨架屏。
 */
export type ResourceStatus = 'idle' | 'loading' | 'refreshing' | 'ok' | 'error'

/**
 * 超时标记：`error` 为它时表示「这次失败是等超时了」，而不是请求本身出错。
 *
 */
export const RESOURCE_TIMEOUT: unique symbol = Symbol('compelem.resource.timeout')

/** [`RESOURCE_TIMEOUT`] 的类型别名，供业务侧标注 */
export type ResourceTimeout = typeof RESOURCE_TIMEOUT

export interface Resource<T> {
  /**
   * 最近一次成功的数据。
   *
   * `refreshing` 期间仍返回旧值（不闪回空），但那个值对应的是**上一次成功的参数**，
   * 不一定是当前 source 对应的。要判断是否过期，把参数一起放进返回值
   * （如 `{ q, items }`）再和当前参数比。
   */
  readonly data: Readonly<SignalNode<T | undefined>>
  /**
   * 最近一次失败的原因；成功后被清空。
   *
   * 超时是 [`RESOURCE_TIMEOUT`]（框架不写文案，由调用点决定怎么展示）；
   * 其余是 loader 抛出的原值（通常是 `Error`）。
   */
  readonly error: Readonly<SignalNode<unknown>>
  readonly status: Readonly<SignalNode<ResourceStatus>>
  /**
   * 手动触发一次取数。**首次拉取与刷新是同一个入口** ——
   * `immediate: false` 时创建后停在 `idle`，第一次调用它就是首拉。
   *
   * 返回本次取数的结算 promise（成功或失败都已处理，不会 reject）；
   * 结果读 `data`、失败读 `error`，它本身不携带返回值。
   * 若 source 当前未就绪（返回 undefined/null/false），不会发请求。
   */
  load(): Promise<void>
  /** 销毁：退订 source、中止在途请求。之后 load 为 no-op */
  dispose(): void
}

/**
 * 资源的**解包视图**：`@resource` 注入的成员就是它。
 *
 * ```ts
 * this.rows.data      // Row[] | undefined —— 直接是值
 * this.rows.busy      // boolean
 * this.rows.load()    // 触发一次取数（首拉与刷新同一个入口）
 * ```
 */
export interface ResourceView<T> {
  /**
   * 最近一次成功的数据。`refreshing` 期间仍返回旧值，不会闪回空。
   *
   * 但旧值属于**上一次成功的参数**：搜索框已改成 `abb`、列表可能还是 `a` 的结果。
   * 判断过期要把参数一起塞进 `T`（如 `{ q, items }`）再比，别假定它和当前参数一致。
   */
  readonly data: T | undefined
  readonly status: ResourceStatus
  /** 最近一次失败的原因；超时是 [`RESOURCE_TIMEOUT`]，其余是 loader 抛出的原值 */
  readonly error: unknown
  /**
   * 是否有请求在飞：`loading || refreshing`。
   *
   * **不是** `status === 'loading'`——只判 loading 会让「有旧值的刷新」期间按钮失效。
   */
  readonly busy: boolean
  /** 手动触发一次取数；返回本次结算 promise，不会 reject。结果读 `data` */
  load(): Promise<void>
}

export interface ResourceOptions {
  /**
   * 超时毫秒数。不设（或 `<= 0`）表示不限时，一直等到 loader 自己结算。
   *
   * 到时后状态转 `error`、`error` 的值为 [`RESOURCE_TIMEOUT`]（不是 `Error`，
   * 文案由调用点决定怎么展示），同时 abort 在途请求
   */
  timeout?: number
  /**
   * loader 的**同步执行段**是否参与依赖收集（默认 `false`）
   *
   * 只收同步段：`currentEffect` 是同步上下文，`await` 之后的读取不登记依赖
   * ——不报错也不告警，只是改了那个信号不会重取。async loader 请把读取全部
   * 提到第一个 `await` 之前，或改用 `source` 显式声明依赖。
   * 详见 `@resource` 的 `ResourceLoader` 类型注释。
   */
  track?: boolean
  /**
   * 是否在创建后立即取一次（默认 `true`）。
   *
   * `false` 时停在 `idle`、一个请求都不发，直到第一次 `load()`——
   * 用于「用户点了才开始拉」的场景。`load()` 会把资源转为已武装状态，
   * 之后 source/依赖的变化照常触发重取。
   */
  immediate?: boolean
}

/**
 * track 模式下 loader 正在同步执行 → 此期间读到的**自身**信号不得登记为依赖
 * （否则「取数 → 写 data → 触发重取」自激）。视图侧用 `untrackIfInTrackLoader` 包住读取。
 */
let trackLoaderDepth = 0

/**
 * 在 track loader 的同步段里读取自身信号时摘掉依赖；其余时机原样读取（保持响应式）。
 */
export function untrackIfInTrackLoader<T>(read: () => T): T {
  return trackLoaderDepth > 0 ? untrack(read) : read()
}

/**
 * 创建一个异步资源。
 *
 * @param loader 取数函数。接收 `AbortSignal`，必须把它传给底层请求（fetch 的 signal 选项），
 *   否则取消只能丢弃结果、不能真正中止请求。
 * @param source 依赖源。返回 `undefined / null / false` 时跳过本次取数（参数未就绪的常见场景）；
 *   不传则创建后立即取一次，之后只能靠 `load()`。
 * @param opts 选项
 *
 * @example
 * const res = createResource(
 *   (signal) => fetch(url, { signal }).then(r => r.json()),
 *   () => params.id || undefined,
 * )
 * // res.status.value === 'loading' | 'refreshing' | 'ok' | 'error' | 'idle'
 */
export function createResource<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  source?: () => unknown,
  opts: ResourceOptions = {},
): Resource<T> {
  const data = signal<T | undefined>(undefined)
  const error = signal<unknown>(undefined)
  const status = signal<ResourceStatus>('idle')
  /** 手动 load 的触发器：effect 读它，自增即触发重跑 */
  const nonce = signal(0)

  /** 当前在途请求，仅用于 dispose 兜底（正常路径由 cleanup 中止） */
  let inflight: AbortController | null = null
  /** 每次发起取数自增；只有最新一次的响应能落地 */
  let seq = 0
  /** 是否拿到过值——决定下一次是 loading 还是 refreshing */
  let hasValue = false
  /** 是否已武装：`immediate: false` 时为 false，首次 load 才置 true */
  let armed = opts.immediate !== false
  /** dispose 后冻结：effect 已退订，再 load 不会有人唤醒等待者，必须直接结算 */
  let disposed = false
  /** 最新一次取数的结算 promise，供 load 返回 */
  /**
   * `load()` 的等待者：**下一次取数**落定时统一唤醒。
   *
   * 不能用 `current` 直接返回：`load()` 里的 `nonce.value++` 在 `batch()` 内（事件
   * 派发、`@watch` 回调都是）只入队不重跑 effect，此刻 `current` 还是上一次的 promise。
   */
  let waiters: Array<() => void> = []
  function flushWaiters() {
    if (waiters.length === 0) return
    const ws = waiters
    waiters = []
    for (let i = 0; i < ws.length; i++) ws[i]()
  }

  function start(): Promise<void> {
    const my = ++seq
    const ctrl = new AbortController()
    inflight = ctrl

    status.value = hasValue ? 'refreshing' : 'loading'

    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = opts.timeout

    const settle = () => {
      if (timer !== undefined) clearTimeout(timer)
      if (inflight === ctrl) inflight = null
    }

    // 用户提供的 signal 监听器在 abort 时同步执行，抛错就会让 abort() 本身抛出：
    // 这条路径上的调用方（超时结算 / onCleanup）都不允许被它打断
    const safeAbort = () => {
      try {
        ctrl.abort()
      } catch {
        /* 监听器抛错：请求已标记取消，异常不影响资源状态机 */
      }
    }

    // 超时必须由这里自己结算：loader 若没把 signal 传给底层请求，abort() 不会让它 reject，
    // 只靠 abort 的超时会永远停在 loading
    const gate = new Promise<never>((_, reject) => {
      if (timeout === undefined || timeout <= 0) return
      timer = setTimeout(() => {
        timedOut = true
        // 先 abort：让底层请求尽快释放连接。代价是 loader 的 AbortError 会在
        // 微任务队列里抢在本次 reject 之前赢得 race —— 所以下面 timedOut 分支
        // 不采用 race 给出的那个错误（它说的是「取消」，不是「超时」）。
        safeAbort()
        reject(RESOURCE_TIMEOUT)
      }, timeout)
    })

    // 换参或 owner 销毁时中止在途请求；迟到的响应由 seq 判定丢弃。
    onCleanup(() => {
      settle()
      safeAbort()
    })

    let p: Promise<T>
    try {
      // 依赖收集有两种口径：
      // - opts.track（装饰器模式）：loader 即 source，同步段里读到的信号成为依赖，
      //   参数变化自动重取。source 同时给出时以 source 为准（显式胜过隐式）。
      // - 默认：untrack 掉 loader 内的读取，依赖只由 source 决定。
      if (opts.track && source === undefined) {
        // 读**自己**的 data/status 会成为自依赖（取数 → 写 data → 重取 → …）：
        // 视图侧靠 `untrackIfInTrackLoader` 把这类读取摘出依赖
        // 深度计数：嵌套创建 track 资源时内层 finally 不能把外层仍在执行的
        // 同步段提前复位（否则外层后续读取重新被收集，视图侧也会误判）
        trackLoaderDepth++
        try {
          p = loader(ctrl.signal)
        } finally {
          trackLoaderDepth--
        }
      } else {
        p = untrack(() => loader(ctrl.signal))
      }
    } catch (e) {
      // 同步抛出也要按失败处理，不能让它穿透 effect
      p = Promise.reject(e)
    }

    return Promise.race([p, gate]).then(
      (v) => {
        settle()
        // 已被新一次取数取代，静默丢弃
        if (my !== seq || ctrl.signal.aborted) {
          if (my === seq) flushWaiters()
          return
        }
        batch(() => {
          hasValue = true
          data.value = v
          error.value = undefined
          status.value = 'ok'
        })
        flushWaiters()
      },
      (e) => {
        settle()
        if (my !== seq) return
        // 超时是我们自己触发的，此时 ctrl 已被 abort，必须先于下面的取消分支判断
        if (timedOut) {
          batch(() => {
            error.value = RESOURCE_TIMEOUT
            status.value = 'error'
          })
          flushWaiters()
          return
        }
        // 主动取消（换参 / dispose）不是失败：状态由接替它的那次取数决定；
        // 但没有接替者（dispose）时，等 load() 的人不能被永久挂着
        if (ctrl.signal.aborted) {
          flushWaiters()
          return
        }
        batch(() => {
          error.value = e
          status.value = 'error'
        })
        flushWaiters()
      },
    )
  }

  const node: EffectNode = effect(() => {
    // 裸读 nonce 登记依赖，使 load() 的自增能触发重跑
    // eslint-disable-next-line no-unused-expressions
    nonce.value

    // 未武装（immediate: false）时一个请求都不发：load() 会置 armed 再自增 nonce
    if (!armed) {
      status.value = 'idle'
      // load() 的等待者在这里就结束：这一轮不会有取数落定
      flushWaiters()
      return
    }

    if (source !== undefined) {
      const key = source()
      // 参数未就绪就不发请求：调用点不必在外面包 if
      if (key === undefined || key === null || key === false) {
        status.value = 'idle'
        flushWaiters()
        return
      }
    }

    start()
  })

  return {
    data,
    error,
    status,
    load() {
      // dispose 已退订 effect：此时再入队等待者永远不会被唤醒（JSDoc 约定为 no-op）
      if (disposed) return Promise.resolve()
      // 未武装的资源由 load 转正：先置 armed 再自增，effect 会带着新状态重跑
      armed = true
      // 返回「下一次取数落定」的 promise。不能用 current：nonce 的写入在 batch()
      // 内只入队不重跑 effect，此刻 current 还是上一次的 promise
      const p = new Promise<void>((resolve) => waiters.push(resolve))
      nonce.value++
      return p
    },
    dispose() {
      if (disposed) return
      disposed = true
      // 退订 + 触发 cleanup（内含 abort）。cleanup 抛错也必须继续收尾，
      // 否则等待者永久挂起、inflight 引用与状态都停在旧值。
      try {
        node.dispose()
      } finally {
        try {
          inflight?.abort()
        } catch {
          /* 同 safeAbort：监听器抛错不阻断后续收尾 */
        }
        inflight = null
        // 等 load() 的调用方不能被永久挂着
        flushWaiters()
        // 销毁后退回 idle：否则留着一个永远停在 loading/refreshing 的视图，
        // 调用方读 status 会以为请求还在飞
        status.value = 'idle'
      }
    },
  }
}


