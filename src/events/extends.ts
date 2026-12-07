import { includes, remove, size } from "myfx";
import { CompElem } from "../CompElem";
import { batch } from "../signal";
import { showError, showWarn } from "../utils";
import { EvHadler } from "./event";
/*************************************************************
 * 扩展事件
 * @author holyhigh2
 * 
 * resize
 * outside[.mousedown/mouseup/click/dblclick] 默认click
 * mutate[.attr/child/char/tree]
 * 
 *************************************************************/
const ExtEvNames = ['resize', 'outside', 'mutate']
/**
 * 扩展事件的回调不吃原生 Event：resize/outside/mutate 各自派发一个 detail 对象
 */
type ExtHandler = (detail: any) => any
///////////////////////////////////////////////// resize
const AllResizeEls = new WeakMap<Node, EvHadler[]>();
const AllOutsideDownEls: Array<[Node, ExtHandler]> = [];
const AllOutsideClickEls: Array<[Node, ExtHandler]> = [];
const AllOutsideDblClickEls: Array<[Node, ExtHandler]> = [];
const ResizeTargetInitSet = new WeakSet()
//兼容 SSR/测试环境
/**
 * 惰性创建 `ResizeObserver`（首个 `@resize` 登记时才建）
 */
let resizeObserver: ResizeObserver | undefined
function getResizeObserver(): ResizeObserver {
  if (resizeObserver) return resizeObserver
  const observer: ResizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const contentBoxSize = Array.isArray(entry.contentBoxSize)
        ? entry.contentBoxSize[0]
        : entry.contentBoxSize;
      const borderBoxSize = Array.isArray(entry.borderBoxSize)
        ? entry.borderBoxSize[0]
        : entry.borderBoxSize;

      if (!ResizeTargetInitSet.has(entry.target)) {
        ResizeTargetInitSet.add(entry.target)
        continue
      }
      let cbks = AllResizeEls.get(entry.target)
      if (!cbks) continue
      // 节点已离开文档却没走 destroy（被框架外代码摘掉）：登记表会钉住节点与回调闭包，
      // 且回调还会继续触发。ResizeObserver 强持有 target，必须主动 unobserve。
      if (!entry.target.isConnected) {
        observer.unobserve(entry.target)
        ResizeTargetInitSet.delete(entry.target)
        AllResizeEls.delete(entry.target)
        continue
      }
      // 快照派发：once 回调会在派发中摘自己（就地 splice 会漏掉后一项）；
      // 每个回调独立隔离，一个抛错不打断其余登记
      const list = cbks.slice()
      // 同一节点多个 resize 回调共用一个 batch：一次事件只 flush 一轮
      batch(() => {
        for (let i = 0; i < list.length; i++) {
          try {
            list[i]({ target: entry.target, contentBoxSize, borderBoxSize, type: 'resize' } as any)
          } catch (err) {
            showError('resize handler', err)
          }
        }
      })
    }
  })
  resizeObserver = observer
  return observer
}
function addResize(node: Element, cbk: EvHadler, _component: CompElem<any>, isOnce: boolean) {
  const observer = getResizeObserver()
  let cbks = AllResizeEls.get(node)
  if (!cbks) {
    cbks = []
    AllResizeEls.set(node, cbks)
  }

  if (isOnce) {
    let fn = cbk
    cbk = (...args) => {
      fn(...args)
      remove(cbks, c => c === cbk)
      if (size(cbks) < 1) {
        observer.unobserve(node)
        AllResizeEls.delete(node)
      }
    }
  }
  cbks.push(cbk)

  observer.observe(node);

  //record
  let obs: ResizeObserver | null = observer
  let nd: Element | null = node
  return (toRemove = false) => {
    remove(cbks, c => c === cbk)
    if (size(cbks) < 1) {
      obs!.unobserve(nd!)
      AllResizeEls.delete(nd!)
      if (toRemove) {
        obs = null
        nd = null
      }
    }
  }
}
///////////////////////////////////////////////// mutate
enum MutationType {
  Child = 'child',
  Tree = 'tree',
  Attr = 'attr',
  Char = 'char'
}
/** 单个节点的登记：自有观测器 + 类型槽（槽内可挂多个回调，同节点多修饰符合并到这里） */
type MutationReg = {
  observer: MutationObserver
  map: Record<string, ExtHandler[]>
  /**
   * 本节点当前生效的 observe 选项
   */
  opts: MutationObserverInit
  /** 已安排「离开文档」复核的微任务，避免同一轮重复排队 */
  ds?: boolean
}
const AllMutationEls = new WeakMap<Element, MutationReg>;
/** 摘掉本回调在该节点上的全部槽位登记；最后一个登记被摘走时断开观测 */
function unregisterMutation(node: Element, reg: MutationReg, cbk: ExtHandler) {
  const slotKeys = Object.keys(reg.map)
  for (let i = 0; i < slotKeys.length; i++) {
    const list = reg.map[slotKeys[i]]
    const at = list.indexOf(cbk)
    if (at > -1) list.splice(at, 1)
    if (list.length < 1) delete reg.map[slotKeys[i]]
  }
  if (Object.keys(reg.map).length === 0) {
    AllMutationEls.delete(node)
    reg.observer.disconnect()
  }
}
//观测回调（登记节点共享同一实现；观测器 → 登记节点查表，记录只派发给本节点自己的登记槽）
const ObserverNodeMap = new WeakMap<MutationObserver, Element>()
const onMutations = (mutations: MutationRecord[], observer: MutationObserver) => {
  const regNode = ObserverNodeMap.get(observer) as Element
  const reg = AllMutationEls.get(regNode)
  if (!reg) return
  // 已离开文档却没走 destroy：断开观测并摘表（登记表强引用节点与其回调闭包）。
  // 但 reparent 会短暂移出文档：延迟到微任务复核，仍在文档外才真正摘除，
  // 否则重新插回后 @mutate 永久失效。
  if (regNode !== undefined && !regNode.isConnected) {
    if (!reg.ds) {
      reg.ds = true
      const target = regNode
      const ownerReg = reg
      Promise.resolve().then(() => {
        ownerReg.ds = false
        if (AllMutationEls.get(target) !== ownerReg) return
        if (!target.isConnected) {
          ownerReg.observer.disconnect()
          AllMutationEls.delete(target)
        }
      })
    }
    return
  }
  // 一次 observe 批次里的全部记录共用一个 batch：同一事件（一次 DOM 变更）命中的
  // 多个 mutate 监听只 flush 一轮，与视图事件「一次事件一轮 flush」口径对齐
  batch(() => {
    for (let i = 0; i < mutations.length; i++) {
      const mutation = mutations[i];
      let slotKey: MutationType
      switch (mutation.type as string) {
        case "childList":
          slotKey = MutationType.Child
          break;
        case "attributes":
          slotKey = MutationType.Attr
          break;
        case "characterData":
          slotKey = MutationType.Char
          break;
        default:
          continue
      }

      const isDeep = mutation.type === 'characterData'
        ? mutation.target.parentNode !== regNode
        : mutation.target !== regNode
      const cbs = isDeep ? undefined : reg.map[slotKey]
      const treeCbs = reg.map[MutationType.Tree]
      if (!cbs && !treeCbs) continue
      const detail: Record<string, any> = {
        target: mutation.target,
        type: slotKey as string,
        // 组合修饰符单 handler 按 type+deep 分支：tree 槽也会收到深层 attr/child 记录，
        // 仅凭 type 无法区分「浅层进具体槽」与「深层只进 tree 槽」
        deep: isDeep
      }
      if (mutation.type === "childList") {
        detail.addedNodes = mutation.addedNodes
        detail.removedNodes = mutation.removedNodes
      } else if (mutation.type === "attributes") {
        detail.attributeName = mutation.attributeName
        detail.oldValue = mutation.oldValue
      } else {
        detail.oldValue = mutation.oldValue
      }
      // 组合修饰符（@mutate.attr.tree）把同一 handler 登记进多个槽：按记录去重，
      // 每条记录对同一 handler 只调一次（回调内按 detail.type + detail.deep 分支）
      const unique: ExtHandler[] = []
      if (treeCbs) for (let ci = 0; ci < treeCbs.length; ci++) {
        const fn = treeCbs[ci]
        if (!cbs || !cbs.includes(fn)) unique.push(fn)
      }
      if (cbs) for (let ci = 0; ci < cbs.length; ci++) unique.push(cbs[ci])
      // 倒序遍历：once 回调会就地摘除自己，正序会漏掉后一项
      for (let ci = unique.length - 1; ci >= 0; ci--) {
        // 逐个隔离：一个 mutate 回调抛错不打断同节点其余登记，也不冒泡到 MutationObserver
        try {
          unique[ci](detail)
        } catch (err) {
          showError('mutate handler', err)
        }
      }
    }
  })
}
function addMutation(node: Element, cbk: EvHadler, parts: string[], _component: CompElem<any>, isOnce: boolean) {
  let child = includes(parts, 'child')
  let attr = includes(parts, 'attr')
  let char = includes(parts, 'char')
  let tree = includes(parts, 'tree')

  const slots: MutationType[] = []
  if (child) slots.push(MutationType.Child)
  if (attr) slots.push(MutationType.Attr)
  if (char) slots.push(MutationType.Char)
  if (tree) slots.push(MutationType.Tree)
  // 没有任何类型（裸 @mutate）时 observe 会直接抛错：静默不注册。
  // 声明期违规由编译器 E-MUTATE-MODIFIER 阻断构建；此守卫兜底动态事件名（@event('mutate') 等）不可静态判定的路径。
  if (slots.length === 0) return

  // MutationObserver 无 unobserve：按节点建观测器，该节点登记全部释放时才 disconnect
  let reg = AllMutationEls.get(node)
  if (!reg) {
    const observer = new MutationObserver(onMutations)
    ObserverNodeMap.set(observer, node)
    reg = { observer, map: {}, opts: {} }
    AllMutationEls.set(node, reg)
  } else if (process.env.DEV) {
    // 静态模板同元素同事件名只允许一条绑定（编译器 E-EVENT-DUP 阻断）；
    // 走到这里的是动态路径（@event('mutate.*') / 外部 eventTarget 指向同一节点）：
    // 回调合并进已有槽位，observe 选项由下面显式做并集，提示级
    showWarn(`mutate - multiple registrations on the same node: callbacks and observe options are merged by the framework`)
  }
  const owner = reg

  let handler: ExtHandler = cbk
  if (isOnce) {
    // once：触发即摘表（末位登记时 disconnect），观测不留到组件释放
    handler = (detail) => {
      try {
        cbk(detail)
      } finally {
        unregisterMutation(node, owner, handler)
      }
    }
  }
  for (let i = 0; i < slots.length; i++) {
    const list = owner.map[slots[i]]
    if (list) list.push(handler)
    else owner.map[slots[i]] = [handler]
  }

  // tree 隐含观测全部变动类型（仅 subtree 而不开启类型等于没有观测）
  // char 必须带 subtree：characterData 变动发生在 Text 子节点上，观察元素自身不开 subtree 一条记录都不会产生；
  // 深层文本记录由 onMutations 的 isDeep 过滤，char 槽只收直接文本子节点（与 attr/child 浅语义对齐）
  // oldValue 需显式开启（注意：attributeOldValue/characterDataOldValue 为 true 会连带打开对应类型）
  // 与该节点已生效的选项做并集后单次 observe：重复注册时旧观测类型不会被替换丢掉
  const prev = owner.opts
  const merged: MutationObserverInit = {
    ...prev,
    childList: prev.childList === true || child || tree,
    attributes: prev.attributes === true || attr || tree,
    characterData: prev.characterData === true || char || tree,
    subtree: prev.subtree === true || tree || char,
    attributeOldValue: prev.attributeOldValue === true || attr || tree,
    characterDataOldValue: prev.characterDataOldValue === true || char || tree
  }
  owner.opts = merged
  owner.observer.observe(node, merged)
  //record
  return (_remove = false) => {
    unregisterMutation(node, owner, handler)
  }
}

/////////////////////////////////////// outside
/**
 * 外部点击派发
 */
/** 已安排微任务复核的 outside 列表（同一列表一轮只排一次） */
const SweepingOutsideLists = new WeakSet<Array<unknown>>()
/**
 * reparent 会短暂移出文档：先不摘表，微任务后仍在文档外才真正摘除，
 * 否则重新插回后 `@outside` 永久失效。永久移除的节点也不会漏清。
 */
function scheduleOutsideSweep(list: Array<[Node, ExtHandler]>) {
  if (SweepingOutsideLists.has(list)) return
  SweepingOutsideLists.add(list)
  Promise.resolve().then(() => {
    SweepingOutsideLists.delete(list)
    for (let i = list.length - 1; i >= 0; i--) {
      if (!(list[i][0] as Element).isConnected) list.splice(i, 1)
    }
  })
}
function dispatchOutside(list: Array<[Node, ExtHandler]>, e: Event, modifier: string) {
  if (list.length === 0) return
  const onPath: Set<EventTarget> = new Set(e.composedPath())
  // 倒序遍历：once 回调会就地摘除自己，正序会漏掉后一项
  // 整趟一个 batch：同一次点击命中的多个 outside 监听只 flush 一轮
  batch(() => {
    for (let i = list.length - 1; i >= 0; i--) {
      const [node, cbk] = list[i]
      // 节点已离开文档却没走 destroy：登记表同时钉住节点与回调闭包，且回调继续触发。
      // 本次不派发，但延后到微任务再判定是否永久移除（区分 reparent）。
      if (!(node as Element).isConnected) {
        scheduleOutsideSweep(list)
        continue
      }
      if (onPath.has(node)) continue
      try {
        cbk({ type: 'outside', target: node, modifier, event: e })
      } catch (err) {
        showError('outside handler (' + modifier + ')', err)
      }
    }
  })
}
//兼容 SSR/测试
let outsideListenersInstalled = false
/**
 * 惰性安装 document 上的 outside 派发器。
 *
 * 不能在模块顶层直接 `document.addEventListener`：那是一条**顶层副作用**，会让
 * 打包器认为整个事件模块（以及它拖着的 render/CompElem）都不可摇除，
 * `sideEffects: false` 随之失效——只 import `signal` 也会把事件与指令整套带进来。
 */
function ensureOutsideListeners() {
  if (outsideListenersInstalled) return
  outsideListenersInstalled = true
  if (typeof document === "undefined") return
  document.addEventListener('mousedown', e => dispatchOutside(AllOutsideDownEls, e, 'mousedown'), false)
  document.addEventListener('click', e => dispatchOutside(AllOutsideClickEls, e, 'click'), false)
  document.addEventListener('dblclick', e => dispatchOutside(AllOutsideDblClickEls, e, 'dblclick'), false)
}
/** 注册进对应的外部事件表；once 时回调触发后自行摘表，不存活到组件释放 */
function addOutside(list: Array<[Node, ExtHandler]>, node: Element, cbk: EvHadler, isOnce: boolean) {
  ensureOutsideListeners()
  let entry: [Node, ExtHandler]
  const unregister = () => {
    const at = list.indexOf(entry)
    if (at > -1) list.splice(at, 1)
  }
  let handler: ExtHandler = cbk
  if (isOnce) {
    handler = (detail) => {
      try {
        cbk(detail)
      } finally {
        unregister()
      }
    }
  }
  entry = [node, handler]
  list.push(entry)

  //record
  return (_remove = false) => {
    unregister()
  }
}
function addOutsideMouseDown(node: Element, cbk: EvHadler, _component: CompElem<any>, isOnce: boolean) {
  return addOutside(AllOutsideDownEls, node, cbk, isOnce)
}
function addOutsideClick(node: Element, cbk: EvHadler, _component: CompElem<any>, isOnce: boolean) {
  return addOutside(AllOutsideClickEls, node, cbk, isOnce)
}
function addOutsideDblClick(node: Element, cbk: EvHadler, _component: CompElem<any>, isOnce: boolean) {
  return addOutside(AllOutsideDblClickEls, node, cbk, isOnce)
}

export function isExtEvent(evName: string) {
  return ExtEvNames.includes(evName)
}

export function addExtEvent(evName: string, node: Element, cbk: EvHadler, parts: string[], component: CompElem<any>, isOnce: boolean) {
  if (evName === 'resize') {
    return addResize(node, cbk, component, isOnce)
  } else if (evName === 'outside') {
    switch (parts[0]) {
      case 'mousedown':
        return addOutsideMouseDown(node, cbk, component, isOnce)
      case 'dblclick':
        return addOutsideDblClick(node, cbk, component, isOnce)
      case 'click':
      default:
        return addOutsideClick(node, cbk, component, isOnce)
    }
  } else if (evName === 'mutate') {
    return addMutation(node, cbk, parts, component, isOnce)
  }
}

