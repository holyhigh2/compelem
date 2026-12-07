# Changelog

## 0.30.x 
基于signal模型的编译架构

### 打包

- **产物改为 ESM-only**：删除 `index.cjs.js`、`main` 字段与 `exports` 中所有 `require` 条件（根入口与 `signal`/`resource` 子路径一致），`check:pkg` 的 attw 校验切到 `esm-only` profile。理由：库是浏览器侧 WebComponent 运行时（需编译器插件与 DOM），CJS 产物在浏览器不可用；且 `.esm.js` 无 `"type": "module"`，Node 侧本就只有 CJS 一条腿。砍掉后同时消除「ESM/CJS 双份模块实例导致调度器/注册表分裂」这一类风险，产物数量减半。`dist-artifact` 新增「无 `main`、无 `require`」断言防止回退。

### 新增

- **`@tag` 的 shadow 配置面**：第二参支持对象 `@tag(name, { immediate?, shadow? })`，`shadow` 为 `ShadowInit`（`mode` 可省、缺省 `open`；`delegatesFocus` / `slotAssignment` / `serializable` / `clonable` 透传）。旧签名 `@tag(name, true)` 保持兼容。`closed` 从「构造时再 attach 直接抛 DOMException」变为完整可用：内部句柄 `_shadowRoot()` 持有 root（**不新增公开 getter**——公开一个绕过 closed 的入口等于把 closed 作废，且 `renderRoot` 是首个顶层元素、拿不到 ShadowRoot），渲染、事件委托、`@query`、插槽与样式注入全部照常，`element.shadowRoot` 按规范恒为 `null`。选项存在独立的 `TagShadowOptionsMap`（`WeakMap`），不与编译器产物写入的 `__ce_static__` 抢字段。同时修掉「预 attach root 时 `adoptedStyleSheets` 被整体覆盖」——注入改为追加合并。
- **样式注入收敛为单一入口**：新增 `render/style-sheet.ts`（`createSheet` / `sheetTextOf` / `adoptStyleSheets`），全仓不再直接写 `adoptedStyleSheets`。注入语义改为**追加合并**：target 上预 attach 或别处注入的表不再被整体覆盖（`adoptedStyleSheets` 每次赋值都是整体替换），并附带批内去重与「整批只赋值一次」。**constructable stylesheets 是硬前提**——`@csscope` 在类定义时就要建表，Safari < 16.4 / Firefox < 101 会在 `new CSSStyleSheet()` 处抛 `Illegal constructor`；框架不提供 `<style>` 回退，需要覆盖更老环境请自行引入 polyfill。`insertStyleSheet` / `cssSheets` 的公开类型保持 `CSSStyleSheet`（`null` 仅表示该组件没有 shadow root）。
- **Trusted Types 支持**：所有 `innerHTML` 写入收敛到 `render/safe-html.ts` 的 `setHTML`，惰性创建名为 `compelem` 的策略；编译产物的 `buildTemplate` 改调运行时 `this._ceSetHTML(el, html)`，不再直接赋 `template.innerHTML`。`require-trusted-types-for 'script'` 下只需放行策略名 `compelem` 即可建树；策略创建失败时 DEV 告警一次并退回裸字符串。**这是编译器与运行时之间的新契约，两侧需锁步升级**。
- provide / inject 上下文：`this.provide(key, value)` 向子孙提供值，`this.inject(key, fallback?)` 取得 `ContextRef<T>`（惰性 + 响应式）。查找沿 `wrapperComponent ?? parentComponent` 上溯——**渲染 owner 优先**，插槽内容因此看到外层父组件提供的值（不是 DOM 父组件）。provider 更新同一个 key 时消费者自动重渲染；`inject()` 返回引用而非裸值，是因为字段初始化器执行时父链尚未建立。未提供且无 fallback 时 DEV 告警一次并返回 `undefined`。
- 实例事件订阅 `on/once/off`：模板 `@xxx` 只投递给渲染 owner，容器监听插槽子组件、命令式创建、portal 等场景改用实例订阅；回调收到 `emit` 的载荷对象，与模板绑定互不影响。订阅表随发射方 `__freeze()` 清空，销毁后 `emit()` 直接返回。
- 表单关联组件（FACE）：子类声明 `static formAssociated = true` 即自动 `attachInternals()`，经 `this.internals` 使用 `setFormValue` / `setValidity`；基类提供 `formAssociatedCallback` / `formDisabledCallback` / `formResetCallback` / `formStateRestoreCallback` 四个空实现钩子。未声明 `formAssociated` 的组件不会 attach，避免无端加入表单。
- 仓库内单元测试：`vitest` + `happy-dom`，覆盖样式声明解析、`t2s` 与 DOM 写入器、信号调度与 `batch`、`dist` 产物断言（`npm test`）。
- 仓库内浏览器端测试（`npm run test:web`）：`@playwright/test` + 本机 Chrome，用例在 `test/browser/*.spec.ts`，页面宿主 `test/browser/vite.config.mts`（把 `compelem` / `compelem/src` 别名到本仓库 `src/index.ts`，用相对路径挂兄弟仓库的 `@compelem/compiler` dist，故需先在该仓库 build）。取代原先散在 `compelem-harness/dev/_*_probe.mjs` 的 CDP 手写探针：
  - 组件语义：provide/inject 的插槽 owner 语义与响应式更新、一次事件一轮 flush、多根委托（用 `DOMDebugger.getEventListeners` 断言监听挂在 shadowRoot 而非按钮上）、函数值不落 DOM 的四条通道、跨层子模板数据刷新、函数型插槽的 `assignedNodes` 分发与钩子登记。
  - 过渡契约：enter/leave 类与 `getAnimations` 的真实性、`data-ce-leaving` 离场期间占位、`delay` 内联与还原、`--ce-i` 批内下标、`show` 的 `display:none` 时序（含初始内联 `none` 恢复成块级）、`ifElse` 新旧并存、函数型插槽换内容、`data-ce-vt` 标记、`prefers-reduced-motion` 同步降级。
  - 销毁语义：离场子树里的嵌套子组件被冻结、同帧两批离场时 `destroyed()` 抛错被隔离、慢帧下 `-to` 切换等双 rAF、`CssTemplate → sheet` 缓存复用（`setDefaults` 与 `insertStyleSheet` 同一个 sheet）。
  - 列表与移动：keyed diff 的中段存活顺序与终态无残留、纯删除时离场项停在原位、删头部时存活项上移而离场项不动、两批离场并存后各自收敛、FLIP 移动逐帧不跳变且往返回到同一 top、多次迭代动画按实际动画时长结算、`--ce-i` 阶梯延迟与落定后清理。
  - 资源与样式：`source` 变空时 `load()` 立即返回而不挂到在飞请求、迟到响应不落地、`insertStyleSheet` 的实例隔离与同调用点去重、静态模板跨实例共享同一张 sheet、devtools 能查到动态静态 getter 的 sheet 与 scopes、销毁后 `insertStyleSheet` 返回 `null`、css 入参只认 `CssTemplate` 与 `CSSStyleSheet`（裸字符串静默忽略）。
  - `@resource` 视图语义：状态机 `idle → loading → ok → refreshing`（刷新期保留旧值）→ `error`（保留旧数据、按钮解除）、超时错误是 `RESOURCE_TIMEOUT` symbol 而非带文案的 `Error`、超时后再次成功会清空 `error`、换参 abort 旧请求且不闪 error、连续三次快速换参时迟到响应被丢弃而终态属于最后一次参数、空结果落定为 `ok`（不卡在上一轮数据）、`destroy` 后在飞资源回 `idle` 不复活、async loader 只有 `await` 之前同步段的读取成为依赖（之后的读取不重取、也不报错），显式 `source` 接管依赖。
  - `@resource` 继承与冲突：声明在基类、子类不重复声明时两种实例化顺序（子类先 / 父类先）父子都取得到数据且各自原型装得上访问器；资源名撞 DOM 内建属性（`title`）时跳过安装、告警一次、内建属性仍为 `string`、组件照常渲染。
  - 模板与配置回归：函数型插槽换内容时旧子树的静态嵌套组件被销毁、mutate 组合修饰符按记录去重且深层只进 `tree` 槽、`.char` 单注册的浅语义、`setDefaults` 组件默认 props 与外部属性优先级、空属性对 `Number` 回退默认值、`setup` 抛错后重连可完成初始化、首屏 `slotChange`、混合模板 attr 多插值与文本拆分计划、`watch` 的 `source` 实参、嵌套 `mutate.tree` 内外各派发一次、具名插槽 `slotChange` 只派发变动的那一槽。
  - 字段与配置：prop 沿继承链传递（含 `attribute:false` 的初值仍取自特性）、`model` 三路分派（父端流入 / 无人接本地兜底 / 接了但拒绝回写）、`@query` / `@queryAll` / `QueryCache.ONCE`、skipInjection 子类复用父视图且自有 `@watch` 生效、连续两层无自有 `@prop` 的子类仍保留父类 prop 表、`bind()` 按 `el.constructor` 查表、兄弟类共享 `PropOption` 时 type 推断不互相污染、跨文件基类与 mixin 工厂、`observedAttributes` 只收 `attribute:true` 的 prop。
  - model 与 watch：radio 组单选同步与切换取消旧项、checkbox 布尔往返；`@watch` 的 immediate / once / deep 语义（deep 只对引用变化做 JSON 比较，signal 模型下就地改嵌套字段观测不到）与子类继承父类 watch。
- 编译器侧约定检查（`F:\github\compelem-compiler` 的 `test/*.test.mjs`，`npm test` 跑 `node --test`，不依赖浏览器）：过渡选项告警码 `W-TRANSITION-OPT` / `W-TRANSITION-SPEC` 的正反例、`@resource` 字段撞保留成员报 `E-RESOURCE`、`@resource` 产物与报错全谱（删字段 + `__rl_<name>` 方法 + 实例显式传入、选项进静态表且 `loader` 不作为选项、`source` 搬成 `__rs_<name>` 并留布尔标记、产物里不出现 `get rows()` / `viewResource`；旧方法形态 / 选项对象包着 loader / 无参 / 三参 / 第二参非字面量 / loader 只写一个形参 / 引用式 loader / 私有字段 / 未知选项 / `source` 多形参 / 带初始值 / `static` / 撞 `CompElem` 或 `Object.prototype` 成员一律 `E-RESOURCE` 且提示点明改法）、`@click="\${this.on}"` 不误报 `E-EVENT-FN`、`when` 第三参三种写法可编译且 cases 分支拿到 `__subId`、`splitPlan` 切片与独立参考语义逐例一致（含三明治占位符与尾随数字粘连回归、`pre` / CR 实体回退、属性值粘连）、模板守卫（源码字面或实体解码构造出占位符前缀 `⟬Ċ` 都阻断）、裸 `@mutate` 报 `E-MUTATE-MODIFIER`、自定义构造器 prop 只出 `W-PROP-CUSTOM-CTOR` 提示且不阻断产物。
- `"sideEffects": false`：整包可按需 tree-shake。
- 运行时单实例检测：各入口在模块求值时通过 `Symbol.for('compelem.runtime.token')` 登记实例；宿主加载第二份 compelem（含同版本副本）时在控制台告警一次，指出调度器/注册表不共享并给出 dedupe 指引。`signal` 入口是共同汇点，检测随其加载，不依赖根入口。
- `CompiledStatic` 契约补 `resources` 字段：`@resource` 的静态选项表由编译器写入、`CompElem` 按表安装访问器，此前仅以 `any` 绕过类型检查。
- 子路径导出：新增 `compelem/signal`、`compelem/resource` 两个入口（`exports` 带 dev/prod 条件与 types 优先），根入口 `compelem` 保持兼容。构建改为双趟：根入口趟产出 `index.*` 与 dev UMD，子路径趟多入口产出并按 `chunks/` 切共享代码。两条子路径链全链 gz 实测：signal 2676 B / resource 3173 B，根入口体积不变。

### 修复

- 移除历史遗留的浏览器兼容分支，能力缺失一律直接失败而非静默降级：过渡时长结算不再有「`getAnimations` 不可用 → 解析 computed style + `transitionend` 计数」的旧路径（`transitionMsOf` / `whenTransitionEnds` 仍作为公开工具导出）；`nextFrame` 不再为缺失的 `requestAnimationFrame` 挂 `setTimeout` 回退；`prefersReducedMotion` 不再探测 `matchMedia`（只保留 SSR 的 `window` 守卫）；`@resize` / `@mutate` 不再为缺失的 `ResizeObserver` / `MutationObserver` 报错后静默跳过，`getResizeObserver` 的返回类型随之去掉 `undefined`。`trustedTypes` 与 `startViewTransition` 的探测保留——那是「API 可选」而非版本兼容，缺策略时按裸字符串写 `innerHTML` 是唯一正确行为。

- 发布物断言不再静默跳过：`dist-artifact` 在 `dist` 缺失时给出失败断言（此前 `describe.runIf` 会让体积/握手/devtools 三条守护整体跳过），故 `verify` / `prepack` 固定先 build 再跑测试；本地快速循环用 `npm run test:unit`（排除该文件，无产物也能跑）。
- 根入口体积阈值定为 90 KB（min 原始字节）：85 KiB 的设计线（87,040 B）已被实测 87,255 B 超过，容纳不了委托寄存、嵌套销毁、错误隔离等合法增长。阈值取 90 KB 留约 5.6% 余量；`dist-artifact` 注释与 `_对标审计_2026-12-05.md` §11.3/§11.4 同步该口径，上调须在 CHANGELOG 记录理由。
- 文档与 manifest 的 myfx 口径对齐：README / README_ZH / `llms.txt` 由 `^2.0.0-beta.4` 改为 `^2.0.0`（manifest 的 `^2.0.0` 不匹配 prerelease）。

- tree-shaking：把三处模块顶层副作用收进惰性初始化——`events/extends.ts` 的 `document.addEventListener` 三连与 `new ResizeObserver(...)`、`directives/Html.ts` 的 `document.createElement('template')`。此前它们让打包器认定整个事件/指令模块不可摇除，`sideEffects: false` 名存实亡。实测（vite build + minify，`myfx` external）：源码入口只引 `signal` 3.2 KB / 1.6 KB gz（修复前 6.9 KB），发布物同导入 52 KB / 18.3 KB gz。
- tree-shaking：11 个内置指令的 `directive(...)` 与 `TRANSITION_CSS` 加 `/*#__PURE__*/`，未被导入的指令可被摇除。
- `CORE_META_VERSION` 提到 `constants.ts` 单点，devtools 与握手共用。
- 事件入口自动 `batch`：`wrapControlFn`（debounce/throttle/once 最内层）、`dispatchDelegated` 整趟派发、`emitEvent` 都包在 `batch()` 里——handler 连写多个 state 只跑一轮 effect、只触发一次 `afterUpdate()`。此前一次点击的 N 次赋值会 flush N 轮，中间态还会被渲染出来。flush 仍同步，handler 返回时 DOM 已落定。
- 事件委托锚点改为 `eventRoot`（有 Shadow DOM 时取 `shadowRoot`）：此前锚在 `renderRoot`（仅第一个顶层元素），多根模板的第二根起退化为逐元素监听——既多挂监听器，`dispatchDelegated` 的「同节点多 handler 一轮 flush」也失效。**注意：子视图（forEach 行 / 插槽换代）在 `insertBefore` 之前 flush `bindList`，节点尚未进入渲染树，仍是逐元素监听**——由 `bindEvents` 的寄存队列解决（未入文档的条目先不注册，入文档后统一走委托）。`renderRoots` getter 在首屏构建期（`#renderRoots` 尚未赋值）返回 `[]` 而不是抛错。
- `styles` 指令串形式的声明解析：改为按**顶层** `;` 切分（跟踪括号深度与引号，`url(data:…;base64,…)`、`content: "a;b"` 不再被切断），并把 `!important` 从值里拆进 `important` 字段；类型放宽为 `StyleInput`（`string | Record<string, string|number|{value,important}> | Array<…>`），与实际运行时支持一致。
- `wText` 拿到普通对象时 DEV 提示一次（渲染仍为 `[object Object]`，与 Lit 一致）：此处只提示不改语义——对象转文本没有唯一正确解，交调用方决定。
- `installCompElemDevtools()` 移进 `process.env.DEV` 分支：prod 只保留一行 `__COMPELEM_ECOSYSTEM__.core = { version }` 握手，devtools 模块可被完整摇掉（`data-compelem` 标记、`computedKeys` 采样、`stampPage` 均不出现在 prod 产物中）。
- keyed diff 移动分组：同组现在要求**旧下标相邻且新下标也相邻**。只按旧下标相邻会把「旧序列相邻、新序列被不移动项隔开」的项链成一组（`a,b,c,d → c,b,d,a` 曾得到 `c,d,a,b`）；`diff.spec` 增加该序列回归用例。
- `@resource` 销毁后 `load()` 立即结算：此前会入队一个永不唤醒的等待者（effect 已退订）；`dispose()` 同时改为幂等，并用 `try/finally` 保证 cleanup 抛错时 abort、等待者与状态仍收尾。
- `@state x = this.p` 兼容分支恢复：当前编译器（0.30.0-beta.13）仍以 `states[].prop` 播种，运行时删除该分支会让播种值静默变成 `undefined`；`test/state-seed.test.ts` 锁定契约（待编译器改为 props 落定后的初始化语句再移除）。

- `writeModelProp` 同值早退：原生通道回写同值时不再重复 `emit`，消除同步自激循环。
- 函数值（图标工厂、`Template`、handler）不再被字符串化写进 DOM：属性通道（`@prop` 反射 `updateAttribute`、slot props 的 `#applySlotProps` 初值与 `_updateSlot` 更新两条路径、模板属性插值 `wAttr` / `wAttrT`）一律跳过，`icon="() => …"` 这类源码不再落到属性上；文本 / class / style 通道（`wText` / `wClass` / `wStyle`，共用 `t2s`）与 `cssVars` 宿主镜像改为渲染空串（`cssVars` 落 `initial`），整段函数源码不再出现在 text 节点或 `style` / `class` 里。所有通道命中函数时 DEV 报一次错（每个 node + 通道）。属性反射不摘旧特性——`string → function` 切换后旧值残留，移除会触发 `attributeChangedCallback` 回落默认值，反而把函数值冲掉。
- `setDefaults` 仅在显式传入 `css` 时重置全局样式；纯 props 调用不再清空已注册的全局样式（`css: []` 仍可显式清空）。
- 结构指令跨层陈旧闭包：`execEach` 执行后回写 `up.value = inst`（item 的 tmplGetter 取当轮回调）；REFRESH 分支与 `reconcileEach` 收敛后按 `__fx` 门控重跑子视图 effect——等值 cell 被信号去重不触发 effect，内联子模板（回调捕获外层行参）必须重跑换代；类级常量子模板只依赖 `cell.value`，不参与重跑，集合更新保持 O(changed)。`execCond` 的 `applyRefresh` 同门控。需配套同版本 `@compelem/compiler`（结构指令点改为无条件 exec）。
- `walkSplitText` 占位符判据收紧为 `PLACEHOLDER+数字`（与编译器 TOKEN_RE 同口径）：字面 `⟬Ċ⟭`（无数字）不再误消费下一条 splitPlan 条目。
- `when` 子模板解析失败的重复诊断删除（且原实现漏 DEV 门控、prod 也输出），统一归 `resolveSubTemplateMeta` 单点报告。
- `execEach/execCond/execDir` 的 `DirectiveInstance` 改必填，删除静默 `if (!inst) return`——编译产物保证指令点必带完整实例，缺失即版本错配，应响亮失败而非安静不响应。
- `@resource` loader 方法（`__rl_<key>`）缺失时抛指向 `@compelem/compiler` 的可读错误，取代 DEV 告警 + 静默 `undefined` 兜底。
- 修复 `@mutate.char` 单独注册永不触发：observe 的 `subtree` 此前只由 `.tree` 打开，而 characterData 变动发生在 Text 子节点上，观察元素自身不开 subtree 一条记录都收不到。现在 char 自动带 subtree，char 槽保持浅语义（只收直接文本子节点，与 attr/child 对齐）。
- mutate 单绑定约定配套：组合修饰符（`@mutate.tree.attr.child`）把同一 handler 登记进多个槽，派发**按记录去重**（每条记录对同一 handler 只调一次）；detail 新增 `deep` 字段（tree 槽也会收到深层 attr/child 记录，仅凭 type 无法区分浅/深），回调内按 `type + deep` 分支。静态模板同元素同事件名多条绑定由编译器 `E-EVENT-DUP` 阻断；运行期合并（回调并槽 + observe 选项并集）保留为动态 `@event('mutate.*')` / 外部 eventTarget 路径的兜底，DEV warn 提示。
- 运行期 console 文案统一英文事实态（signal effect 隔离日志、`@resource` 原型冲突、`getSubViewNodes` provenance）。

- `isMounted` 在 `__finalize()` 随 DOM 拆解清零：销毁后 `@query` 返回 `undefined`；`nextTick()` 回调也不再滞留——未挂载即被销毁时转进微任务，挂载时 flush 后清空队列。
- 静态事件修饰符恢复生效：编译产物中的无回调事件（如 `<form @submit.prevent>`、`@click.stop`）此前被整条跳过，现在按 `prevent` / `stop` 注册空处理器。
- 组件事件登记表改为「节点 → 处理器」的 `WeakMap`，挂在写回调的那个组件上：节点回收即释放，移除路径上不再需要显式清理。此前按宿主局部序号登记，插槽内容会拿宿主的号误删宿主自身子节点的绑定。
- 修正插槽内容换代后事件绑定不重建：`buildSubTemplateView` 构建末尾补 `bindEvents(ctx)`。此前只有首屏挂载末尾那次 flush，第二代起插槽内容的 `@close` 等绑定全部静默失效。
- 销毁链异常隔离：`beforeDestroyed()` 抛错不再跳过事件/effect/资源释放与 DOM 拆解；`__finalize()` 用 try/finally 保证引用与元素落定；批量移除（`DomUtil.clear` / `commitRemove` / `UpdatePoint.destroy`）逐个隔离，单个节点的用户钩子抛错不会让同批其余节点留在文档里。此前组件会停在「isDestroyed 为 true、仍响应且元素不消失」的僵尸态。
- `@query(selector, QueryCache.ONCE)` 现在只缓存首次**查到**的结果：空结果入表会让后续出现/替换的节点永远读不到。非 ONCE 不再写缓存（原本每次都会重查，写入只是让表强引用住已被替换的旧元素）。
- `emit()` 把 `target` 作为不可枚举属性挂到载荷：`arg.target` 读取不受影响，`JSON.stringify(arg)` 不再因组件实例的 `parent ↔ children` 更新树成环而抛 TypeError。

- 结构指令初值为 `undefined`、首个真值不生效：`buildArgs` 的「旧值」此前只靠 `ov === undefined ? args[0] : ov` 兜底，一旦首屏记录值是 `undefined`，`ifTrue` / `ifElse` / `when` / `show` / `html` 的第一次真实切换就被当成「与旧值相同」直接丢弃，此后永久不渲染。现在旧值按更新点自存（`up.__ov` / `up.__ovk`），首次更新回落到首屏 INIT 记录值（`up.__iv` / `up.__ivk`），最后才退回旧逻辑；建树时由 `render.ts` 的 `seedOldArg()` 播种。
- SVG 元素上的委托事件永不触发：派发层的 `el instanceof HTMLElement` 把 `SVGElement` 全部滤掉，而注册侧不区分命名空间。改为 `el instanceof Element`。
- `.once` 会在过滤阶段被提前摘除：`.once` 与键盘/鼠标键过滤组合时，监听在「按错键」的那一次就被消耗掉。现在 `once` 收进过滤之后的最内层（`wrapControlFn` 的 `filtered` 形参），委托预摘也只在无输入过滤时才发生。
- `styles` 指令把数值 `0` 当成空值：`parseValue` 的 `isEmpty` 判断让 `0` 既不写入新值、又被 diff 当成「本轮没有声明」而移除上一轮的值（`opacity: .5 → 0` 直接回弹成 `1`）。改判 `isNil(sv) || sv === ''`。
- `@event` 的 `targetFn` 返回 Promise 时不再静默失效：`bindEvents` 本就不 await，此前会拿到 `[object Promise]` 并在 `addEventListener` 上抛 TypeError。类型收窄为同步返回 `Element | Window`，运行期命中 thenable 时出可读报错并跳过该事件。
- `@resource` 的 `load()` 在事件回调里返回**上一个** promise：事件派发全程包在 `batch()` 里，`current` 要等本轮 flush 才换新，`await load()` 于是等到的是上一轮结算。改为 `waiters` 队列 + `flushWaiters()`，`load()` 每次返回本轮新建的 promise，各结算分支（成功 / 超时 / 失败 / 被取代 / abort）、idle 与 source 未就绪分支、`dispose()` 都结算它。
- keyed diff 在「新增 + 重排」同时发生时错序：移动一律在 add 之前执行，参照项若是本轮新增节点则 `refNode.after` 静默 no-op（`['a','b'] → ['x','b','a']` 终态读成 `['x','a','b']`）；而锚在「之后会移动的旧项」上的新增又会插在旧位置不跟着走（`['a','b','c'] → ['c','x','b','a','y']` 得到 `['c','y','b','a','x']`）。现在插入与移动合并成一条按**新下标升序**执行的操作队列，每个操作执行时参照项都已在最终位置；组的起始下标显式记录（原 `moveIndex` 记的是「当前下标 + 组长度」，不能当位置用）。
- 上述七条均补了浏览器回归用例：`test/browser/directives.spec.ts`（结构指令初值往返、`styles` 的 `0`）、`events.spec.ts`（SVG 委托、`.once` + 键盘过滤、`@event` 的 Promise 目标）、`resource-view.spec.ts`（`batch` 内 `await load()` 等本轮）、`diff.spec.ts`（新增 + 重排的四种顺序）。

### 过渡（transition）

- 新增 DOM 级过渡：结构指令（`ifTrue` / `ifElse` / `when` / `forEach`）可带 `{ enter, leave, move }`，`show` 可带 `{ transition }`，函数型插槽用 `<slot transition="…">`。
- 离场：`commitRemove` 支持延后摘除——先冻结订阅与子组件，动画结束后才移除并销毁。
- 入场：`insertSubView` / `reconcileEach` 新增入场钩子，首屏不播放；全批共用一次强制重排。
- 列表重排：`forEach` 的 `move` 实现 FLIP（读写分离），用 Web Animations API 播放（`fill: 'none'`，不写内联 `transform/transition`；新一次重排直接 `cancel()` 上一段动画）。字符串 spec 只表示启用（默认 200ms），不再映射预设名。
- 离场批处理：同帧内的多条离场共用一个 drain，**全批只强制一次重排**（批量删除 1000 项：15.2ms → 5.5ms）。
- enter/leave 合并为同一个运行时（`src/transition/core.ts`），共用队列、双 rAF 起跑与结束判定。
- 修正过渡结束判定：等**全部**过渡属性结束（`propCount`，而不是第一个 `transitionend`）、换到 `-to` **之后**才读 computed style、`delay` 计入超时预算、多根子视图逐元素计时、`duration: 0` 的入场不再挂类。
- 修正 `delay`：现在写进元素内联 `transition-delay` / `animation-delay`，**真的延后播放**；此前只加超时预算，视觉上没有任何延迟。落定时按写入前的基线恢复，`cancelEnter` 同步清理；`getAnimations` 路径的兜底超时不再重复叠加 `delay`（`effect.getTiming()` 已含）。
- 新增 `--ce-i`（`INDEX_VAR`）：过渡期间元素上带本批序号，结构指令按批内下标、`forEach` 按本批第几个（`prepareEnter` / `runLeave` / `commitRemove` 新增可选 `index` 参数）。配合 `transition-delay: calc(var(--ce-i, 0) * 70ms)` 即可做排队入场/离场，不需要 `nth-child`、也不需要知道总数。
- 修正插槽离场：按节点（`WeakSet`）而不是插槽名标记，多次换代重叠时各代只清自己的标记。
- 修正离场冻结覆盖面：新增 `quiesceSubComponents()`（遍历整棵离场子树并穿透 `shadowRoot`），`commitRemove` 与 `#updateSlot` 的离场分支统一走它。此前只冻结离场根节点上的组件，**shadow 内嵌套的子组件不被冻结**，离场动画期间其内部 `@state` / `@computed` / `@watch` / `@resource` 仍在改写这棵正在淡出的子树。
- 修正单批次异常隔离：`settle()` 内对取消器与 `finalize` 分别 try/catch，异常经 `showError` 透出。此前 `destroyed()` 等用户钩子抛错会中断 `drain` 的读阶段循环，同帧其余批次既已 `splice` 出队列又未进 `running`，**永久泄漏在文档里**（`data-ce-leaving` 与过渡类一并残留）；从动画 `finished` 的异步回调进入时还会变成 unhandled rejection。
- 修正 `withViewTransition`：`ready` / `updateCallbackDone` 的拒绝不再产生 unhandled rejection；`update` 抛错透传给调用方；并发调用按代次接管 `data-ce-vt`。
- 插槽：`#updateSlot` 的离场延后到动画之后，`#swapSlotNodes` 让路。
- `CompElem.destroy()` 拆为 `__quiesce()` + `__finalize()`；`isDestroyed` 在冻结后即为 true。
- `TRANSITION_CSS` 以 `css` 模板导出（`CssTemplate`，与 `?tmpl` 导入的样式同形），可直接放进静态 `css` getter 或 `setDefaults({ css: [...] })`；`setDefaults` 相应支持 `CssTemplate` 入参（转表复用同一张 sheet）。
- 新增导出：`withViewTransition`、`supportsViewTransition`、`installViewTransitionStyles`、`TRANSITION_CSS`、`VIEW_TRANSITION_CSS`，类型 `ViewTransitionOptions`、`TransitionSpec`、`MoveSpec`、`StructureTransitionOptions`。运行时内部符号（`runLeave`、`prepareEnter`、`cancelEnter`、`playMove`、`captureRects`、`whenTransitionEnds`、`transitionInfoOf`、`nextFrame`、`transitionOptsOf`、`stripViewKeyMarkers`、`normalizeSpec`）不进包根出口，只供框架内部与探针按 `./transition/*` 深路径引用。
- `show(v, { transition })` 简写：第二参是对象时按选项处理（不必再写 `undefined` 占位）。
- 修正列表重排的连续快速重排：`playMove` 改为**先 `cancel()` 上一段位移、再读新位置**。此前先读 rect（读到的是动画中间位置）后取消，旧动画的当前偏移被算进位移量，`fill:'none'` 取消后元素会先跳一下再动画到目标（实测单帧跳变 34～52px）。`captureRects` 保持不变——它读到的动画中间位置正是新动画要接上的起点；在那里也取消会让元素先跳回旧布局位，实测跳变更大（52～73px）。
- 修正 `nextFrame` 的超时兜底：兜底改为只按页面可见性触发（`visibilityState === 'hidden'`，另加 3s 上限），不再固定 100ms。此前在长帧 / 低端机上定时器会抢在第二帧 rAF 之前触发，`-from` 状态一次都没被绘制就换到 `-to`，过渡静默不播（表现为「瞬间切换」）。
- 修正 `drain` 的多根批次判定：起点从只看 `job.els[0].isConnected` 改为「有没有任一元素在文档里」，强制重排也改成取第一个仍在文档里的元素（对脱线元素读 `offsetHeight` 不产生布局）。
- 修正 `insertStyleSheet(CssTemplate)` 与静态 `css` getter 各自建表：统一走 `sheetOfCssTemplate()`，删除 `CssTemplateSheetMap`。此前同一份 `css` 模板会产生两张 sheet（双份内存 + 两处缓存），`devtools` 里的双表回查即其化石证据。
- 修正 `show()` 快速反转竞态：离场落定（`display:none`）改为按「显示代次」守卫，状态在动画期间翻转时旧落定作废——此前会把已重新打开的元素永久藏起来。
- 修正 `forEach` 的 move 判定未扣除删除偏移：比对「旧下标 vs 新下标」时只折算了新增（`edgeOffset`），纯删除会让其后所有存活项的旧下标整体后移，于是**整段存活项被误判为需要移动**。带 `leave` 时离场节点留在原位等动画，存活项却被挪到它前面 —— 删头部两项，看起来像删了尾部两项（离场节点出现在列表末尾）。现在按每个旧下标之前被删除的项数折算后再比对；纯删除/纯新增完全不再产生 move。
- 修正 `AFTER_BEGIN` 的锚点：从 `oldKeys[0]` 改为**第一个存活旧键**（首项新增的 fallback 同源）。带 `leave` 时 `oldKeys[0]` 往往正是本轮离场的节点，它仍在原位占着位置，把存活项插到它前面会把离场节点一路挤到列表后面（如 `a b c d e f` → `f b c d e`，离场节点 `a` 从 0 掉到末位）。
- 新增 `cancelEnter(nodes)`：取消进行中的入场（状态翻转时由 `show` 调用），避免入场类与离场类互相打架。
- 修正 `forEach` / `ifElse` 的声明文件缺过渡参数（此前运行时可用、TS 报 arity 错误）。
- 破坏性变更：无（不传过渡选项时行为与之前一致）。

### 审查项加固（P2 / P3）

响应式与生命周期：

- `signal`：取消订阅时一并清 `sub.lastOwner`（`linkInto` 的 `runId/lastOwner` 赋值移到 `unlink` 之后，避免被自己清掉）；`drainComputed` 逐节点 try/catch 隔离（单个 computed 抛错不再打断整轮），预算超限改为记 `overflow` 后 break、`finally` 只清残留队列并复位 `gen`，错误在 `finally` 之外抛；预算公式改为 `64 + min(computedCount, 1024) * 8`。新增 `SignalNode.dispose()`（`SubCell.dispose()` 摘上游并在 computed 时 `computedCount--`），已 dispose 的 computed 读缓存不再重算。
- `CompElem`：`#shadow` 复用已有 `shadowRoot`（`??` 而非每次都 `attachShadow`）；`__finalize()` 遍历 `__s` 逐个 `dispose()`（`@computed` 是 `signalComputed(fn.bind(this))`，上游 `links` 强引用订阅者，不释放会把实例钉在模块级 signal / context provider 上；普通 signal 的 `dispose` 是 no-op，无差别遍历即可，单个抛错不影响其余）；`__finalize()` 额外清 `__dirNodeMap` 与 `#slotViews`；视图 / setup effect 的 dispose 循环逐个 try/catch（单个 effect 的 cleanup 抛错不再让其余 effect 与资源漏收）；`attributeChangedCallback` 的 `'undefined' → null` 归一只对非 `String` prop 生效（`String` prop 可以合法持有字面量 `"undefined"`）。
- `utils`：`DomUtil.remove` 加同父守卫（`endNode.parentNode !== parent` 时只摘 `startNode`，不再顺着 `nextSibling` 删光后续兄弟）；`DomUtil.clear` 补注释说明「只销毁组件、不摘 DOM」；`convertValue` 抛错带 `{ cause }`；`freezeSubComponents` 逐个 try/catch。
- `helpers`：prop 反射不再 `trim`（`updateAttribute` 用 `String(val)`），前导/尾随空格属于值的一部分。
- `types`：`StateDefInternal` 收敛为 `StateOption`；运行时**保留** `stateDef.prop` 兼容分支——当前编译器（0.30.0-beta.13）产物仍以 `prop` 键播种 `@state x = this.p`，删掉会让播种值静默变成 `undefined`。待编译器改为 props 落定后的初始化语句后再移除，并由 `test/state-seed.test.ts` 锁定该契约。

事件：

- `events/extends.ts`：resize / mutate / outside 三个派发器对已脱离文档的登记做惰性清理（`unobserve` / `disconnect` / `splice`），派发逐个 handler try/catch，resize 派发改 `cbks.slice()` 快照（`once` 就地 `splice` 不再漏项），三个派发器外层各包一个 `batch()`。
- `events/event.ts`：键盘键名统一 `toLowerCase()` 并按 `key` 去重（`.Enter` 可匹配）；`debounce:/throttle:` 的毫秒参数改 `paramMs()` 解析（非法值 DEV warn 回落 100，显式 `0` 关闭）；新增 DEV 校验（鼠标 left/right/middle 同时写、非键盘事件上的键名过滤、组件事件上的 `prevent/stop/self`）各 warn 一次；`dispatchDelegated` 逐个 handler try/catch；修正 `wheel` 的「bubbles 恒为 false」错误注释。
- `decorators/event.ts`：父链遍历加 null 守卫，链尾不是 `CompElem` 时不再死循环。

指令与渲染：

- `html` 指令：属性转换改为**引号段原样跳过**（`title="Hello World Next"` 里的 `World` 不再被 kebab 化）+ SVG 驼峰属性白名单（`viewBox` 等不被改写）；非字符串入参不再 `html + ''`（number → `String`，其他 DEV 报错并渲染空串）；TAG 覆盖前与 TEXT 摘旧片段前逐节点 `DomUtil.clear()`。
- `styles` 指令：对象值做浅拷贝（不再就地改用户共享常量）；`KeyCache` 超 512 清空；`LENGTH_PROPS` 补 `flex-basis` / `border-spacing` / `column-width` 与逻辑属性。
- `bind` 指令：更新轮对「上一轮有、本轮消失」的键做差量移除（prop → `updateProps({k: undefined})`，attr → `wAttr(el, k, null)`）。
- `model` 指令：`select` 无匹配 option 时 `selectedIndex = -1`，不再保留旧选中。
- `when` 指令：删除按引用比对的 `CasesCacheMap`（命中率恒为 0 且强引用旧 cases）。
- `forEach`：`keyFn` 的 index 参数改用「已接受项数」，与 `insertSubView` 的已接受项序对齐（跳过 nil / 重复 key 时 cell 键不再错位）。
- `render/write.ts`：`wAttr` / `wAttrT` 走 `t2s(v)`（symbol 不再抛 TypeError，`wAttrT` 的 nullish 段不再写出 `"null"` / `"undefined"` 字面量）。
- `render/render.ts`：`itemKey` 改 `String(keyFn.call(...))`（symbol key 安全）；`insertSubView` 的非 key 路径改为「本次调用内累加根节点」，多根项与重新挂载都不再混入旧节点。
- `render/CssTemplate.ts`：`getCssText` 缓存判据改 `!== undefined`（空模板不再每次重算）；函数值插值渲染为空串。
- `directives/When.ts`、`Model.ts`、`Bind.ts`、`Styles.ts`、`Html.ts` 见上。

注册表与样式：

- `DefinitionTagMap` / `DefinitionComponentMap` 改为 `Object.create(null)`：`<constructor>` / `toString` / `__proto__` 这类标签名不再命中 `Object.prototype`（此前 `'__proto__' = x` 的赋值甚至不落表）。
- `html` 指令遇到未注册的类名标签改为**任何环境都报错**（此前仅 DEV 提示）：宿主 minify 改了类名后运行期无法反查标签，原样交给浏览器只会渲染成未知元素、页面上什么都不显示。
- `@csscope` 求值静态 getter 时显式 `call(target)`：getter 里的 `this` 不再因严格模式变成 `undefined`（返回 `[this.base, css\`\`]` 这类写法直接 TypeError）。新增 `CssScopeGetterMap` 登记被标注的 getter 名，devtools 只对登记的 getter 求值（此前会无差别调用类上所有静态 getter，触发用户 getter 的副作用）。
- `setDefaults`：非法键（不含连字符）DEV 告警而不是静默丢弃；注释写明 `css` 接受裸字符串而 `@csscope` 静态 getter 只认 `CssTemplate` / `CSSStyleSheet` 的口径差异。
- devtools 的 prod 分支只写 `{ version: CORE_META_VERSION }` 握手对象（不再引用整份 `CORE_META`，否则那些读取函数被钉进依赖图、devtools 模块摇不掉）。

过渡：

- `commitRemove` 与 `#updateSlot` 的离场分支先 `cancelEnter(nodes)`：同一元素上「入场未落定就被删 / 换内容」时两段 job 不再共用元素级状态（`DELAY_BASE` / `--ce-i` / `ACTIVE`），入场先落定的 cleanup 不会抽走离场刚写的内联 delay 与序号。
- `cssAnimationsOf` 排除 `iterations === Infinity` 的动画：元素自带的长驻动画（`animation: spin 1s infinite`）永远不结束，收进来会让每次过渡落定都卡在超时兜底上。
- 入场序号改为按**本批第几项**编号（`insertSubView` 逐项 `prepareEnter(roots, spec, i)`），多根项的各根共享同一序号；长列表一次性出现时不再按绝对位置算出数秒延迟。
- `transitionOptsOf` 只把「键集合完全落在 `enter/leave/move/duration/delay` 内」的普通对象当过渡选项：第三方自定义指令末尾的业务配置对象（同样有 `enter` 字段）不再被吞掉。
- `prefersReducedMotion()` 缓存 `matchMedia` 查询对象（实时读 `matches`，改系统设置仍立即生效）。
- `withViewTransition` / `createViewTransition` 捕获 `startViewTransition` 抛错时 DEV 留一条线索（降级行为不变）。

资源：

- `@resource` 创建期防重入：`immediate: true` 时 `createResource` 会在创建期间同步跑一次 loader，loader 读自己的 view（`self.rows.data`）会再进 `bindResource`，此前形成「每层新建一个资源」的无限递归（实测 300ms 内 900+ 次）。现在先在 map 里放 idle 空壳占位，创建完成后替换。
- track 模式下 loader 读自身 `data/status/error` 不再成为依赖（`untrackIfInTrackLoader`）：否则「取数 → 写 data → 重取」自激。
- `AbortController.abort()` 的调用全部容错（`safeAbort` / `dispose`）：用户挂在 signal 上的监听器抛错不再让超时结算跳过 `reject(RESOURCE_TIMEOUT)`，也不打断清理链。
- `createResource().dispose()` 后 `status` 回 `idle`（此前停在 `loading` / `refreshing`，读 `status` 会以为请求还在飞）。
- `releaseResources` 逐个 try/catch：一个资源收尾抛错不再让同组件其余资源（含在途请求）漏掉中止。

新增 / 调整的浏览器回归用例：`transition.spec.ts`（无限动画不拖住离场、入场未落定就删先取消入场）、`resource-view.spec.ts`（track loader 读自身 data 只取一次）、`registry.spec.ts`（注册表无原型、`@csscope` 的 `this` 绑定）。
