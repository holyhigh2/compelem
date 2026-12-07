/**
 * 运行时身份与单实例契约。
 *
 * 全局调度器与 `constants.ts` 里的模块级注册表都是**按模块实例**存在的：
 * 宿主里出现两份 compelem（重复依赖、多版本共存）会形成两个调度岛，
 * 跨副本的 batch、事件委托与组件注册全部失效。
 *
 * 本模块不 import 任何其它模块（`signal` 入口要保持零依赖），
 * 由入口在模块求值时调用 `registerRuntime()`；发现第二份实例时告警一次。
 */

/** 生态握手契约版本（`__COMPELEM_ECOSYSTEM__.core.version`）。 */
export const CORE_META_VERSION = 4

const TOKEN_KEY = Symbol.for('compelem.runtime.token')
const ECOSYSTEM_KEY = '__COMPELEM_ECOSYSTEM__'

type EcosystemNamespace = {
  core?: { version: number }
  duplicates?: number
  warnedDuplicate?: boolean
}

export type RuntimeToken = { version: number }

/** 当前模块实例自己的 token；同一个实例重复调用必须复用同一个对象 */
let ownToken: RuntimeToken | undefined

/**
 * 登记当前运行时实例。返回是否属于第二份（及更多）副本。
 * 幂等：同一模块实例多次调用只登记一次。
 */
export function registerRuntime(): boolean {
  const g = globalThis as any
  const existing: RuntimeToken | undefined = g[TOKEN_KEY]
  const token = ownToken ?? (ownToken = { version: CORE_META_VERSION })
  const duplicate = existing !== undefined && existing !== token
  if (!duplicate) {
    g[TOKEN_KEY] = token
    return false
  }

  const ns: EcosystemNamespace = (g[ECOSYSTEM_KEY] ||= {})
  ns.duplicates = (ns.duplicates ?? 0) + 1
  if (!ns.warnedDuplicate) {
    ns.warnedDuplicate = true
    const existingVersion = existing?.version ?? 'unknown'
    console.warn(
      `[compelem] multiple runtime instances detected (v${existingVersion} + v${CORE_META_VERSION}). ` +
        'Each copy owns its scheduler and module-level registries, so batching, event delegation and component registration are not shared. ' +
        'Deduplicate compelem in your bundler (Vite resolve.dedupe, webpack resolve.alias, or pnpm overrides).'
    )
  }
  return true
}
