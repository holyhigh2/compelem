import type { ContextKey, ContextRef } from "./context";
import { CssTemplate } from "./render/CssTemplate";
import { Template } from "./render/Template";
import type { TplFn } from "./types";

/**
 * 组件接口
 * 定义组件属性、生命周期及方法
 * @author holyhigh2
 */
export interface IComponent<T = HTMLElement> {
  //组件实例唯一序号
  get cid(): number;
  //外部传入的特性
  get attrs(): Record<string, string>;
  //外部传入的属性
  get props(): Record<string, any>;
  //首个渲染根元素
  get renderRoot(): T | undefined;
  //所有渲染根元素
  get renderRoots(): HTMLElement[];
  //根组件
  get rootComponent(): HTMLElement | undefined;
  //父组件
  get parentComponent(): HTMLElement | undefined;
  //包装组件
  get wrapperComponent(): HTMLElement | undefined;
  //每个插槽中保存的节点数组，无名插槽名称为 'default'
  get slots(): Record<string, Array<Node>>;
  //动态slot中的render函数，可传递给子元素的动态插槽
  get slotHooks(): Record<string, (...args: any[]) => Template>;
  //通过静态getter创建的所有样式表对象，所有实例共享
  get cssSheets(): CSSStyleSheet[];
  //是否处于挂载状态（DOM 已渲染且未销毁）
  get isMounted(): boolean;
  //响应式css变量
  get cssVars(): Record<string, string | number | undefined>
  //事件委托锚点：有 shadow DOM 时是 shadowRoot，否则退回首个渲染根元素
  get eventRoot(): ShadowRoot | HTMLElement | undefined;
  //是否已销毁（离场动画期间即已冻结，同样为 true）
  get isDestroyed(): boolean;
  //ElementInternals：仅 `static formAssociated = true` 且环境支持时存在
  get internals(): ElementInternals | undefined;

  //----------------------------------------------------- lifecycles —— 首次渲染
  // 1. 在props初始化及更新时调用，可添加或修改响应属性
  propsReady(props: Record<string, any>): void;
  // 每次渲染时调用
  render(): Template | null;
  // 2. slots、refs、props、attrs等初始化后调用
  beforeMount(): void;
  // 3. shadowDOM挂载后调用，仅触发一次
  mounted(): void;
  // 4. 每次插入dom时调用，子类需要super调用
  connectedCallback(): void;
  // 5. 每次从dom卸载时调用，子类需要super调用
  disconnectedCallback(): void;
  // 6. 组件销毁前调用，可以访问内部资源
  beforeDestroyed(): void;
  // 6. 组件销毁后调用，内部资源已全部释放
  destroyed(): void;

  //----------------------------------------------------- lifecycles —— 更新
  // 1. 一轮 flush 结束后、且本组件有 effect 真的跑过时触发（「DOM 已落盘」的确定时点）。
  //    需要「某字段变了做某事」用 `@watch('field')`，比全局时点精确。
  afterUpdate(): void;
  // 2. 插槽内容变更时触发
  slotChange(slot: HTMLSlotElement, slotName: string): void;
  // 3. 组件属性由外部变更时触发
  attributeChangedCallback(attributeName: string, oldValue: string | null, newValue: string | null): void;

  //----------------------------------------------------- 接口
  /**
   * 初始化组件实例，完成响应属性及参数绑定、执行计算属性及立即执行的监视器、视图等等。
   * 除非想创建一个全局响应分发器，否则不应该调用该方法
   */
  setup(): void
  /**
   * 抛出自定义事件
   * @param evName 事件名称
   * @param args 自定义参数
   */
  emit(
    evName: string,
    arg: Record<string, any>,
    event?: Event
  ): void;
  /**
   * 订阅组件事件
   * @param evName 事件名称
   * @param cb 处理器
   */
  on(evName: string, cb: (arg: Record<string, any>) => any): this;
  /**
   * 订阅一次组件事件，触发后自动解除
   */
  once(evName: string, cb: (arg: Record<string, any>) => any): this;
  /**
   * 解除组件事件订阅；省略 cb 时移除该事件的全部订阅
   */
  off(evName: string, cb?: (arg: Record<string, any>) => any): this;
  /**
   * 创建下一帧执行的逻辑
   * @param cbk 
   */
  nextTick(cbk: () => void): void;
  /**
   * 强制更新视图
   */
  forceUpdate(): void;
  /**
   * 向组件插入样式表，没有shadowDOM的组件调用无效
   * @param sheet
   * @returns 本次真正生效的样式表；`null` 表示该组件没有 shadow root（无视图组件）
   */
  insertStyleSheet(sheet: CssTemplate | CSSStyleSheet): CSSStyleSheet | null;
  /**
   * 对于组件应用于原生环境或其他相似环境没有父组件但需要更新属性时调用
   * @param props {属性名:值} 对象
   * @param force 强制更新
   */
  updateProps(props: Record<string, any>, force?: boolean): void
  /**
   * 向祖先/子孙共享上下文（provide），消费端用 `inject`
   */
  provide<T>(key: ContextKey, value: T): void
  /**
   * 取祖先提供的上下文值，返回惰性响应式引用
   */
  inject<T>(key: ContextKey, fallback?: T): ContextRef<T>
  /**
   * 把编译好的子模板回调渲染成节点（回调必须带 provenance，即经 `slot()` 登记）
   */
  getSubViewNodes(tmplFn: TplFn, ...args: any[]): Node[]
  /**
   * 销毁组件：先冻结（停响应），再拆 DOM 与内部资源
   */
  destroy(): void
}
