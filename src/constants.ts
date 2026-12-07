import { CompElem } from "./CompElem";
import { CssTemplate } from "./render/CssTemplate";
import { Constructor, ShadowInit, TplFn } from "./types";

export const SLOT_NAME_DEFAULT = 'default'
/** setup/插槽/视图 effect 的共用选项：不挂到当前 effect 的 children 上 */
export const NO_CHILD_EFFECT = { asChild: false } as const
export const PropTypeMap: Record<string, Constructor<any>> = {
    boolean: Boolean,
    string: String,
    number: Number,
    object: Object,
    array: Array,
    function: Function,
    undefined: Object
}
export const DefinitionCompEventMap = new WeakMap<Function, Array<Record<string, any>>>()
export const DefinitionCompEmitMap = new WeakMap<Function, Set<string>>()
/**
 * 类名 → 标签名 / 标签名 → 类 两张注册表
 */
export const DefinitionTagMap: Record<string, string> = Object.create(null);
export const DefinitionComponentMap: Record<string, Function> = Object.create(null);
/**
 * `@tag(name, { shadow })` 登记的 `attachShadow()` 选项，按构造器索引。
 *
 * 走单独的表而不是 `__ce_static__`：装饰器可能在编译器产物注入前后执行，
 * 两者写同一字段会互相覆盖；且配置属于「注册面」，与编译期视图元数据无关。
 */
export const TagShadowOptionsMap = new WeakMap<Function, ShadowInit>()
export const CssTemplateCacheMap = new WeakMap<TemplateStringsArray, CssTemplate>()
export const CssStyleSheetCacheMap = new WeakMap<TemplateStringsArray, CSSStyleSheet>()
export const CssScopeCacheMap = new WeakMap<Function, Map<string, CSSStyleSheet[]>>()
/**
 * 类 → 被 `@csscope` 标注的静态 getter 名。
 *
 * devtools 用它来「只求值真正声明了样式的那几个 getter」：静态 getter 是用户代码，
 * 无差别求值会触发副作用甚至抛错（返回非样式值的辅助 getter 同样如此）。
 */
export const CssScopeGetterMap = new WeakMap<Function, Set<string>>()
export const CssVarKeyCacheMap = new WeakMap<Function, Map<string, string>>()

export const DirectiveScopeMap = new WeakMap<Function, string[]>()

export const ComponentUninitializedSubComponentPropMap = new WeakMap<CompElem<any>, Map<Node, Record<string, any>>>()
export const ComponentUninitializedSlotFunctionMap = new WeakMap<Node, Record<string, TplFn>>()
export const ComponentUninitializedWrapperComponentMap = new WeakMap<Node, CompElem<any>>()

/**
 * 生态握手契约版本（`__COMPELEM_ECOSYSTEM__.core.version`）。
 *
 * 生产构建只写这个数字（供 store / router / i18n 探测核心库是否就位），
 * 完整元数据能力仅在 DEV 下注册，避免 devtools 模块被打进发布物。
 *
 * 定义在 `runtime-identity.ts`（零依赖），本处仅转出，供既有引用继续使用。
 */
export { CORE_META_VERSION } from "./runtime-identity";

export const PLACEHOLDER_OPEN = "⟬Ċ";
export const PLACEHOLDER_CLOSE = "⟭";