import { each } from "myfx";
import { CORE_META_VERSION, DefinitionComponentMap } from "./constants";
import { installCompElemDevtools } from "./devtools";
import { createRef, css, h } from "./render/render";
import { Template } from './render/Template';
// DevTools 接入点：模块加载期即挂载（扩展据此判断核心库是否已加载）
// 生产构建只留「握手」对象（版本号），完整元数据 + 页面打标 + 扩展提示只在 DEV——
// 这样 devtools 模块整体可被 DCE 掉（配合 package.json 的 sideEffects:false）
if (process.env.DEV) {
  installCompElemDevtools();
} else {
  const g = globalThis as any;
  const ns = g.__COMPELEM_ECOSYSTEM__ || (g.__COMPELEM_ECOSYSTEM__ = {});
  if (!ns.core) ns.core = { version: CORE_META_VERSION };
}

//decorators
export * from "./decorators/computed";
export * from "./decorators/csscope";
export * from "./decorators/debounced";
export * from "./decorators/emits";
export * from "./decorators/event";
export * from "./decorators/onced";
export * from "./decorators/prop";
export * from "./decorators/query";
export * from "./decorators/resource";
export * from "./decorators/state";
export * from "./decorators/tag";
export * from "./decorators/throttled";
export * from "./decorators/watch";
//directives
export * from "./directive/index";
export * from "./directives/Bind";
export * from "./directives/Classes";
export * from "./directives/ForEach";
export * from "./directives/Html";
export * from "./directives/IfElse";
export * from "./directives/IfTrue";
export * from "./directives/Model";
export * from "./directives/Show";
export * from "./directives/Slot";
export * from "./directives/Styles";
export * from "./directives/When";

export { CssTemplate } from './render/CssTemplate';
export { slotOriginOf } from './render/slot-provenance';
export type { ContextKey, ContextRef } from './context';
export { createContextKey } from './context';
export type { SlotOrigin } from './render/slot-provenance';
export { createResource, RESOURCE_TIMEOUT } from './resource';
export type { Resource, ResourceOptions, ResourceStatus, ResourceTimeout, ResourceView } from './resource';
export { batch, effect, flushSync, onCleanup, onEffectError, signal, computed as signalComputed, untrack } from './signal';
export {
    createViewTransition, installViewTransitionStyles, supportsViewTransition, TRANSITION_CSS, transitionMsOf, VIEW_TRANSITION_CSS, whenTransitionEnds, withViewTransition
} from './transition';
export type { ViewTransitionHandle, ViewTransitionOptions } from './transition';
export { createRef, css, h, Template };
export function defineComponents() {
    each(DefinitionComponentMap, (clz, name) => {
        if (!customElements.get(name)) customElements.define(name, clz as any)
    })
}

/**
 * 按需注册组件子集：只注册 names 中列出的自定义元素。
 * 用于宿主应用只使用组件库一小部分时，避免注册全部组件带来的启动开销。
 * @param names 要注册的自定义元素名称列表（如 ["ce-button", "ce-select"]）
 */
export function defineComponentsSubset(names: string[]) {
    for (const name of names) {
        const clz = (DefinitionComponentMap as Record<string, Function>)[name];
        if (clz && !customElements.get(name)) {
            customElements.define(name, clz as any);
        }
    }
}

export * from './CompElem';
export * from './config';
export { hasEmitListener, hasModelListener, writeModelProp } from './events/event';
export * from './types';

export * from './helpers';
export * from './render/write';
export * from './utils';

