// 过渡时长与 View Transition 挂起：直接调 runLeave / createViewTransition，只用 light DOM
import { createViewTransition } from 'compelem'
import { runLeave } from '../../../src/transition/leave'

;(window as any).__api = { runLeave, createViewTransition }
;(window as any).__ready = true
