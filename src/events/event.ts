import { debounce, each, get, isFunction, noop, once, startsWith, throttle } from "myfx";
import { CompElem } from "../CompElem";
import { DefinitionCompEmitMap, DefinitionCompEventMap, DefinitionComponentMap } from "../constants";
import { batch } from "../signal";
import { _getSuper, fieldGet, showError, showTagError, showWarn, tagNameLower } from "../utils";
import { addExtEvent, isExtEvent } from "./extends";

const MODI_EV_DEBOUNCE = /^debounce(?::.+)?$/;
const MODI_EV_THROTTLE = /^throttle(?::.+)?$/;
const MODI_EV_SELF = 'self';
const MODI_EV_STOP = 'stop';
const MODI_EV_PREVENT = 'prevent';
const MODI_EV_ONCE = 'once';
const MODI_EV_CAPTURE = 'capture';
const MODI_EV_PASSIVE = 'passive';
const MODI_EV_MOUSE_LEFT = 'left';
const MODI_EV_MOUSE_RIGHT = 'right';
const MODI_EV_MOUSE_MIDDLE = 'middle';
const MODI_EV_KEYBOARD_COMBO_CTRL = 'ctrl';
const MODI_EV_KEYBOARD_COMBO_ALT = 'alt';
const MODI_EV_KEYBOARD_COMBO_SHIFT = 'shift';
const MODI_EV_KEYBOARD_COMBO_META = 'meta';
const MODI_EV_KEYBOARD_KEY_MAP: Record<string, any> = {
  'esc': 'escape'
};
/**
 * **非键名**修饰符 token 全集。
 *
 * `parseModifiers` 靠它把修饰符与「键盘按键名」分开：`checkKeys` 只在 KeyboardEvent
 * 分支被读（见 `wrapListener` 的 `checkKeys.includes(e.key)`），任何混进去的非键
 * token 都会让该判断恒为假 —— 于是 `@keydown.stop.prevent`、`@keydown.once`、
 * `@keydown.debounce:100` 这类写法**回调永不触发**（修饰符本身仍生效）。
 */
const MODI_EV_NON_KEY_TOKENS = new Set([
  MODI_EV_SELF,
  MODI_EV_STOP,
  MODI_EV_PREVENT,
  MODI_EV_ONCE,
  MODI_EV_CAPTURE,
  MODI_EV_PASSIVE,
  MODI_EV_MOUSE_LEFT,
  MODI_EV_MOUSE_RIGHT,
  MODI_EV_MOUSE_MIDDLE,
  MODI_EV_KEYBOARD_COMBO_CTRL,
  MODI_EV_KEYBOARD_COMBO_ALT,
  MODI_EV_KEYBOARD_COMBO_SHIFT,
  MODI_EV_KEYBOARD_COMBO_META,
]);
const MODI_PARAM_DIVIDER = ":";

/*************************************************************
 * 事件修饰符
 * @author holyhigh2
 * 
 * 全部通用 debounce/once/throttle/capture/passive 可组合
 * 原生通用 stop/prevent/self 可组合
 * 鼠标 left/right/middle 不可组合
 * 键盘 ctrl/alt/shift/meta 可组合 esc/letters... 不可组合,多个key并列式表示可选
 * 
 * 部分修饰符支持参数，使用冒号传参如：throttle:100 / debounce:100
 *************************************************************/
const VFN = () => { }
export type EvHadler = (ev: Event) => any

const NeedBindCache = new WeakMap<Function, boolean>()
function needBind(cbk: Function): boolean {
  let v = NeedBindCache.get(cbk)
  if (v === undefined) {
    v = fieldGet(globalThis, cbk.name) !== cbk
    NeedBindCache.set(cbk, v)
  }
  return v
}

const BindCache = new WeakMap<Function, WeakMap<object, Function>>()
function bindOnce(cbk: Function, comp: object): any {
  let m = BindCache.get(cbk)
  if (!m) {
    m = new WeakMap()
    BindCache.set(cbk, m)
  }
  let b = m.get(comp)
  if (!b) {
    b = cbk.bind(comp) as Function
    m.set(comp, b)
  }
  return b
}

const EvNameCache = new Map<string, { evName: string; parts: string[]; flags: ModiFlags }>()
/**
 * "click.stop.prevent.debounce:100" → { evName: 'click', parts: [...], flags: {...} }
 */
function parseEventName(fullName: string) {
  let r = EvNameCache.get(fullName)
  if (r === undefined) {
    if (EvNameCache.size > 512) EvNameCache.clear()
    let parts = fullName.split('.');
    const evName = parts.shift()!
    // 扩展事件（outside/mutate/resize）的 parts 是它自己的修饰符（mousedown/tree/attr…），
    // 不是键盘按键名：不能进 checkKeys，也不能触发「键名过滤只对键盘事件生效」的误报
    r = { evName, parts, flags: Object.freeze(parseModifiers(parts, evName, isExtEvent(evName))) as ModiFlags };
    EvNameCache.set(fullName, r)
  }
  return r;
}

interface ModiFlags {
  prevent: boolean
  stop: boolean
  self: boolean
  capture: boolean
  once: boolean
  passive: boolean
  left: boolean
  right: boolean
  middle: boolean
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
  /** debounce/throttle 参数毫秒，0=无 */
  debounceMs: number
  throttleMs: number
  /** KeyboardEvent 过滤键（已映射 esc→escape，剔除四个组合修饰符）；null=不过滤 */
  checkKeys: string[] | null
}

function parseModifiers(parts: string[], evName = '', extEvent = false): ModiFlags {
  let debounceMs = 0
  let throttleMs = 0
  let checkKeys: string[] | null = null
  for (let i = 0; i < parts.length; i++) {
    if (!debounceMs && MODI_EV_DEBOUNCE.test(parts[i])) {
      debounceMs = paramMs(parts[i], 'debounce')
    }
    if (!throttleMs && MODI_EV_THROTTLE.test(parts[i])) {
      throttleMs = paramMs(parts[i], 'throttle')
    }
    let p = parts[i]
    // 组合修饰符（ctrl/alt/shift/meta）在别处按 e.ctrlKey 等判定，不进 checkKeys
    if (MODI_EV_NON_KEY_TOKENS.has(p)) continue;
    // 带参数的流程修饰符同理（debounce:100 / throttle:100）
    if (MODI_EV_DEBOUNCE.test(p) || MODI_EV_THROTTLE.test(p)) continue;
    // 扩展事件的 token（mousedown/tree/attr/child/char）不是键名
    if (extEvent) continue;
    // 其余 token 一律视为按键名：`e.key` 的大小写随 shift 变化（Enter / ENTER / enter），
    // 统一按小写比较（esc 先映射成 KeyboardEvent.key 的 'escape'）
    const key = (MODI_EV_KEYBOARD_KEY_MAP[p] || p).toLowerCase()
    const list = checkKeys ?? (checkKeys = [])
    if (!list.includes(key)) list.push(key)
  }
  if (checkKeys && checkKeys.length === 0) checkKeys = null
  if (process.env.DEV && !extEvent) devCheckModifiers(parts, evName, checkKeys)
  return {
    prevent: parts.includes(MODI_EV_PREVENT),
    stop: parts.includes(MODI_EV_STOP),
    self: parts.includes(MODI_EV_SELF),
    capture: parts.includes(MODI_EV_CAPTURE),
    once: parts.includes(MODI_EV_ONCE),
    passive: parts.includes(MODI_EV_PASSIVE),
    left: parts.includes(MODI_EV_MOUSE_LEFT),
    right: parts.includes(MODI_EV_MOUSE_RIGHT),
    middle: parts.includes(MODI_EV_MOUSE_MIDDLE),
    ctrl: parts.includes(MODI_EV_KEYBOARD_COMBO_CTRL),
    alt: parts.includes(MODI_EV_KEYBOARD_COMBO_ALT),
    shift: parts.includes(MODI_EV_KEYBOARD_COMBO_SHIFT),
    meta: parts.includes(MODI_EV_KEYBOARD_COMBO_META),
    debounceMs,
    throttleMs,
    checkKeys
  }
}

/** 流程修饰符的毫秒参数：缺省 100；显式 `0` 表示关闭；非法值告警后回落 100 */
function paramMs(token: string, name: string): number {
  const raw = token.split(MODI_PARAM_DIVIDER)[1]
  if (raw === undefined || raw === '') return 100
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) {
    if (process.env.DEV) showWarn(`event modifier "${name}" expects a non-negative number of ms, got "${raw}" (fallback 100)`)
    return 100
  }
  return n
}

/**
 * 修饰符写错的静默面收敛（仅 DEV，提示级）：
 * - 鼠标键 left/right/middle 是 AND：同时写两个恒不触发；
 * - 键名过滤只在 KeyboardEvent 分支生效，写在 click/mouseover 上等于没写；
 * - 拼错的 token 会被当成键名，静默无效。
 */
function devCheckModifiers(parts: string[], evName: string, checkKeys: string[] | null) {
  const mouseCount = countTokens(parts, [MODI_EV_MOUSE_LEFT, MODI_EV_MOUSE_RIGHT, MODI_EV_MOUSE_MIDDLE])
  if (mouseCount > 1) {
    showWarn(`event "${evName}": ${MODI_EV_MOUSE_LEFT}/${MODI_EV_MOUSE_RIGHT}/${MODI_EV_MOUSE_MIDDLE} are ANDed and can never match together`)
  }
  if (checkKeys !== null && evName !== '' && !startsWith(evName, 'key')) {
    showWarn(`event "${evName}": key filter [${checkKeys.join(', ')}] only applies to keyboard events (keydown/keyup/keypress)`)
  }
}

function countTokens(parts: string[], tokens: string[]): number {
  let n = 0
  for (const t of tokens) if (parts.includes(t)) n++
  return n
}

/**
 * 键鼠过滤修饰符是否存在。
 *
 * 过滤发生在 wrapListener 内部（`return` 掉不匹配的事件），所以 `.once` 不能交给
 * 原生 `addEventListener` 或委托派发层去摘——那会在**第一个**事件（哪怕被过滤掉）
 * 就把监听消耗掉。带过滤时 once 必须收到过滤之后的最内层。
 */
function hasInputFilter(f: ModiFlags): boolean {
  return !!(f.checkKeys || f.left || f.right || f.middle || f.ctrl || f.alt || f.shift || f.meta)
}

/**
 * 流程控制包装：debounce / throttle / once
 * once 只在**组件事件**路径（addEmitEvent）与「带键鼠过滤的视图事件」由此实现
 *
 * 最内层包一次 `batch`：handler 里连续写多个 state 时只 flush 一轮。
 * 与 Vue/Lit 的「一次事件一次更新」对齐；flush 仍是同步的，handler 返回时 DOM 已落定。
 */
function wrapControlFn(cbk: EvHadler, f: ModiFlags, applyOnce = false) {
  const user: EvHadler = cbk ?? VFN;
  let c: EvHadler = (arg: any) => batch(() => user(arg));
  if (f.debounceMs) c = debounce(c, f.debounceMs)
  if (f.throttleMs) c = throttle(c, f.throttleMs)
  if (applyOnce && f.once) c = once(c)
  return c
}

/**
 * 纯修饰符监听器包装：stop/prevent/self/鼠标/键盘
 * @param delegated 委托模式下 self 由外层分发器（handleEvent）判定，此处跳过
 */
function wrapListener(c: EvHadler, f: ModiFlags, delegated = false): { handler: EvHadler; options: { capture: boolean; once: boolean; passive: boolean } } {
  // 带键鼠过滤时 once 由最内层 once() 承担（见 hasInputFilter），不能交给原生
  let options = { capture: f.capture, once: f.once && !hasInputFilter(f), passive: f.passive }
  if (!f.prevent && !f.stop && !f.self && !f.left && !f.right && !f.middle && !f.ctrl && !f.alt && !f.shift && !f.meta && !f.checkKeys) {
    return { handler: c, options }
  }
  let handler = (e: Event) => {
    if (f.prevent) e.preventDefault();
    if (f.stop) e.stopPropagation();
    if (!delegated && f.self && e.target !== e.currentTarget) return;

    if (e instanceof MouseEvent) {
      if (f.left && e.button != 0) return;
      if (f.right && e.button != 2) return;
      if (f.middle && e.button != 1) return;
    } else if (e instanceof KeyboardEvent) {
      if (f.ctrl && !e.ctrlKey) return;
      if (f.alt && !e.altKey) return;
      if (f.shift && !e.shiftKey) return;
      if (f.meta && !e.metaKey) return;

      if (f.checkKeys && !f.checkKeys.includes(e.key.toLowerCase())) return;
    }
    c(e)
  }
  return { handler, options }
}

function applyEventModifiers(cbk: EvHadler, f: ModiFlags, delegated = false) {
  // 带键鼠过滤时把 once 收进最内层（过滤之后），否则第一个被过滤掉的事件就会把它消耗掉
  let c = wrapControlFn(cbk, f, hasInputFilter(f))
  return wrapListener(c, f, delegated)
}

export function addEmitEvent(node: Element, component: CompElem<any>, evName: string, c: EvHadler) {
  let evMap = component._subComponentEventMap.get(node)
  if (!evMap) {
    evMap = {}
    component._subComponentEventMap.set(node, evMap)
  }
  evMap[evName] = c
}

//捕获事件（CAPTURE）
//focus/blur 不冒泡，只能靠捕获趟拿；wheel 本身冒泡（bubbles: true），归捕获与 passive 语义一致
const CAPTURE_EVENTS = new Set([
  'focus', 'blur', 'visibilitychange', 'wheel'
]);
//特殊传播（NO_DELEGATE）
const NO_DELEGATE_EVENTS = new Set([
  'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave'
]);
//元素事件（ELEMENT）
const ELEMENT_EVENTS = new Set([
  //资源加载类（重名、早发、无传播）
  'load', 'error', 'abort',
  //媒体类（依附元素实例状态）
  'play', 'pause', 'playing', 'waiting', 'canplay', 'canplaythrough',
  'loadedmetadata', 'loadeddata', 'ended', 'timeupdate', 'volumechange',
  'seeking', 'seeked', 'progress', 'stalled', 'suspend', 'emptied',
  'ratechange', 'durationchange', 'loadstart',
  //CSS 过渡 / 动画
  'transitionstart', 'transitionrun', 'transitionend', 'transitioncancel',
  'animationstart', 'animationend', 'animationcancel', 'animationiteration',
  //元素级滚动（高频、无冒泡、passive 需精细控制）
  'scroll',
  //slot 元素特有
  'slotchange'
]);

interface EventState {
  //[evName, cbk, node, binded?]
  bindList: Array<[string, Function, Node, Function?]>
  /**
   * flush 时仍游离在文档外的条目：首屏模板、子视图 fragment 在插入前就会 flush，
   * 此刻不能按元素逐个挂监听（否则节点会被组件级 AbortController 持有到销毁）。
   * 先寄存，待节点进入文档后再按委托绑定。
   */
  deferredBindings: Array<[string, Function, Node, Function?]>
  /** 已完成一轮寄存的微任务重试（防止永久游离的条目无限重排） */
  deferredBindScheduled: boolean
  //{ name@fnName : fn }
  docoEventMap: Map<string, Function>
  //node -> (evName + 相位桶) -> [{ handler, flags, fired? }]
  handlerMap: WeakMap<Element, Map<string, Array<DelegEntry>>>
  //无法 signal 化的注册（扩展事件全局监听）释放函数集合
  releaseList: Array<Function>
  //'b:'|'c:' + evName
  delegationKeySet: Set<string>
  abortController: AbortController | undefined
  dispatchC: (e: Event) => void
  dispatchB: (e: Event) => void
}

/** 委托条目；`fired` 只用于「带键鼠过滤的 once」——派发层据此在真正触发后摘表 */
interface DelegEntry {
  handler: EvHadler
  flags: ModiFlags
  fired?: { v: boolean }
}

const ComponentEventStateMap = new WeakMap<CompElem, EventState>()

function getState(comp: CompElem): EventState {
  let s = ComponentEventStateMap.get(comp)
  if (!s) {
    s = {
      bindList: [],
      deferredBindings: [],
      deferredBindScheduled: false,
      docoEventMap: new Map(),
      handlerMap: new WeakMap(),
      releaseList: [],
      delegationKeySet: new Set(),
      abortController: undefined,
      dispatchC: e => dispatchDelegated(comp as CompElem<any>, e, true),
      dispatchB: e => dispatchDelegated(comp as CompElem<any>, e, false)
    }
    ComponentEventStateMap.set(comp, s)
  }
  return s
}

/**
 * 获取事件注册队列
 */
export function getEventBindList(comp: CompElem<any>): Array<[string, Function, Node, Function?]> {
  return getState(comp).bindList
}

/**
 * 创建 AbortController
 */
function initEventHandlers(comp: CompElem<any>) {
  let s = getState(comp)
  if (!s.abortController) {
    s.abortController = new AbortController();
  }
}


/**
 * 沿构造器原型链合并 `@event` 声明表（按 name@fnName 去重）——**类级缓存**。
 */
const FamilyEventsCache = new WeakMap<Function, Array<Record<string, any>>>()
function collectFamilyEvents(ctor: Function): Array<Record<string, any>> {
  let merged = FamilyEventsCache.get(ctor)
  if (merged === undefined) {
    merged = []
    const eventKeys = new Set<string>()
    let c: any = ctor
    while (c && c !== CompElem) {
      const ownEvents = DefinitionCompEventMap.get(c)
      if (ownEvents) {
        for (let i = 0; i < ownEvents.length; i++) {
          const { name, fnName } = ownEvents[i]
          const key = name + '@' + fnName
          if (eventKeys.has(key)) continue
          eventKeys.add(key)
          merged.push(ownEvents[i])
        }
      }
      c = _getSuper(c as any)
    }
    FamilyEventsCache.set(ctor, merged)
  }
  return merged
}

/**
 * 统一 flush 事件绑定队列。
 *
 * @param forceDetached 微任务兜底专用：仍游离在文档外的条目也按逐元素监听绑定。
 *   常规调用只处理已入文档的节点，其余寄存到 `deferredBindings`，等节点插入后
 *   （mount 末尾 / 子视图插入后 / 插槽 append 后）再走 shadowRoot 委托。
 */
export function bindEvents(comp: CompElem<any>, forceDetached = false) {
  let s = getState(comp)

  //1. render & subview
  const pending = s.bindList
  if (pending.length > 0 || s.deferredBindings.length > 0) {
    s.bindList = []
    const deferred = s.deferredBindings
    s.deferredBindings = []
    // 上一轮寄存的条目与本轮新增合并后统一处理
    const all = pending.length > 0
      ? (deferred.length > 0 ? pending.concat(deferred) : pending)
      : deferred
    for (let i = 0; i < all.length; i++) {
      let v: any = all[i]
      let evName = v[0], cbk = v[1], node = v[2]
      if (!node) continue
      if (v[3]) continue
      if (!cbk) continue
      // 首屏模板 / 子视图 fragment 在插入前就会 flush：此刻注册会退化成逐元素监听，
      // 并被组件级 AbortController 强持有（keyed 删除的行节点直到组件销毁才释放）。
      // 先寄存，待节点入文档后再按委托绑定；微任务兜底对「始终没进文档」的条目
      // 继续按逐元素绑定。
      if (!forceDetached && node instanceof Element && !node.isConnected) {
        s.deferredBindings.push(v)
        continue
      }
      if (cbk === noop) {
        const f = parseEventName(evName).flags
        if (!f.prevent && !f.stop) continue
        registerEvent(comp, evName, noop, node)
        v[3] = noop
        continue
      }
      let handler = needBind(cbk) ? bindOnce(cbk, comp) : cbk
      registerEvent(comp, evName, handler, node)
      v[3] = noop
    }
    if (s.deferredBindings.length > 0) scheduleDeferredBind(comp)
  }

  //2. @event（原型链合并结果类级缓存，实例侧只按 docoEventMap 去重防重复注册）
  const events = collectFamilyEvents(comp.constructor)
  if (events.length > 0) {
    for (let i = 0; i < events.length; i++) {
      const { name, targetFn, fnName } = events[i]
      let key = name + '@' + fnName
      if (s.docoEventMap.has(key)) continue
      let eventTarget = targetFn ? targetFn(comp) : comp
      // 类型上只允许同步返回 Element/Window：过去签名写了 Promise 却从不 await，
      // 落到 addEventListener 上是 TypeError。这里给出可读报错而不是静默崩。
      if (eventTarget != null && typeof (eventTarget as any).then === 'function') {
        showTagError(comp.constructor.name, `@event('${name}') 的 targetFn 必须同步返回 Element/Window，不支持 Promise`)
        continue
      }
      let cbk = fieldGet(comp, fnName) as Function
      let handler = cbk && needBind(cbk) ? bindOnce(cbk, comp) : cbk
      registerEvent(comp, name, handler, eventTarget)
      s.docoEventMap.set(key, handler)
    }
  }
}

/**
 * 寄存条目的微任务兜底：
 * 插入与本轮 flush 都在同一同步任务里，节点此刻应已入文档；
 * 若仍未入文档（节点被外部持有、稍后才 append），退回逐元素监听。
 */
function scheduleDeferredBind(comp: CompElem<any>) {
  const s = getState(comp)
  if (s.deferredBindScheduled) return
  s.deferredBindScheduled = true
  Promise.resolve().then(() => {
    s.deferredBindScheduled = false
    if (comp.isDestroyed) {
      s.deferredBindings = []
      return
    }
    bindEvents(comp, true)
  })
}

/**
 * 匹配组件声明的 emit 事件（精确名或 'update:*' 通配符），沿继承链向上查找
 */
const EmitMatchCache = new WeakMap<Function, { exact: Set<string>; prefixes: string[] }>()
function emitIndexOf(ctor: Function): { exact: Set<string>; prefixes: string[] } | undefined {
  let cached = EmitMatchCache.get(ctor)
  if (cached !== undefined) return cached
  const exact = new Set<string>()
  const prefixes: string[] = []
  let c: Function | undefined = ctor
  let found = false
  while (c && c !== CompElem) {
    const set = DefinitionCompEmitMap.get(c)
    if (set) {
      found = true
      for (const n of set) {
        if (n.endsWith(':*')) prefixes.push(n.slice(0, -1))
        else exact.add(n)
      }
    }
    c = _getSuper(c as any)
  }
  cached = { exact, prefixes }
  if (found || ctor !== CompElem) EmitMatchCache.set(ctor, cached)
  return cached
}

export function matchEmit(ctor: Function, evName: string): boolean {
  const idx = emitIndexOf(ctor)
  if (idx === undefined) return false
  if (idx.exact.has(evName)) return true
  for (let i = 0; i < idx.prefixes.length; i++) {
    if (evName.startsWith(idx.prefixes[i])) return true
  }
  return false
}

export function emitEvent(comp: CompElem, node: Element, evName: string, arg: Record<string, any>) {
  let evFn = get(comp._subComponentEventMap.get(node), evName)
  // 同一次 emit 的多个监听共用一个 batch（监听里连写多个 state 只 flush 一轮）
  if (isFunction(evFn)) batch(() => evFn.call(comp, arg))
}

/**
 * 父端是否给本节点注册过 `evName` 组件事件监听
 *
 * @param comp 父组件（事件的接收方）；无父组件时传 undefined
 * @param node 子节点（注册监听时作为登记表的 key）
 * @param evName 事件全名，如 `update:value`
 */
export function hasEmitListener(comp: CompElem | undefined, node: Element, evName: string): boolean {
  if (!comp) return false
  return isFunction(get(comp._subComponentEventMap.get(node), evName))
}

/**
 * 宿主是否接了本 model prop 的变更通知（父端注册过 `update:<key>` 组件事件监听）。
 *
 * @param propertyKey model prop 名，如 `value`
 * @param context 子组件实例（自身既是事件源节点、也持有 wrapperComponent 引用）
 */
export function hasModelListener(propertyKey: string, context: CompElem): boolean {
  return hasEmitListener(context.wrapperComponent, context, 'update:' + propertyKey)
}

/**
 * 是否走原生 CustomEvent 通道
 *
 */
function hasEmitNative(context: CompElem): boolean {
  return context.hasAttribute('emit-native')
}

/**
 * 对 `model: true` 的 prop 赋值处理
 * 没有父组件监听时，值落在本地；有父组件监听时，触发 `update:<key>` 事件
 *
 * 值未变化时直接跳过。
 *
 * @param propertyKey model prop 名，如 `value`
 * @param v 待写入的值
 * @param context 子组件实例
 */
export function writeModelProp(propertyKey: string, v: any, context: CompElem): void {
  const evName = 'update:' + propertyKey
  const sig = context.__s[propertyKey]
  if (Object.is(sig.peek(), v)) return

  if (hasEmitListener(context.wrapperComponent, context, evName)) {
    context.emit(evName, { value: v })
    return
  }
  sig.value = v
  if (hasEmitNative(context)) context.emit(evName, { value: v })
}

/**
 * 统一注册入口（组件事件不代理 / 扩展事件全局 / 委托或独立监听）
 * @param fullName 事件全名，含修饰符，如 "click.stop.prevent"
 * @param cbk 回调（已绑定 this）
 * @param node 目标节点（Element | Window | Document）
 */
export function registerEvent(comp: CompElem<any>, fullName: string, cbk: EvHadler, node: Element | Window | Document) {
  // 事件名与修饰符解析结果一并取自缓存（同 fullName 只解析一次）
  let { evName, parts, flags: f } = parseEventName(fullName)

  //1. 组件事件（不代理）
  if (node instanceof Element) {
    let ctor = DefinitionComponentMap[tagNameLower(node.tagName) as string]
    if (ctor) {
      let declared = matchEmit(ctor, evName)
      if (declared) {
        if (process.env.DEV && (f.prevent || f.stop || f.self)) {
          showWarn(`component event "${evName}": prevent/stop/self have no effect on component events (no DOM event is dispatched)`)
        }
        addEmitEvent(node, comp, evName, wrapControlFn(cbk, f, true))
        return
      }
    }
  }

  //2. 扩展事件（全局注册，unbinder 进释放列表）
  if (isExtEvent(evName)) {
    // resize 的 once 由 addResize 自身实现（同时负责摘除回调/取消观测），其余扩展事件在此实现
    let unbinder = addExtEvent(evName, node as Element, wrapControlFn(cbk, f, evName !== 'resize'), parts, comp, f.once)
    if (unbinder) getState(comp).releaseList.push(unbinder)
    return
  }

  //3. 委托判定：renderRoot 存在 + 节点在渲染树内 + 事件可委托
  let delegate = isInRenderTree(comp, node)
    && !ELEMENT_EVENTS.has(evName)
    && !NO_DELEGATE_EVENTS.has(evName)

  if (delegate) {
    //显式 .capture 修饰符优先于分类默认
    let capture = f.capture || CAPTURE_EVENTS.has(evName)
    registerDelegation(comp, evName, cbk, f, node as Element, capture)
  } else {
    registerElementEvent(comp, evName, cbk, f, node)
  }
}

/**
 * 节点是否属于本组件的视图树。
 *
 * 以 `eventRoot`（shadowRoot）判包含关系：多根模板、首屏 `forEach` 首批、插槽内容
 * 都覆盖在内。用 `renderRoot` 会漏掉「第一个顶层元素」之外的全部节点。
 */
function isInRenderTree(comp: CompElem<any>, node: Element | Window | Document): boolean {
  if (!(node instanceof Element)) return false
  const root = comp.eventRoot
  if (!root) return false
  return node === (root as unknown as Element) || root.contains(node)
}

/**
 * 委托条目分桶键后缀：同一元素上 `@click` 与 `@click.capture` 混写时，
 * 必须按相位分别派发 —— 单键（仅事件名）会让捕获趟与冒泡趟各跑一次全部条目。
 */
const DELEG_BUCKET_CAPTURE = '::c'
const DELEG_BUCKET_BUBBLE = '::b'

function registerDelegation(comp: CompElem<any>, evName: string, cbk: EvHadler, f: ModiFlags, node: Element, capture: boolean) {
  if (!ensureDelegationListener(comp, evName, capture)) {
    //防御性回退
    registerElementEvent(comp, evName, cbk, f, node)
    return
  }
  // 带键鼠过滤的 once 由最内层 once() 收尾（见 hasInputFilter），派发层拿不到
  // 「是否真的触发」的信号：这里在用户回调最内层打标，派发后据此摘表。
  let fired: { v: boolean } | undefined
  let raw: EvHadler = cbk
  if (f.once && hasInputFilter(f)) {
    fired = { v: false }
    raw = (e: Event) => {
      fired!.v = true
      cbk(e)
    }
  }
  let { handler } = applyEventModifiers(raw, f, true)
  let s = getState(comp)
  let map = s.handlerMap.get(node)
  if (!map) {
    map = new Map()
    s.handlerMap.set(node, map)
  }
  const bucket = evName + (capture ? DELEG_BUCKET_CAPTURE : DELEG_BUCKET_BUBBLE)
  let entries = map.get(bucket)
  if (!entries) {
    entries = []
    map.set(bucket, entries)
  }
  entries.push({ handler, flags: f, fired })
}

/**
 * 懒挂载委托监听：首次注册某事件类型时在 `eventRoot`（shadowRoot）上挂一条。
 *
 * 锚在 shadowRoot 而不是首个顶层元素：多根模板、首屏 `forEach` 首批、插槽内容全部
 * 走同一条委托，不逐个元素挂监听。
 * @returns 挂载成功
 */
function ensureDelegationListener(comp: CompElem<any>, evName: string, capture: boolean): boolean {
  const root = comp.eventRoot as EventTarget | undefined
  if (!root) return false
  initEventHandlers(comp)
  let s = getState(comp)
  let key = (capture ? 'c:' : 'b:') + evName
  if (s.delegationKeySet.has(key)) return true
  root.addEventListener(evName, capture ? s.dispatchC : s.dispatchB, { capture, signal: s.abortController!.signal })
  s.delegationKeySet.add(key)
  return true
}

function registerElementEvent(comp: CompElem<any>, evName: string, cbk: EvHadler, f: ModiFlags, node: Element | Window | Document) {
  initEventHandlers(comp)
  let { handler, options } = applyEventModifiers(cbk, f)
    ; (node as EventTarget).addEventListener(evName, handler, {
      capture: options.capture,
      once: options.once,
      passive: options.passive,
      signal: getState(comp).abortController!.signal
    })
}

function dispatchDelegated(comp: CompElem<any>, e: Event, capturing: boolean) {
  const root = comp.eventRoot as unknown as EventTarget | undefined
  if (!root) return
  // 桶由监听器自身注册相位决定，而非 eventPhase：视图单根时 root===target，
  // capture/bubble 两个监听都在 AT_TARGET 触发，phase 区分不了自己是谁 ⇒ 每个桶会被两个监听各跑一遍（双派发）
  const bucket = e.type + (capturing ? DELEG_BUCKET_CAPTURE : DELEG_BUCKET_BUBBLE)

  const path = e.composedPath()
  let endIndex = path.indexOf(root)
  if (endIndex < 0)//异常
    return
  let s = getState(comp)
  // composedPath 恒为 target → root；捕获趟从 root 走向 target，冒泡趟反向
  const pi0 = capturing ? endIndex : 0
  const piEnd = capturing ? -1 : endIndex + 1
  const piStep = capturing ? -1 : 1
  // 整趟派发共用一个 batch：同一事件命中的多个 handler 只 flush 一轮
  batch(() => {
    outer: for (let pi = pi0; pi !== piEnd; pi += piStep) {
      const el = path[pi];
      if (!(el instanceof Element)) continue
      const map = s.handlerMap.get(el)
      if (!map) continue

      const entries = map.get(bucket)
      if (entries === undefined || entries.length === 0) continue

      for (let i = 0; i < entries.length; i++) {
        let entry = entries[i]
        if (entry.flags.self && e.target !== el) continue
        // 带键鼠过滤的 once 由 handler 自身（最内层 once）收尾：此处预摘会在
        // 第一个不匹配的事件上就把它消耗掉
        if (entry.flags.once && !hasInputFilter(entry.flags)) {
          entries.splice(i, 1)
          i--
          if (entries.length < 1) map.delete(bucket)
        }
        // 逐个隔离：一个 handler 抛错不打断整趟派发（同节点其余 handler 仍要跑，
        // 外层组件的捕获趟也不该被牵连），与信号 / 清理链的隔离口径一致
        try {
          entry.handler(e)
        } catch (err) {
          // 事件回调的异常口径：就地隔离后走 console.error（showError）；
          // effect 内的异常走 onEffectError。两者刻意分开——事件回调不在调度器里，
          // 没有可归属的 effect，统一走 effect 错误钩子会丢失真实来源。
          showError('event handler (' + e.type + ')', err)
        }
        // 带键鼠过滤的 once：用户回调真正跑过才摘表（预摘会在被过滤的事件上误消耗）
        if (entry.fired !== undefined && entry.fired.v) {
          const at = entries.indexOf(entry)
          if (at > -1) {
            entries.splice(at, 1)
            i--
            if (entries.length < 1) map.delete(bucket)
          }
        }

        if (entry.flags.stop) break outer
      }
    }
  })
}

export function releaseEventHandlers(comp: CompElem<any>) {
  let s = getState(comp)
  s.abortController?.abort()
  s.abortController = undefined
  each(s.releaseList, (fn) => {
    if (typeof fn === 'function') fn(true)
  })
  s.releaseList = []
  s.docoEventMap.clear()
  s.handlerMap = new WeakMap()
  s.delegationKeySet.clear()
  s.bindList.length = 0
}
