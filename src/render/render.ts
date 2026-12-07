import {
  each,
  get,
  isEmpty,
  isString,
  noop
} from "myfx";
import { CompElem } from "../CompElem";
import { ComponentUninitializedWrapperComponentMap, CssTemplateCacheMap, NO_CHILD_EFFECT } from "../constants";
import { bindEvents, getEventBindList } from "../events/event";
import { effect, signal, SignalNode } from "../signal";
import type { EnterSpec } from "../transition/enter";
import { prepareEnter } from "../transition/enter";
import { transitionOptsOf } from "../transition/opts";
import { DirectiveInstance, KeyFn, TplFn } from "../types";
import { addUninitializedSubComponentProp, isCompElemNode, showTagError } from "../utils";
import { CssTemplate } from "./CssTemplate";
import { slotOriginOf } from "./slot-provenance";
import { Template } from "./Template";
import { TemplateMeta } from "./TemplateMeta";
import { UpdatePoint } from "./UpdatePoint";
import { resolveVarChain, UpdatePointMeta } from "./UpdatePointMeta";

export const ATTR_PREFIX_EVENT = "@";
export const ATTR_PREFIX_PROP = ".";
export const ATTR_PREFIX_BOOLEAN = "?";
export const ATTR_REF = "ref";

const TMPL_META_CACHE: WeakMap<Function, TemplateMeta> = new WeakMap()

let SubViewSn = 0
/**
 * 提供渲染函数相关操作
 * @author holyhigh2
 */

//快照收集 fragment 中的元素与文本节点
function collectNodes(root: Node, out: Node[]) {
  let children = root.childNodes
  for (let i = 0, l = children.length; i < l; i++) {
    let n = children[i]
    let t = n.nodeType
    if (t === Node.ELEMENT_NODE) {
      out.push(n)
      collectNodes(n, out)
    } else if (t === Node.TEXT_NODE) {
      out.push(n)
    }
  }
}

// 按编译期发射的 childNodes 下标链从 fragment 根取节点
function resolvePath(root: Node, path: readonly number[]): Node {
  let n: any = root
  for (let i = 0; i < path.length; i++) n = n.childNodes[path[i]]
  return n as Node
}


export function renderTemplate(component: CompElem<any>, tmplM: TemplateMeta, built?: {
  fragment: DocumentFragment
  emptyEvents?: Record<number, string[]>
  nodes?: Node[]
}, opts?: { fx?: any[]; itemArgs?: any[] }): [DocumentFragment, UpdatePoint[]] {
  const { fragment: tmplFragment, emptyEvents: cachedEe, upmMap } = tmplM

  let rs: DocumentFragment
  let nodes: Node[]
  if (built) {
    rs = built.fragment
    nodes = built.nodes ?? []
    if (!built.nodes) collectNodes(rs, nodes)
  } else {
    rs = tmplFragment.cloneNode(true) as DocumentFragment
    nodes = []
    collectNodes(rs, nodes)
  }
  const emptyEvents = built?.emptyEvents ?? cachedEe
  let upAry: UpdatePoint[] = []

  const fx = opts?.fx
  const itemArgs = opts?.itemArgs
  const callFx = (f: any) =>
    itemArgs
      ? f(component, nodes, undefined, undefined, ...itemArgs)
      : f.length <= 1
        ? f(component)
        : f(component, nodes)

  let currentNode: any;
  let textDirectives: any[] = []
  let direcitves: any[] = []
  let evList: Array<[string, Function, Node, Function?]> = getEventBindList(component)
  let nodeSn = -1
  // 更新点序号
  const updateSns = tmplM.updateSns
  const updateSnsLen = updateSns ? updateSns.length : nodes.length
  for (let ni = 0; ni < updateSnsLen; ni++) {
    if (updateSns) {
      nodeSn = updateSns[ni]
      currentNode = nodes[nodeSn]
    } else {
      currentNode = nodes[ni]
      nodeSn++
    }
    let emptyEvs = emptyEvents[nodeSn]
    if (emptyEvs) {
      emptyEvs.forEach(evName => {
        evList.push([evName, noop, currentNode])
      })
    }
    let props: Record<string, any> | undefined;
    const upms = upmMap[nodeSn]
    if (upms) {
      const upmsLen = upms.length
      for (let ui = 0; ui < upmsLen; ui++) {
        const upm = upms[ui]
        const f = fx![(upm as any).ux]
        let val: any
        if (upm.isDirective || upm.isEvent || upm.isRef || upm.isRefAttr) {
          val = typeof f === 'function' ? callFx(f) : undefined
        } else if (isPropPoint(upm)) {
          val = typeof f === 'function' ? callFx(f) : undefined
        } else {
          val = undefined
        }

        let newUp = UpdatePoint.createFrom(upm)
        newUp.node = currentNode
        newUp.value = val
        if (currentNode instanceof CompElem) ((currentNode as CompElem)._hostUps ??= []).push(newUp)

        if (upm.isProp || upm.isPropPerfix) {
          (props ?? (props = {}))[upm.attrName] = val;
        } else if (upm.isRef) {
          val.__setRef(new WeakRef(currentNode))
        } else if (upm.isEvent) {
          evList.push([upm.attrName, val!, currentNode])
        } else if (upm.isToggleProp) {
          newUp.value = !!val;
        } else if (upm.isRefAttr) {
          currentNode.setAttribute(upm.attrName, val)
        } else if (upm.isText) {
          if (upm.isDirective) {
            let attrName = upm.attrName
            let slotComponent = upm.slotNodeSn > -1 ? nodes[upm.slotNodeSn] as CompElem<HTMLElement> : undefined
            let [executor, args] = val as DirectiveInstance
            const varChain = resolveVarChain(upm)
            const textDirMap = (component as any).__dirNodeMap
            if (textDirMap !== undefined) textDirMap.set(currentNode, newUp)
            // 首屏 INIT 用过的值 = 第一个更新周期的「旧值」：初值恰为 undefined 时
            // 没有它就无法区分「首次更新」与「上一轮就是 undefined」
            seedOldArg(newUp, args)
            textDirectives.push([currentNode, attrName, slotComponent, executor, args, varChain, newUp])
          }
        } else if (upm.isDirective) {
          let slotComponent = upm.slotNodeSn > -1 ? nodes[upm.slotNodeSn] as CompElem<HTMLElement> : undefined
          let [executor, args] = val as DirectiveInstance
          let attrName = upm.attrName
          const varChain = resolveVarChain(upm)
          const dirMap = (component as any).__dirNodeMap
          if (dirMap !== undefined) {
            const prev = dirMap.get(currentNode)
            if (prev === undefined) dirMap.set(currentNode, newUp)
            else if (Array.isArray(prev)) prev.push(newUp)
            else dirMap.set(currentNode, [prev, newUp])
          }
          seedOldArg(newUp, args)
          direcitves.push([currentNode, attrName, slotComponent, executor, args, varChain, upm.directiveType, newUp])
        }
        upAry.push(newUp)
      }
    }
    if (currentNode instanceof HTMLSlotElement) {
      component._bindSlot(currentNode, currentNode.name || 'default', props!)
    } else if (currentNode instanceof HTMLElement) {
      if (isCompElemNode(currentNode)) {
        ComponentUninitializedWrapperComponentMap.set(currentNode, component)
        if (props) addUninitializedSubComponentProp(component, currentNode, props)
      }
    }
  }

  textDirectives.forEach(([currentNode, attrName, slotComponent, executor, args, varChain, newUp]) => {
    currentNode['__anchor__'] = SubViewSn++
    let tmpl = executor(currentNode, args, undefined, { renderComponent: component, slotComponent, varChain, attrName, pointType: newUp.directiveType })
    if (tmpl && tmpl.length > 1 && tmpl[1] && tmpl[2]) {
      let [, tmplFn, tmplM, newAry, keyFn] = tmpl
      insertSubView(currentNode, newUp, tmplFn, tmplM, component, newAry, keyFn, transitionOptsOf(args).enter)
    }
  })
  direcitves.forEach(([currentNode, attrName, slotComponent, executor, args, varChain, pointType]) => {
    executor(currentNode, args, undefined, { renderComponent: component, slotComponent, varChain, attrName, pointType })
  })
  return [rs, upAry]
}

type BuiltTemplate = {
  fragment: DocumentFragment
  ups?: any[]
  emptyEvents?: Record<number, string[]>
  nodes?: Node[]
  updateSns?: number[]
  updatePaths?: number[][]
}

function cloneBuiltTemplate(tmplM: TemplateMeta): BuiltTemplate {
  const fragment = tmplM.fragment.cloneNode(true) as DocumentFragment
  // 稀疏列表
  const updateSns = tmplM.updateSns
  const updatePaths = tmplM.updatePaths
  const nodes: Node[] = []
  if (updateSns && updatePaths) {
    for (let i = 0; i < updateSns.length; i++) nodes[updateSns[i]] = resolvePath(fragment, updatePaths[i])
  } else {
    collectNodes(fragment, nodes)
  }
  return { fragment, nodes }
}

const isPropPoint = (upm: any): boolean => !!(upm.isProp || upm.isPropPerfix)

/**
 * 记录首屏 INIT 用过的指令实参第 0 位，作为第一个更新周期的「旧值」。
 *
 * 编译器产物的 `let ov` 无初始值，首次更新拿到 `undefined`；
 * 不播种会让「初值 undefined → 第一个真值」被判成等值（REFRESH），子视图永远插不进来。
 */
export function seedOldArg(up: any, args: any[] | undefined) {
  if (up === undefined || args === undefined) return
  up.__iv = args[0]
  up.__ivk = true
}

/**
 * 主模板 pointEffects → 工厂数组，按 `__ce_static__` **类级缓存**
 */
const PE_FACTORIES_CACHE = new WeakMap<object, any[]>()
function resolvePointFactories(ceStatic: any): any[] {
  let f = PE_FACTORIES_CACHE.get(ceStatic)
  if (f === undefined) {
    const fxArr = ceStatic.fx as any[] | undefined
    // 显式标成 any[]：`f` 的类型是 `any[] | undefined`，直接 set / return 会被判错。
    const built: any[] = (ceStatic.pointEffects ?? []).map((x: any) =>
      typeof x === 'number' ? fxArr![x] : x,
    )
    PE_FACTORIES_CACHE.set(ceStatic, built)
    f = built
  }
  return f
}

export function buildStaticView(component: CompElem<any>): DocumentFragment {
  const ceStatic = (component.constructor as any).__ce_static__
  let tmplM = TMPL_META_CACHE.get(component.constructor)
  let out: BuiltTemplate
  if (tmplM) {
    out = cloneBuiltTemplate(tmplM)
  } else {
    const fresh = ceStatic.buildTemplate.call(component)
    out = fresh
    tmplM = convertTemplateMeta(fresh)
    tmplM.fragment = fresh.fragment.cloneNode(true) as DocumentFragment
    TMPL_META_CACHE.set(component.constructor, tmplM)
  }
  const nodes = out.nodes || []
  const fx = ceStatic.fx as any[] | undefined
    ; (component as any).__dirNodeMap = new Map<Node, UpdatePoint>()
  let rendered: [DocumentFragment, UpdatePoint[]]
    // 首屏建树期间关闭入场：升级型组件（先入文档、后 define）在插入时 isConnected 已是 true，
    // 只能靠这个标记区分「首屏」与「后续更新」
    ; (component as any).__firstBuild = true
  try {
    rendered = renderTemplate(component, tmplM, out, {
      fx,
    })
  } finally {
    ; (component as any).__firstBuild = false
  }
  const [rs, upAry] = rendered
  component.__updateTree = upAry
  const factories = resolvePointFactories(ceStatic)
  // 每个点的取值表达式都内联在 fx 工厂里，工厂不需要额外的取值解析实参。
  for (const factory of factories) {
    const effectFn = factory(component, nodes)
    component._regViewEffect(effect(effectFn, NO_CHILD_EFFECT))
  }
  return rs
}

/**
 * 子模板 TemplateMeta 缓存：`__ce_static__` → subId → meta。
 */
const SUB_TMPL_CACHE: WeakMap<object, Map<number, TemplateMeta>> = new WeakMap()

/**
 * 解析回调的 `subId`：优先 provenance（slot 钩子，由 `slot()` 指令登记），
 * 否则读回调实例上的内联 `__subId`（同一模板内的字面量回调 —— 结构指令的模板实参）。
 */
function subIdOf(tmplFn: Function | undefined): number | undefined {
  const origin = slotOriginOf(tmplFn)
  if (origin && typeof origin.subId === 'number') return origin.subId
  const inline = (tmplFn as any)?.__subId
  return typeof inline === 'number' ? inline : undefined
}

/**
 * 获取渲染元数据快捷方式
 */
function ceStaticFor(component: CompElem<any>): any {
  return (component.constructor as any).__ce_static__
}

/**
 * 按回调的 `subId` 查 `__ce_static__.subViews` 取子模板结构元数据
 *
 * @param component **回调所属组件**（subViews 挂在其 constructor 上）——
 *                  用 `resolveSubTemplateOwner(fn)` 解析，不要用插槽所在组件。
 */
export function resolveSubTemplateMeta(component: CompElem<any>, tmplFn: Function): TemplateMeta | undefined {
  const subId = subIdOf(tmplFn)
  if (typeof subId === 'number') {
    const cs = ceStaticFor(component)
    const sub = cs?.subViews?.[subId]
    if (sub?.buildTemplate) {
      let map = SUB_TMPL_CACHE.get(cs)
      if (!map) {
        map = new Map()
        SUB_TMPL_CACHE.set(cs, map)
      }
      let tmplM = map.get(subId)
      if (!tmplM) {
        tmplM = convertTemplateMeta(sub.buildTemplate.call(component))
        map.set(subId, tmplM)
      }
      return tmplM
    }
  }
  if (process.env.DEV) {
    showTagError(component.tagName, `Structural sub-template is not compiled — ${typeof subId === 'number' ? `__ce_static__.subViews[${subId}].buildTemplate missing` : 'subId missing (@compelem/compiler required)'}`)
  }
  return undefined
}

/**
 * 按子模板回调取本副本的产物
 */
export function buildSubTemplate(component: CompElem<any>, tmplFn: Function | undefined): BuiltTemplate | undefined {
  if (!tmplFn) return undefined
  const subId = subIdOf(tmplFn)
  if (typeof subId !== 'number') return undefined
  const cs = ceStaticFor(component)
  if (!cs?.subViews?.[subId]?.buildTemplate) return undefined
  const tmplM = resolveSubTemplateMeta(component, tmplFn)
  return tmplM ? cloneBuiltTemplate(tmplM) : undefined
}

/**
 * 子模板产物条目：优先回调的 provenance / 实例上的 `__fx`（跨层内联），否则 `subs[subId]`。
 * 内联条目字段为 `pe`/`fx`，`subViews` 条目为 `pointEffects`/`fx`
 */
function resolveSubEntry(component: CompElem<any>, tmplFn: Function | undefined): any {
  const local = slotOriginOf(tmplFn)?.fx ?? (tmplFn as any)?.__fx
  if (local) return local
  const subId = subIdOf(tmplFn)
  if (typeof subId !== 'number') return undefined
  return ceStaticFor(component)?.subViews?.[subId]
}

/**
 * 子模板的 per-point effect 工厂数组
 */
export function getSubPointEffects(component: CompElem<any>, tmplFn: Function | undefined): ((rc: any, nodes: Node[], get: (vi: number) => any, dep: { value: any }) => () => void)[] | undefined {
  const entry = resolveSubEntry(component, tmplFn)
  return entry ? entry.pe ?? entry.pointEffects : undefined
}

/** 子模板内联 fx：优先回调的 provenance / 实例上的 `__fx.fx`（跨层内联），否则 `subs[subId].fx`。 */
export function getSubFx(component: CompElem<any>, tmplFn: Function | undefined): any[] | undefined {
  const entry = resolveSubEntry(component, tmplFn)
  return entry ? entry.fx : undefined
}

/**
 * 重跑指令点下所有子项的合并 effect（分支 REFRESH 的驱动入口）。
 */
export function rerunSubViewEffects(up: UpdatePoint): void {
  const kids = up.children
  if (!kids) return
  for (let i = 0; i < kids.length; i++) {
    const p = kids[i]
    if (!p || p.__destroyed) continue
    const se = p.subEffects
    if (se) {
      for (let j = 0; j < se.length; j++) se[j].run()
    }
  }
}

/**
 * 将编译数据 convert 成 TemplateMeta，供运行时渲染使用
 *
 * @param out 编译产物（buildTemplate 的一次调用结果）
 * @returns
 */
export function convertTemplateMeta(out: {
  fragment: DocumentFragment
  ups: any[]
  emptyEvents?: Record<number, string[]>
  nodes?: Node[]
  updateSns?: number[]
  updatePaths?: number[][]
}): TemplateMeta {
  const upms: UpdatePointMeta[] = out.ups.map((u: any, i: number) => {
    const upm = new UpdatePointMeta(u.varIndex ?? i)
    for (const k in u) {
      if (u[k] !== undefined) (upm as any)[k] = u[k]
    }
    if (upm.ux < 0) upm.ux = i
    return upm
  })
  const upmMap: Record<number, UpdatePointMeta[]> = {}
  upms.forEach((upm) => {
    if (!upmMap[upm.nodeSn]) upmMap[upm.nodeSn] = []
    upmMap[upm.nodeSn].push(upm)
  })
  const tmplM = Object.create(TemplateMeta.prototype) as TemplateMeta
  tmplM.fragment = out.fragment
  tmplM.emptyEvents = out.emptyEvents ?? {}
  tmplM.upmMap = upmMap
  // 编译期发射的节点访问表
  tmplM.updateSns = out.updateSns
  tmplM.updatePaths = out.updatePaths
  return tmplM
}

/**
 * 把**已编译的**子模板回调渲染成节点数组（一次性静态快照）。
 *
 * @param ctx    **回调所属组件**（subViews 挂在其类上，见 slot 指令登记的 `fn.__owner`）
 * @param tmplFn 已编译的子模板回调（结构指令回调 / slot 回调本体，非其返回值）
 * @param args   透传给回调形参的实参（如插槽 props）
 */
export function buildSubTemplateView(ctx: CompElem<any>, tmplFn: TplFn, ...args: any[]): Node[] {
  const tmplM = resolveSubTemplateMeta(ctx, tmplFn)
  if (!tmplM) return []
  const built = cloneBuiltTemplate(tmplM)
  const nodes = (built.nodes ?? []) as Node[]
  const [rs, upAry] = renderTemplate(ctx, tmplM, built, {
    fx: getSubFx(ctx, tmplFn),
    itemArgs: args,
  })
  // 子模板的取值一律写在 per-point 合并工厂里（结构指令与插槽同一条路径）。
  // 工厂签名为 (rc, nodes, get, dep, ov, ...回调形参)，ov 是旧值槽 ——
  // 快照场景不存在历史值，给一次性数组即可。
  const factories = getSubPointEffects(ctx, tmplFn)
  if (factories && factories.length > 0) {
    const ov: any[] = []
      ; (factories[0] as any)(ctx, nodes, undefined, undefined, ov, ...args)()
  }
  const out: Node[] = []
  const cn = rs.childNodes
  for (let i = 0, l = cn.length; i < l; i++) out.push(cn[i])
  bindEvents(ctx)
  // 本代 UpdatePoint 树挂到首个产出节点上（内部机制，业务勿读写）：
  // #updateSlot 的常驻 effect 在 replace/dispose 时经 onCleanup 摘取回收
  if (upAry.length > 0 && out.length > 0) {
    (out[0] as any).__ceUpAry = upAry
  }
  return out
}

//  为一个已插入的子项注册 **1 个** per-point effect
export function registerSubViewEffects(
  component: CompElem<any>,
  tmplFn: Function,
  cell: SignalNode<any>,
  key: any,
  index: number,
  nodes: Node[],
  upAry: UpdatePoint[],
  tmplGetter?: () => Function | undefined,
): void {
  const factories = getSubPointEffects(component, tmplFn)
  if (!factories || factories.length === 0) return

  let e: any
  if ((tmplFn as any)?.__fx) {
    const ov: any[] = []
    e = effect(() => {
      const cur = (tmplGetter !== undefined ? tmplGetter() : undefined) ?? tmplFn
      const curPe = getSubPointEffects(component, cur)!
        ; (curPe[0] as any)(component, nodes, undefined, undefined, ov, cell.value, key, index)()
    }, NO_CHILD_EFFECT)
  } else {
    // 自洽子模板（subs[].fx，类级常量）：合并工厂在 effect 体**每轮**重新调用，
    // 把持久旧值槽 ov 与当前 cell.value/key/index 作为实参传入。
    const ov: any[] = []
    const make = factories[0] as any
    e = effect(() => {
      make(component, nodes, undefined, undefined, ov, cell.value, key, index)()
    }, NO_CHILD_EFFECT)
  }
  component._regViewEffect(e)
  const host = upAry[0]
  if (host !== undefined) (host.subEffects ??= []).push(e)
}

export function insertSubView(node: Node, point: UpdatePoint, tmplFn: TplFn, tmplM: TemplateMeta, component: CompElem<any>, valueAry?: any[], keyFn?: KeyFn, enter?: EnterSpec | null) {
  let upList: any = []
  let rootNodes = keyFn ? {} as Record<string, any> : undefined
  valueAry = valueAry ?? [0]
  //延迟初始化
  let fragment: DocumentFragment | undefined = keyFn ? document.createDocumentFragment() : undefined
  /** 非 key 路径本次调用产出的根节点（多项时累加） */
  let collectedRoots: Node[] | undefined
  let subViewId = get(node, '__anchor__')
  const keyProp = '__c-' + subViewId
  const addItem = (v: any, k: any, i: number) => {
    const built = buildSubTemplate(component, tmplFn)
    const subFx = getSubFx(component, tmplFn)
    // 子模板取值一律走 fx
    const [rs, upAry] = renderTemplate(component, tmplM, built, { fx: subFx, itemArgs: [v, k, i] })
    // 本子项的 item 值信号。key 先算一次，cell 登记与节点标记共用
    const itemKey = keyFn ? String(keyFn.call(component, v, k, i)) : String(i)
    const cell = signal(v)
      ; (point.subCells ??= {})[itemKey] = cell
    if (!keyFn) (point as any).__renderedTmpl = tmplFn
    registerSubViewEffects(
      component, tmplFn, cell, k, i, (built?.nodes ?? []) as Node[], upAry,
      keyFn ? () => (point.value as any)?.[1]?.[2] : () => (point as any).__renderedTmpl ?? tmplFn,
    )
    const rn = rs.childNodes
    const roots: Node[] = []
    for (let ri = 0, rl = rn.length; ri < rl; ri++) roots.push(rn[ri])
    // 入场类按**本批第几项**编号（同一项的多根共享该序号）：
    // 整段 fragment 一起挂类会让多根项的各根拿到不同序号、长列表一次性出现时
    // 按绝对位置算出数秒的 `calc(var(--ce-i) * 70ms)` 延迟
    prepareEnter(roots, (component as any).__firstBuild ? null : enter, i)
    if (keyFn) {
      const key = itemKey
      for (let ri = 0; ri < roots.length; ri++) {
        ; (roots[ri] as any)[keyProp] = key
      }
      rootNodes![key] = roots
      for (let ui = 0; ui < upAry.length; ui++) {
        upAry[ui].key = key
        upList.push(upAry[ui])
      }
      fragment!.append(rs)
    } else {
      // 非 key 路径也可能一次传入多项（第三方结构指令）：逐项累到 fragment，
      // 不能 `fragment = rs` 覆盖——那只会插进最后一项。
      // 根节点同样只在**本次调用内**累加：跨调用 concat 会把上一次已摘除的旧节点留在表里
      if (fragment === undefined) fragment = document.createDocumentFragment()
      fragment.append(rs)
      if (collectedRoots === undefined) collectedRoots = roots.slice()
      else for (let ri = 0; ri < roots.length; ri++) collectedRoots.push(roots[ri])
      for (let ui = 0; ui < upAry.length; ui++) {
        point.insert(upAry[ui])
      }
    }
  }
  const va: any = valueAry
  if (Array.isArray(va)) {
    for (let i = 0; i < va.length; i++) addItem(va[i], i, i)
  } else {
    each(va, (v: any, k: any, _c: any, i: number) => addItem(v, k, i))
  }

  if (rootNodes) {
    point.subViewRootNodes = rootNodes
    upList.forEach((up: UpdatePoint, i: number) => {
      up.varIndex = i
      point.insert(up)
    })
  } else if (collectedRoots !== undefined) {
    point.subViewRootNodes = collectedRoots
  }

  let len = fragment ? fragment.childNodes.length : 0
  if (len > 0) {
    node.parentNode!.insertBefore(fragment!, node);
    bindEvents(component)
  }
}

//////////////////////////////////////////////////// interfaces
/**
 * HTML模板函数，用于构建模板
 * @param strings
 * @param vars
 */
export function h(
  strings: TemplateStringsArray,
  ...vars: any
): Template {
  return new Template(
    isString(strings) ? ([strings] as any) : strings,
    vars
  );
}

/**
 * CSS模板函数，用于构建模板
 * @param strings
 * @param vars
 */
export function css(
  strings: TemplateStringsArray,
  ...vars: any
): CssTemplate {
  if (vars.length > 0) {
    return new CssTemplate(strings, vars)
  }
  if (CssTemplateCacheMap.has(strings)) {
    return CssTemplateCacheMap.get(strings)!
  }
  let tmpl = new CssTemplate(
    strings,
    vars
  );

  let strVal = strings.join('')
  if (!isEmpty(strVal))
    CssTemplateCacheMap.set(strings, tmpl)
  return tmpl
}


class RefObject<T extends Node> {
  __ref: WeakRef<T> | undefined

  get current(): T | undefined {
    return this.__ref?.deref()
  }

  __setRef(ref: WeakRef<T>) {
    this.__ref = ref
  }
}
/**
 * 使用初始值创建一个引用对象
 * @param initValue 
 * @returns 
 */
export function createRef<T extends Node>() {
  return new RefObject<T>()
}