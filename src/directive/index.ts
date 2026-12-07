import { each, except, get, groupBy, isArray, isEmpty, keys, map, startsWith, toArray } from "myfx";
import { CompElem } from "../CompElem";
import { DirectiveScopeMap } from "../constants";
import { bindEvents } from "../events/event";
import { commitRemove } from "../render/commitRemove";
import { buildSubTemplate, getSubFx, insertSubView, registerSubViewEffects, renderTemplate, rerunSubViewEffects } from "../render/render";
import { UpdatePoint } from "../render/UpdatePoint";
import { batch, signal } from "../signal";
import { prepareEnter } from "../transition/enter";
import { captureRects, playMove } from "../transition/flip";
import type { TransitionOpts } from "../transition/opts";
import { transitionOptsOf } from "../transition/opts";
import { DirectiveExecutor, DirectiveInstance, DirectiveUpdateTag, EnterPointType } from "../types";
import { showError } from "../utils";

enum MovePositionType {
  AFTER_BEGIN = 'afterbegin'
}

type MovePosition = { refKey: string, newKey: string, refNew: boolean }
type AddPostion = { refKey: string, newKey: string, newIndex: number, fragment?: DocumentFragment }

/** 子项解析出的 tag，REFRESH 分支还要带 keys/vals */
type EachRs = [DirectiveUpdateTag, ...any[]]

function groupAddNodes(adds: Record<string, any>[]) {
  let addGroup: Record<string, any>[] = []
  let lastKey: string
  adds.forEach(add => {
    let lastAdd = addGroup[addGroup.length - 1]
    if (lastAdd) {
      if (lastKey === add.refKey) {
        if (!lastAdd.group) {
          lastAdd.group = [lastAdd.fragment]
        }
        lastAdd.group.push(add.fragment)
      } else {
        addGroup.push(add)
      }
    } else {
      addGroup.push(add)
    }

    lastKey = add.newKey
  })

  return addGroup
}

/**
 * 摘掉一个指令点当前挂着的子视图：收节点 + 收 UpdatePoint + 销毁
 *
 * `leave` 存在时延后摘除（冻结后跑离场动画），语义见 commitRemove。
 */
function detachSubView(up: UpdatePoint, component: CompElem<any>, leave?: TransitionOpts['leave']) {
  const roots = up.subViewRootNodes
  const nodes: Node[] = []
  if (roots) {
    each(roots, (nodeAry: any) => {
      if (isArray(nodeAry)) {
        each(nodeAry, (n: any) => nodes.push(n))
      } else {
        nodes.push(nodeAry)
      }
    })
  }
  const oldUps: UpdatePoint[] = up.children ? toArray(up.children) : []
  up.subViewRootNodes = isArray(roots) ? [] : {}
  up.subCells = undefined
  up.children = []
  commitRemove(nodes, oldUps, component, leave)
}

/**
 * 结构指令末尾实参里的过渡声明：`{ enter, leave }`
 *
 * 位置随指令而异（`ifTrue(cond, tpl, opts)` 在 2、`ifElse(cond, a, b, opts)` 在 3、
 * `forEach(v, key, tpl, opts)` 在 3），解析逻辑收在 `transitionOptsOf`。
 */
function optsOf(inst?: DirectiveInstance): TransitionOpts {
  return transitionOptsOf(inst?.[1])
}

/** 拆掉旧子视图，换成回调 `tmplFn` 的新子视图（可同时带离场与入场） */
function replaceSubView(pointNode: Node, up: UpdatePoint, tmplFn: any, tmplM: any, component: CompElem<any>, opts?: TransitionOpts) {
  detachSubView(up, component, opts?.leave)
  insertSubView(pointNode, up, tmplFn, tmplM, component, undefined, undefined, opts?.enter)
}

/** REFRESH：keys 未变时的快路径，只把新值回写进已有 cell，由 cell 的 effect 各自更新 DOM */
function writeCells(up: UpdatePoint, keys: string[], values: any[]) {
  const cells = up.subCells
  if (cells === undefined) return
  // 一次 flush 落盘全部 cell，而不是 N 次（逐项写会在 flush 外部时变成 N 轮同步 flush）
  batch(() => {
    for (let ci = 0; ci < keys.length; ci++) {
      const c = cells[keys[ci]]
      if (c !== undefined && ci < values.length) c.value = values[ci]
    }
  })
}

/** 把 executor 解出的「当前渲染的是哪个回调」记回 UpdatePoint，供子 effect 重跑时取用 */
function applyRefresh(up: UpdatePoint, tmplFn: any) {
  if (!tmplFn) return
    ; (up as any).__renderedTmpl = tmplFn
  // 只有内联子模板（__fx，靠 tmplGetter 取当轮闭包）需要换代重跑；
  // 类级常量子模板的 effect 只依赖 cell.value 与内部响应式读取，等值重跑纯浪费
  if (tmplFn?.__fx) rerunSubViewEffects(up)
}

/* ═══════════════════════ 指令点定位 ═══════════════════════ */

/**
 * 由锚点 DOM 找到它的 UpdatePoint。
 *
 * TAG 位指令（show/classes/styles/bind/model）可能与结构指令叠在同一元素上，
 * `__dirNodeMap` 的值因此是数组 —— 按 DirectiveInstance 里的 diFn 反查回自己那条。
 */
function resolveUp(comp: CompElem<any>, node: Node, inst: DirectiveInstance): UpdatePoint | undefined {
  const entry = (comp as any).__dirNodeMap?.get(node)
  if (!entry) return undefined
  if (!Array.isArray(entry)) return entry
  const di = inst[2]
  if (di === undefined) return entry[entry.length - 1]
  return entry.find((u: any) => u.value?.[2] === di) ?? entry[entry.length - 1]
}

/**
 * 造 executor 的新旧实参：只有第 0 位（条件 / 集合 / 匹配值）会变。
 *
 * 首次更新时用首屏 INIT 记录的 `__iv` 播种旧值，之后按点自存 `__ov`。
 * 否则「初值 undefined → 第一个真值」会被当成等值更新（REFRESH），
 * 条件/开关类指令的子视图永远不插进来。
 */
function buildArgs(args: any[], nv: any, ov: any, up?: UpdatePoint): [any[], any[]] {
  const newArgs = args.slice()
  newArgs[0] = nv
  const u: any = up
  let old0: any
  if (u !== undefined && u.__ovk) old0 = u.__ov
  else if (u !== undefined && u.__ivk) old0 = u.__iv
  else old0 = ov === undefined ? args[0] : ov
  if (u !== undefined) {
    u.__ov = nv
    u.__ovk = true
  }
  return [newArgs, [old0]]
}

/** 定位 + 造参 + 调 executor，返回 tag 载荷（executor 返回空则返回 null） */
function runExecutor(comp: CompElem<any>, node: Node, up: UpdatePoint, nv: any, ov: any, inst: DirectiveInstance, meta: any): any[] | null {
  const executor: DirectiveExecutor = inst[0]
  const [newArgs, oldArgs] = buildArgs(inst[1], nv, ov, up)
  const rs = executor(node, newArgs, oldArgs, { renderComponent: comp, up, ...meta }) as any[] | undefined
  if (!rs || rs.length === 0) return null
  return rs
}

/* ═══════════════════════ 三个入口 ═══════════════════════ */

/**
 * `forEach` 专用入口
 */
export function execEach(comp: CompElem<any>, node: Node, nv: any, ov: any, inst: DirectiveInstance) {
  const up = resolveUp(comp, node, inst)
  if (!up) return
  const rs = runExecutor(comp, node, up, nv, ov, inst, {}) as EachRs | null
  if (!rs) return
  // item 的 tmplGetter 读 up.value[1][2] 取当轮回调（跨层子模板 __fx 路径）；
  // 不刷新则恒取首代闭包，外层行参在 REFRESH/UPDATE 后陈旧（含新增项）
  up.value = inst
  switch (rs[0]) {
    case DirectiveUpdateTag.UPDATE:
      reconcileEach(node, up, rs, comp, optsOf(inst))
      return
    case DirectiveUpdateTag.REFRESH:
      // rs = [REFRESH, null, keys, vals]
      writeCells(up, rs[2], rs[3])
      // 等值 cell 被信号去重、不触发 effect，但跨层回调已换代：
      // 重跑让 tmplGetter 取新闭包。仅内联子模板（__fx）需要——类级常量子模板
      // 的 effect 只依赖 cell.value，值变走信号、值不变重跑无意义（O(changed) 而非 O(N)）
      if ((inst[1][2] as any)?.__fx) rerunSubViewEffects(up)
      return
    case DirectiveUpdateTag.REMOVE:
      detachSubView(up, comp, optsOf(inst).leave)
      return
    default:
      // INIT / NONE：更新期不该出现（effect 只在值变化时进来），忽略
      return
  }
}

/**
 * 条件类指令专用入口：ifTrue / ifElse / when
 */
export function execCond(comp: CompElem<any>, node: Node, nv: any, ov: any, inst: DirectiveInstance) {
  const up = resolveUp(comp, node, inst)
  if (!up) return
  const rs = runExecutor(comp, node, up, nv, ov, inst, {}) as EachRs | null
  if (!rs) return
  switch (rs[0]) {
    case DirectiveUpdateTag.REFRESH:
      // rs = [REFRESH, tmplFn]
      applyRefresh(up, rs[1])
      return
    case DirectiveUpdateTag.REMOVE:
      detachSubView(up, comp, optsOf(inst).leave)
      return
    case DirectiveUpdateTag.REPLACE: {
      // rs = [REPLACE, tmplFn, tmplM]
      const [, tmplFn, tmplM] = rs
      replaceSubView(node, up, tmplFn, tmplM, comp, optsOf(inst))
      return
    }
    default:
      return
  }
}

/**
 * 通用入口：TAG 位指令（show/classes/styles/bind/model）、`slot()`、
 * 以及第三方自定义指令
 */
export function execDir(comp: CompElem<any>, node: Node, nv: any, ov: any, inst: DirectiveInstance) {
  const up = resolveUp(comp, node, inst)
  if (!up) return

  const [executor, args, diFn] = inst
  const [newArgs, oldArgs] = buildArgs(args, nv, ov, up)
  const scopes = DirectiveScopeMap.get(diFn)
  const slotComponent = up.getSlotComponent(comp)
  const rs = executor(node, newArgs, oldArgs, {
    renderComponent: comp,
    slotComponent,
    varChain: up.metaInfo?.directiveVarChain,
    up,
    pointType: scopes ? scopes[0] : '',
  }) as any[] | undefined

  if (!rs || rs.length === 0) return
  switch (rs[0]) {
    case DirectiveUpdateTag.REFRESH:
      applyRefresh(up, rs[1])
      return
    case DirectiveUpdateTag.REMOVE:
      detachSubView(up, comp, optsOf(inst).leave)
      return
    case DirectiveUpdateTag.REPLACE: {
      const [, tmplFn, tmplM] = rs
      replaceSubView(node, up, tmplFn, tmplM, comp, optsOf(inst))
      return
    }
    default:
      return
  }
}

/* ═══════════════════════ forEach 的 keyed 协调器 ═══════════════════════ */

/**
 * 按组搬节点。
 *
 * `headAnchorKey` 是 `AFTER_BEGIN` 的锚点，必须指向**留在列表里的**第一项：
 * 带 `leave` 时被删节点仍在原位等动画，拿它当锚点会把存活项插到它前面，
 * 离场节点于是被一路挤到后面。
 */
function moveGroupNodes(moveGroup: MovePosition[], oldNodeKeyMap: Record<string, Node[]>, headAnchorKey: string) {
  moveGroup.forEach(({ refKey, newKey }) => {
    let moveNodes = oldNodeKeyMap[newKey]!
    if (refKey === MovePositionType.AFTER_BEGIN) {
      let nodes = oldNodeKeyMap[headAnchorKey]
      let refNode = nodes?.[0] as Element
      refNode.before(...moveNodes)
    } else if (oldNodeKeyMap[refKey]) {
      let nodes = oldNodeKeyMap[refKey]
      let refNode = nodes?.[nodes.length - 1] as Element
      refNode?.after(...moveNodes)
    }
  })
}

/**
 * forEach 的 UPDATE 分支：按 key 做增 / 删 / 移的 diff
 */
function reconcileEach(pointNode: Node, up: UpdatePoint, rs: any[], renderComponent: CompElem<any>, opts?: TransitionOpts) {
  const [, tmplM, newKeys, oldKeys, tmplFn, newAryOrObj] = rs as [
    DirectiveUpdateTag, any, string[], string[], any, any
  ]
  const newValueAry = isArray(newAryOrObj) ? newAryOrObj : map(newAryOrObj, (v: any) => v)

  let subViewRootNodes = up.subViewRootNodes

  //以下两个值在结构初始化（insertSubView标记）后保持不变，缓存到更新点避免每次扫描节点属性
  let subViewId = up.__subViewId
  if (subViewId === undefined) {
    subViewId = up.__subViewId = get(pointNode, '__anchor__')
  }
  let parentViewsIdMap = up.__parentViewsIdMap
  if (parentViewsIdMap === undefined) {
    parentViewsIdMap = up.__parentViewsIdMap = {}
    each(keys<string>(pointNode), (k: string) => {
      if (k === '__anchor__') return
      if (!startsWith(k, '__c-')) return
      parentViewsIdMap![k] = get(pointNode, [k])
    })
  }

  let updatePoints = up.children!
  if (isEmpty(subViewRootNodes)) {
    insertSubView(pointNode, up, tmplFn, tmplM, renderComponent, newAryOrObj, (_v, _k, i) => newKeys[i], opts?.enter)
    return
  }

  let keyProp = '__c-' + subViewId

  let oldNodeKeyMap: Record<string, Node[]> = {}
  let oldUpKeyMap: Record<string, UpdatePoint[]> = {}

  if (isArray(subViewRootNodes)) {
    let siblings = pointNode.parentElement!.childNodes
    for (let si = 0; si < siblings.length; si++) {
      let sib: any = siblings[si]
      let sibKey = sib[keyProp]
      if (sibKey != null) {
        let ary = oldNodeKeyMap[sibKey]
        if (!ary) {
          ary = oldNodeKeyMap[sibKey] = []
        }
        ary.push(sib)
      }
    }
  } else {
    each(subViewRootNodes as Record<string, Node[]>, (nodes: Node[], k: string) => {
      if (nodes !== undefined) oldNodeKeyMap[k] = nodes
    })
  }
  up.children?.forEach(up => {
    if (!oldUpKeyMap[up.key]) {
      oldUpKeyMap[up.key] = [up]
    } else {
      oldUpKeyMap[up.key].push(up)
    }
  })

  // FLIP 的「First」：必须在任何 DOM 变更之前把旧位置读出来。
  // 未启用 move 时零测量、零分配。
  const moveSpec = opts?.move
  const beforeRects = moveSpec ? captureRects(oldNodeKeyMap) : undefined

  let oldSeq = oldKeys as string[]
  let newSeq = newKeys as string[]
  let oldSeqMap = new Map<string, number>()
  oldSeq.forEach((v, i) => {
    oldSeqMap.set(v, i)
  })

  const oldUsed = new Uint8Array(oldSeq.length)
  const sameKeysArr: string[] = []
  for (let i = 0; i < newSeq.length; i++) {
    const idx = oldSeqMap.get(newSeq[i])
    if (idx !== undefined) {
      oldUsed[idx] = 1
      sameKeysArr.push(newSeq[i])
    }
  }
  const delKeysArr: string[] = []
  for (let i = 0; i < oldSeq.length; i++) {
    if (!oldUsed[i]) {
      delKeysArr.push(oldSeq[i])
    }
  }

  // 删除会整体前移其后各项的旧下标：不折掉这段偏移，
  // 单纯「删前 N 项」会把所有存活项误判成需要移动（存活项被挪到离场节点之前）。
  const delBefore = new Uint32Array(oldSeq.length + 1)
  for (let i = 0; i < oldSeq.length; i++) {
    delBefore[i + 1] = delBefore[i] + (oldUsed[i] ? 0 : 1)
  }

  // 列表头部的锚点取第一个**存活**旧键；全删时退回 oldSeq[0]
  let headAnchorKey = oldSeq[0]
  for (let i = 0; i < oldSeq.length; i++) {
    if (oldUsed[i]) {
      headAnchorKey = oldSeq[i]
      break
    }
  }

  //compare
  let adds: AddPostion[] = [];
  //move（声明在外层：应用点与 add 合并成同一条按新下标升序的队列，见下方 placeOps）
  let moveQueue: { moveGroup: MovePosition[], /** 组内第一项的新下标 */ moveIndex: number }[] = []
  let moved = false
  if (!isEmpty(newSeq)) {
    let lastMoveIndex = -1
    let lastNewIndex = -1
    let lastGroup: MovePosition[] = []
    let groupStart = 0
    let edgeOffset = 0
    let i = 0
    for (; i < newSeq.length; i++) {
      const newKey = newSeq[i];
      let oldI = oldSeqMap.get(newKey) ?? -1
      if (oldI < 0) {
        let prevKey = newSeq[i - 1]
        //add
        oldNodeKeyMap[newKey] = []
        adds.push({ refKey: prevKey, newKey, newIndex: i });
        edgeOffset++
        continue
      }
      // 旧序列里扣掉它前面被删除的项，才与新序列的存活位次可比
      if (oldI > -1 && oldI - delBefore[oldI] !== (i - edgeOffset)) {
        // 同组必须**旧下标相邻且新下标也相邻**：链式 `lastEl.newKey` 只有在组内
        // 项于新序列中连续时才成立。只按旧下标相邻分组会把「新旧之间隔着一个
        // 不移动项」的项链到一起（`a,b,c,d → c,b,d,a` 实测得到 `c,d,a,b`）。
        const sameGroup =
          lastGroup.length > 0 &&
          lastMoveIndex >= 0 &&
          Math.abs(lastMoveIndex - oldI) === 1 &&
          lastNewIndex === i - 1
        if (sameGroup) {
          let lastEl = lastGroup[lastGroup.length - 1]
          let refKey = lastEl.newKey
          let refNew = false
          if (isEmpty(oldNodeKeyMap[refKey])) {
            refNew = true
          }
          lastGroup.push({ newKey, refKey, refNew })
        } else {
          if (lastGroup.length > 0) {
            moveQueue.push({ moveGroup: lastGroup, moveIndex: groupStart })
          }

          let refKey = i === 0 ? MovePositionType.AFTER_BEGIN : newSeq[i - 1]
          let refNew = false
          if (i !== 0 && isEmpty(oldNodeKeyMap[refKey])) {
            refNew = true
          }
          groupStart = i
          lastGroup = []
          lastGroup.push({ newKey, refKey, refNew })
        }
        lastMoveIndex = oldI
        lastNewIndex = i
      }
    }

    if (lastGroup.length > 0) {
      moveQueue.push({ moveGroup: lastGroup, moveIndex: groupStart })
    }

    if (moveQueue.length > 0) {
      moved = true
    }//endif
  }

  //add
  let addGroup
  if (adds.length > 0) {
    adds.forEach((add, addIndex) => {
      let i = add.newIndex
      let val = newValueAry[i]
      const built = buildSubTemplate(renderComponent, tmplFn)
      const subFx = getSubFx(renderComponent, tmplFn)
      // 子模板取值一律走 fx
      const [rs, upAry] = renderTemplate(renderComponent, tmplM, built, { fx: subFx, itemArgs: [val, add.newKey, i] })

      const cell = signal(val)
        ; (up.subCells ??= {})[add.newKey] = cell
      registerSubViewEffects(renderComponent, tmplFn, cell, add.newKey, i, (built?.nodes ?? []) as Node[], upAry, () => (up.value as any)?.[1]?.[2])
      add.fragment = rs
      // 插入前挂入场类（rs 仍是游离 fragment，不会被绘制）。
      // 序号用本批第几个（不是列表位置）：否则长列表追加一项会算出几秒延迟。
      if (opts?.enter) prepareEnter(toArray(rs.childNodes), opts.enter, addIndex)
      each(upAry, (nUp: UpdatePoint) => {
        nUp.key = add.newKey
        nUp.parent = up
        up.children?.push(nUp)
      })

      let addNodes = toArray(rs.childNodes)
      //for afterAdd move
      let ary = oldNodeKeyMap[add.newKey]

      let newKeyStr = add.newKey + ''
      each(addNodes, (n: any) => {
        ary.push(n)
        n[keyProp] = newKeyStr
        each(parentViewsIdMap, (v, pid) => { n[pid] = v })
      })
    })
    addGroup = groupAddNodes(adds)
  }

  // 插入与移动按**新下标升序**统一执行：
  // 每个操作执行时，它的参照项（新下标更小的那一项）都已经在最终位置上。
  // 分两段会出两类错序：① 参照项是本轮新增项的移动，`refNode.after` 在 add 前会静默 no-op，
  // 「新项顶到最前 + 旧项后移」整组漏移；② 锚在「之后会移动的旧项」上的新增，
  // 插在旧位置不跟着走（实测 ['a','b','c'] → ['c','x','b','a','y'] 得到 ['c','y','b','a','x']）。
  const placeOps: { index: number; run: () => void }[] = []
  addGroup?.forEach((v: Record<string, any>) => {
    placeOps.push({
      index: v.newIndex,
      run: () => {
        let treeNode = v.fragment
        let nodes = oldNodeKeyMap[v.refKey ?? headAnchorKey]
        let refFirstNode = nodes?.[0] as Element
        let refLastNode = nodes?.[nodes.length - 1] as Element

        if (v.group) {
          let fragment = document.createDocumentFragment()
          fragment.append(...v.group)
          treeNode = fragment as any
        }

        if (refFirstNode === pointNode) {
          refFirstNode.before(treeNode)
        } else if (!v.refKey) {
          //无参照（首项新增）：插到列表头部，参照缺失时落到锚点前
          if (refFirstNode) refFirstNode.before(treeNode)
          else pointNode.parentNode?.insertBefore(treeNode, pointNode)
        } else if (refLastNode) {
          refLastNode.after(treeNode)
        } else {
          if (process.env.DEV) {
            showError(`forEach - reference anchor "${v.refKey}" is missing for new key "${v.newKey}"; inserted at the list anchor`)
          }
          pointNode.parentNode?.insertBefore(treeNode, pointNode)
        }
      }
    })
  })
  each(moveQueue, ({ moveGroup, moveIndex }) => {
    placeOps.push({
      index: moveIndex,
      run: () => moveGroupNodes(moveGroup, oldNodeKeyMap, headAnchorKey)
    })
  })
  placeOps.sort((a, b) => a.index - b.index).forEach((op) => op.run())
  // 新增项已按最终位置落盘：此时再 flush 事件，节点在渲染树内才能走委托
  // （插入前 flush 会退化成逐元素监听，keyed 删除后监听随 AbortSignal 滞留到组件销毁）
  if (adds.length > 0) bindEvents(renderComponent)

  //del
  const delCells = up.subCells
  if (delCells !== undefined) {
    for (let di = 0; di < delKeysArr.length; di++) delete delCells[delKeysArr[di]]
  }
  delKeysArr.forEach((k, delIndex) => {
    commitRemove(oldNodeKeyMap[k] || [], oldUpKeyMap[k] || [], renderComponent, opts?.leave, delIndex)
  })

  //移动顺序
  if (moved || delKeysArr.length > 0 || addGroup) {
    const upGroup = groupBy<UpdatePoint>(updatePoints, (up: UpdatePoint) => up.key)
    let movedUpAry: UpdatePoint[] = []
    let i = 0
    newSeq.forEach((nk: string) => {
      upGroup[nk] && upGroup[nk].forEach((up: UpdatePoint) => {
        up.varIndex = i++
        movedUpAry.push(up)
      })
    })

    if (movedUpAry.length !== updatePoints.length) {
      const redundant = except<UpdatePoint>(updatePoints, movedUpAry)
      // 已冻结的更新点归属一次**延后**的 commitRemove（离场动画中），
      // 这里不能立刻 destroy —— 否则 DOM 会在动画第一帧被摘掉
      redundant.forEach(up => { if (!up.__frozen) up.destroy(renderComponent) })
    }
    up.children = movedUpAry
  }
  //更新rootNodes
  if (moved || delKeysArr.length > 0 || addGroup) {
    let rootNodes: Record<string, any> = {}
    each(newValueAry, (_val: any, i: number) => {
      let newK = newKeys[i]
      let nodes = oldNodeKeyMap[newK]
      rootNodes![newK] = nodes
    })
    up.subViewRootNodes = rootNodes
  }

  writeCells(up, newKeys, newValueAry)
  // 存活项等值 cell 不去重触发 effect，跨层捕获靠重跑换代（同 REFRESH 分支，仅 __fx）；
  // 此时 children 已收敛为存活+新增，离场项不在其中，不会写离场 DOM
  if ((tmplFn as any)?.__fx) rerunSubViewEffects(up)

  // FLIP 的「Last / Invert / Play」放在最后：cell 回写会改文本、可能改变布局，
  // 必须等这一轮全部落盘后再测量，否则位移量算错。
  if (beforeRects && moveSpec) playMove(beforeRects, oldNodeKeyMap, newKeys, moveSpec)
}

/**
 * 返回指令调用函数
 * @param di
 * @returns
 */
export function directive<T extends Array<any>>(
  fn: (...args: T) => DirectiveExecutor,
  scopes: EnterPointType[]
): (...args: T) => DirectiveInstance {

  DirectiveScopeMap.set(fn, scopes)
  return (...args: T) => {
    let executor = fn(...args)
    return [executor as any, args, fn]
  };
}

