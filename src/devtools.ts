/**
 * CompElem DevTools 接入点
 *
 * 仅供浏览器扩展（compelem-devtools）在页面世界读取组件元数据使用。
 * 设计约束：
 *  1. 零运行时开销 —— install 只挂载函数引用，不做任何遍历/计算；
 *     所有数据在被 devtools 调用时才现算。
 *  2. 零公开 API 面 —— 本模块不从 index.ts 导出，只挂到 globalThis。
 *  3. 只读 —— 全部返回副本或新数组，调用方无法改写框架内部状态。
 *
 */

import { CORE_META_VERSION, CssScopeCacheMap, CssScopeGetterMap, CssStyleSheetCacheMap, DefinitionCompEmitMap } from "./constants";
import { CssTemplate } from "./render/CssTemplate";
import { createSheet, sheetTextOf } from "./render/style-sheet";

export interface CompElemCoreMeta {
  /** 契约版本，扩展据此判断可用能力 */
  version: number
  /** 类上声明的 computed 键名（含继承链） */
  computedKeys(ctor: Function): string[]
  /** @prop 声明的键名（含继承链） */
  propKeys(ctor: Function): string[]
  /** @state 声明的键名（含继承链） */
  stateKeys(ctor: Function): string[]
  /** @emits 声明的事件名（含继承链） */
  emitKeys(ctor: Function): string[]
  /** @csscope 声明的静态样式及其 scope（含继承链） */
  cssScopeDecls(ctor: Function): CssScopeDecl[]
}

/** 一条静态样式 getter 的 @csscope 声明 */
export interface CssScopeDecl {
  /** 静态 getter 名 */
  getter: string
  /** 声明文本（CssTemplate.getCssText() 或 CSSStyleSheet 序列化） */
  text: string
  /** 装饰器声明的 scope 列表，inner/host/global 的子集（可多选） */
  scopes: string[]
  /**
   * 解析出的样式表对象。仅限页面世界内做 identity 比较（与 adoptedStyleSheets
   * 比对判 live），**不可结构化克隆**过 postMessage。
   */
  sheet: CSSStyleSheet | null
}

function superOf(ctor: any): any {
  try {
    return Object.getPrototypeOf(ctor);
  } catch (e) {
    return undefined;
  }
}

/** ctor 的编译期家族元数据（未编译组件为 undefined）。 */
function familyOf(ctor: any, name: 'props' | 'states' | 'computedGetters'): Record<string, any> | undefined {
  try {
    return superOf(ctor) ? ctor?.__ce_static__?.[name] : undefined;
  } catch (e) {
    return undefined;
  }
}

function computedKeys(ctor: Function): string[] {
  const m = familyOf(ctor, 'computedGetters');
  return m ? Object.keys(m) : [];
}

function propKeys(ctor: Function): string[] {
  const m = familyOf(ctor, 'props');
  return m ? Object.keys(m) : [];
}

function stateKeys(ctor: Function): string[] {
  const m = familyOf(ctor, 'states');
  return m ? Object.keys(m) : [];
}

/**
 * @emits 声明的事件名（含继承链）。
 */
function emitKeys(ctor: Function): string[] {
  const out: string[] = [];
  let c: any = ctor;
  while (c && c !== Function.prototype) {
    try {
      const set = DefinitionCompEmitMap.get(c);
      if (set) {
        for (const n of set) if (out.indexOf(n) < 0) out.push(n);
      }
    } catch (e) { /* noop */ }
    c = superOf(c);
  }
  return out;
}

const CORE_META: CompElemCoreMeta = {
  version: CORE_META_VERSION,
  computedKeys,
  propKeys,
  stateKeys,
  emitKeys,
  cssScopeDecls,
};

/**
 * @csscope 声明的静态样式（含继承链）
 *
 */
function cssScopeDecls(ctor: Function): CssScopeDecl[] {
  const out: CssScopeDecl[] = [];
  const seenGetters = new Set<string>();
  const sheetsByScope: Record<string, CSSStyleSheet[]> = { inner: [], host: [] };
  // 先收集整条继承链上真正被 `@csscope` 标注的 getter 名：静态 getter 是用户代码，
  // 无差别求值会触发副作用（甚至抛错），只认登记过的那几个
  const declaredGetters = new Set<string>();
  {
    let k: any = ctor;
    while (k && k !== Function.prototype) {
      const set = CssScopeGetterMap.get(k);
      if (set) set.forEach(n => declaredGetters.add(n));
      k = superOf(k);
    }
  }
  if (declaredGetters.size === 0) return out;
  let c: any = ctor;
  while (c && c !== Function.prototype) {
    try {
      const m = CssScopeCacheMap.get(c);
      if (m) {
        const inner = m.get('inner');
        const host = m.get('host');
        if (inner) for (const s of inner) sheetsByScope.inner.push(s);
        if (host) for (const s of host) sheetsByScope.host.push(s);
      }
    } catch (e) { /* noop */ }
    c = superOf(c);
  }
  const docSheets: CSSStyleSheet[] = [];
  try {
    // GLOBAL 域的表就在 document.adoptedStyleSheets 上，不需要另立登记表
    for (const s of globalThis.document?.adoptedStyleSheets ?? []) if (docSheets.indexOf(s) < 0) docSheets.push(s);
  } catch (e) { /* noop */ }
  c = ctor;
  while (c && c !== Function.prototype) {
    let names: string[] = [];
    try {
      names = Object.getOwnPropertyNames(c);
    } catch (e) { /* noop */ }
    for (const name of names) {
      if (['length', 'name', 'prototype', 'observedAttributes'].includes(name)) continue;
      if (!declaredGetters.has(name)) continue; // 没被 @csscope 标注的静态 getter 不求值
      if (seenGetters.has(name)) continue; // 子类 override 优先，链上只收首次
      let desc: PropertyDescriptor | undefined;
      try { desc = Object.getOwnPropertyDescriptor(c, name); } catch (e) { /* noop */ }
      if (!desc || typeof desc.get !== 'function') continue;
      let rs: any;
      try { rs = desc.get.call(c); } catch (e) { continue; }
      const arr = Array.isArray(rs) ? rs : [rs];
      for (const it of arr) {
        if (it instanceof CssTemplate) {
          seenGetters.add(name);
          const text = String(it.getCssText());
          let sheet: CSSStyleSheet | null = CssStyleSheetCacheMap.get(it.strings) ?? null;
          if (!sheet) {
            // 动态模板（含插值）：每次求值都是新表，只能按文本回找实际生效的那张
            const probe = createSheet(text);
            const probeText = sheetTextOf(probe);
            if (probeText) {
              sheet = [...sheetsByScope.inner, ...sheetsByScope.host, ...docSheets]
                .find(s => sheetTextOf(s) === probeText) ?? null;
            }
          }
          const scopes: string[] = [];
          if (sheet) {
            if (sheetsByScope.inner.includes(sheet)) scopes.push('inner');
            if (sheetsByScope.host.includes(sheet)) scopes.push('host');
            if (docSheets.includes(sheet)) scopes.push('global');
          }
          out.push({ getter: name, text, scopes, sheet });
        } else if (it instanceof CSSStyleSheet) {
          seenGetters.add(name);
          const text = sheetTextOf(it);
          const scopes: string[] = [];
          if (sheetsByScope.inner.includes(it)) scopes.push('inner');
          if (sheetsByScope.host.includes(it)) scopes.push('host');
          if (docSheets.includes(it)) scopes.push('global');
          out.push({ getter: name, text, scopes, sheet: it });
        }
      }
    }
    c = superOf(c);
  }
  return out;
}

// ---------------- 页面标记与「未安装扩展」提示 ----------------

/** 扩展 content script 在 document_start 写的标记，格式 `<状态>:<版本>` */
const DEVTOOLS_MARK = "data-compelem-devtools";
/** 库侧反向标记：扩展据此判断「本页用了 compelem」，用于按需注入与图标点亮 */
const LIB_MARK = "data-compelem";
const HINT_URL = "https://github.com/holyhigh2/compelem-devtools";

function docEl(): any {
  try {
    const g = globalThis as any;
    return g && g.document ? g.document.documentElement : null;
  } catch (e) {
    return null;
  }
}

/**
 * 扩展是否已安装。
 * 浏览器没有「查询扩展是否安装」的 API，只能靠扩展自己打标 —— 这与 Vue DevTools
 * 依赖 __VUE_DEVTOOLS_GLOBAL_HOOK__ 是同一思路。标记由 content script 在
 * document_start 同步写入，早于任何页面脚本，因此模块加载期即可读到。
 */
function devtoolsInstalled(): boolean {
  try {
    const de = docEl();
    if (de && de.getAttribute(DEVTOOLS_MARK)) return true;
    return false;
  } catch (e) {
    return true; // 判定不了就当已装，宁可不提示也不误报
  }
}

/** 页面打标：供扩展探测「本页使用了 compelem」 */
function stampPage(): void {
  try {
    const de = docEl();
    if (de && !de.hasAttribute(LIB_MARK)) {
      de.setAttribute(LIB_MARK, String(CORE_META.version));
    }
  } catch (e) {
    /* noop */
  }
}

let hintScheduled = false;

/**
 * 仅开发构建生效：`process.env.DEV` 在生产构建被 rollup 替换为 false，
 * 整段被 terser 消除；生产构建另有 drop_console 兜底。与 Vue DevTools 行为一致。
 */
export function notifyDevtoolsMissing(): void {
  if (!process.env.DEV) return;
  if (hintScheduled) return;
  hintScheduled = true;
  try {
    const g = globalThis as any;
    if (!g || typeof g.document === "undefined") return;
    if (g.__COMPELEM_DEVTOOLS_NO_HINT__) return;
    if (devtoolsInstalled()) return;
    // 宏任务兜底：给迟到的 content script 一次机会（document_start 时
    // documentElement 尚未建立的极端场景会退到 readystatechange 打标）
    setTimeout(function () {
      if (devtoolsInstalled()) return;
      const c = g.console;
      if (!c) return;
      const out = c.info ? c.info : c.log;
      out.call(
        c,
        "%c Compelem %c 本页使用了开发版 compelem，但未检测到 Compelem DevTools 扩展。\n" +
        "安装后可获得组件树、状态检查、依赖分析与更新追踪：\n" +
        HINT_URL,
        "background:#4C6EF5;color:#fff;padding:2px 6px;border-radius:3px 0 0 3px;font-weight:bold",
        "color:#4C6EF5"
      );
    }, 0);
  } catch (e) {
    /* noop */
  }
}

/**
 * 在模块加载期调用：把核心库元数据挂到 __COMPELEM_ECOSYSTEM__.core。
 * 与 store / router / i18n 共用同一命名空间，但 core 不参与 provider 探测。
 */
export function installCompElemDevtools(): CompElemCoreMeta | undefined {
  try {
    if (!process.env.DEV) {
      // 生产分支**只写版本号**：整份 CORE_META 会把这些读取函数钉进依赖图，
      // 打包器再也摇不掉本模块（与 `sideEffects:false` 的目标直接冲突）
      const g = globalThis as any
      if (!g) return undefined
      const ns = g.__COMPELEM_ECOSYSTEM__ || (g.__COMPELEM_ECOSYSTEM__ = {})
      if (!ns.core) ns.core = { version: CORE_META_VERSION } as CompElemCoreMeta
      return ns.core
    }
    const g = globalThis as any
    if (!g) return undefined
    const ns = g.__COMPELEM_ECOSYSTEM__ || (g.__COMPELEM_ECOSYSTEM__ = {})
    if (!ns.core) ns.core = CORE_META
    stampPage()
    notifyDevtoolsMissing()
    return ns.core
  } catch (e) {
    return undefined
  }
}
