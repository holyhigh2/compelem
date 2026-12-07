/**
 * @author holyhigh2
 */
import { CompElem } from "./CompElem";
import type { CssTemplate } from "./render/CssTemplate";
import { Template } from "./render/Template";
import type { UpdatePoint } from "./render/UpdatePoint";

export type Constructor<T> = new (...args: any[]) => T;
export type Getter = () => any;

/** 一次建树的返回结构：主 buildTemplate 与 subViews 元素同形。 */
export type BuiltTemplateResult = {
    fragment: DocumentFragment,
    ups: any[],
    emptyEvents?: Record<number, string[]>,
    // 升序排列DOM
    nodes?: Node[],
    // 快速路径
    updateSns?: number[],
    updatePaths?: number[][],
};

/** 一个结构指令回调的子视图产物 */
export type CompiledSubView = {
    buildTemplate?: (this: CompElem<any>) => BuiltTemplateResult,
    pointEffects?: any[],
    fx?: any[],
};

/**
 * `@compelem/compiler` 注入的编译期静态元数据契约
 *
 */
export type CompiledStatic = {
    /**
     * 编译器生成的纯 document 建 DOM 函数，以首个组件实例为 this 调用。
     */
    buildTemplate?: (this: CompElem<any>) => BuiltTemplateResult,
    /**
     * 结构指令模板回调的子视图
     */
    subViews?: Record<number, CompiledSubView>,
    // prop 定义集合（沿构造器原型链浅替换合并后的**完整**表）
    props?: Record<string, PropOption>,
    // state 定义集合（同上，合并语义）
    states?: Record<string, StateOption>,
    /**
     * `@resource` 产物：资源名 → 纯数据选项表。
     * 访问器由 `CompElem` 按此表在实例上安装（`CompElem.ts:318`）。
     */
    resources?: Record<string, any>,
    // computed 定义集合
    computedGetters?: Record<string, Getter>,
    /**
     * `@watch` 产物：每个 watch 一个 effect 工厂
     */
    watchEffects?: Array<(comp: CompElem<any>) => () => void>,
    /**
     * `cssVars` 的响应式 effect 工厂
     */
    cssEffect?: (comp: CompElem<any>) => () => void,
    /**
     * 值点 per-point effect 工厂表
     */
    pointEffects?: Array<number | ((rc: any, nodes: any[], ...params: any[]) => () => void)>,
    /**
     * 逐实例产物工厂表（指令实例 / 事件 handler / ref 等）；下标 = up.ux
     */
    fx?: any[],
    /**
     * 无视图组件标记
     */
    noView?: boolean,
};

/**
 * 插槽配置对象
 */
export type SlotOptions = {
    props: Record<string, any>,
    hook: Function
}

export type TplFn = (...args: any[]) => Template;
export type KeyFn = (item: any, k: string | number, i: number) => string | number;

/**
 * 入场 / 离场过渡声明：预设名字符串，或规整对象。
 *
 * 类前缀为 `ce-{name}`（name 缺省时 `ce`），`duration` 覆盖从 computed style
 * 反推的时长，`delay` 写进内联样式、让过渡真的延后播放（同时计入超时预算）。
 */
export type TransitionSpec = string | {
    name?: string
    /** 毫秒；不传则从 computed style 反推 */
    duration?: number
    /** 毫秒；延迟播放，并覆盖 CSS 里自带的 transition-delay */
    delay?: number
}

/**
 * 列表重排（FLIP）动画声明：字符串表示启用默认 200ms 位移，对象可调时长/缓动。
 * 位移量由前后 rect 决定，类名不作为契约。
 */
export type MoveSpec = string | {
    /** 毫秒，默认 200 */
    duration?: number
    /** CSS easing，默认 `cubic-bezier(.4,0,.2,1)` */
    easing?: string
}

/**
 * 结构指令末尾实参：过渡选项
 *
 * `leave` 存在时，被删除的子视图先冻结再跑离场动画，结束后才真正摘除；
 * `enter` 存在时，新增的子视图从 `-enter-from` 起步再过渡到终态；
 * 都不传则同步执行（零开销）。
 */
export type StructureTransitionOptions = {
    /** 离场预设名（如 `'fade'`）或其规整对象 */
    leave?: TransitionSpec | null
    /** 入场预设名或其规整对象 */
    enter?: TransitionSpec | null
    /** 列表重排的位移过渡（FLIP）：任意字符串或 `{ duration, easing }` */
    move?: MoveSpec | null
}

/**
 * 属性定义
 */
export enum EnterPointType {
    TEXT = "text",
    SLOT = "slot",
    TAG = 'tag' //在标签内但不是属性内
}

/**
 * 监控定义
 */
export type WatchOptions = {
    /**
     * 是否立即执行
     */
    immediate?: boolean,
    /**
     * 是否深度监控
     */
    deep?: boolean,
    /**
     * 是否仅执行一次
     */
    once?: boolean
}
export type StateOption = {
    /**
     * 是否浅层监控，默认false
     */
    shallow?: boolean,
    /**
     * 变化时让**每个视图点**都重算一次（粗粒度失效扳机），默认 false。
     *
     * 用于模板表达式不直接读取、但会改变视图结果的 state（版本号 / 序号 / 开关）。
     * 编译器把这类 state 作为依赖注册注入每个 point effect 体；不写则只有真正被
     * 表达式读到的信号才建立订阅。
     */
    trigger?: boolean,
    /**
     * 是否发生变更，如果未指定使用严格相等
     * @param newValue 
     * @param oldValue 
     * @returns 
     */
    hasChanged?: (newValue: any, oldValue: any, changeChain: string[], subNewValue: any, subOldValue: any) => boolean
};

/**
 * 运行时看到的 state 定义表条目。
 *
 * 播种使用初始化器 `@state page = this.pageSize`，在 props 落定之后执行。
 * `{ prop: 'x' }` 声明式播种在编译期报 `E-STATE-ARG`。
 */
export type StateDefInternal = StateOption;


/**
 * 属性定义
 */
export type PropOption = {
    /**
     * 是否浅层监控，默认false。如果属性值是由上级组件传递的state且已经指定shallow，则忽略该属性
     */
    shallow?: boolean,
    /**
     * 参数类型
     */
    type?: Constructor<any> | Array<Constructor<any>>,
    /**
     * 是否必填，默认false
     */
    required?: boolean,
    /**
     * 是否声明为一个双向绑定属性，默认false
     */
    model?: boolean
    /**
     * 是否关联属性，prop会生成dom属性且当属性变动时自动更新值。默认true
     */
    attribute?: boolean,
    /**
     * 是否发生变更，如果未指定使用严格相等
     * @param newValue 
     * @param oldValue 
     * @returns 
     */
    hasChanged?: (newValue: any, oldValue: any, changeChain: string[], subNewValue: any, subOldValue: any) => boolean,
    /**
     * 当传递参数值为string类型且参数类型不是string时会调用转换器进行转换
     * @param stringValue 
     * @returns 
     */
    converter?: (stringValue: string) => any,
    _defaultValue?: any
    _typeAry?: Array<Constructor<any>>,
    /**
     * 属性校验器，可动态校验值是否合法
     * @param value 
     * @returns 
     */
    isValid?: (value: any, props?: Record<string, any>) => boolean
}

export type DirectiveExecutor = (node: Node, newArgs: any[], oldArgs: any[] | undefined, meta?: { pointType?: string, renderComponent?: CompElem, slotComponent?: CompElem, varChain?: string[], attrName?: string, up?: UpdatePoint }) => [DirectiveUpdateTag, ...any] | void

export type DirectiveInstance = [
    // symbol,
    DirectiveExecutor,// executor
    Array<any>,// args
    Function// scope checker
]

export enum DirectiveUpdateTag {
    NONE = 'NONE',//框架不处理
    REFRESH = 'REFRESH',//刷新视图
    REMOVE = 'REMOVE',//删除指令创建的节点
    REPLACE = 'REPLACE',//删除已有节点后插入
    UPDATE = 'UPDATE',//对比更新
    INIT = 'INIT'//首次渲染
}

export type DefaultProps = Partial<{
    //全局默认样式
    css: Array<CssTemplate | string | CSSStyleSheet>,
    //全局默认prop
    global: Record<string, any>,
    //组件的默认prop
    [key: string]: Record<string, any>
}>

export type StyleValueObjectType = { value: number | string, important?: boolean }
export type StyleValueType = string | number | StyleValueObjectType

/**
 * `attachShadow()` 的选项（`@tag(name, { shadow })` 用）。
 *
 * 与 `ShadowRootInit` 的两点差异：
 * - `mode` 可省略，缺省 `'open'`
 * - 补上 `serializable` / `clonable`（Declarative Shadow DOM 的序列化开关）——
 *   TS 的 lib.dom 落后于浏览器，尚未声明这两个字段，不给声明的话
 *   用户只能 `as any` 绕过去
 */
export interface ShadowInit extends Omit<ShadowRootInit, 'mode'> {
    mode?: ShadowRootMode
    /** 允许 `getHTML({ serializableShadowRoots: true })` 序列化本 shadow root */
    serializable?: boolean
    /** 允许 `cloneNode()` 连同 shadow 内容一起克隆 */
    clonable?: boolean
}