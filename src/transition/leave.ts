/**
 * 离场（leave）运行时入口。
 *
 * 离场实现在 `./core`，与入场共用批量队列和强制重排；本模块提供类型名与导出面。
 */
import type { TransitionSpec } from '../types'

/** `transition="fade"` 或 `{ name, duration, delay }` */
export type LeaveSpec = TransitionSpec

export {
  LEAVING_ATTR,
  INDEX_VAR,
  nextFrame,
  prefersReducedMotion,
  normalizeSpec,
  transitionInfoOf,
  transitionMsOf,
  whenTransitionEnds,
  stripViewKeyMarkers,
  runLeave,
  cancelEnter,
} from './core'
export type { NormalizedSpec, TransitionInfo } from './core'
