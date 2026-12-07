# compelem — AI 速查手册

> 本文件面向 AI 编码助手。内容依据 `src/` 源码逐条核实（对应 **v0.30.0-beta.17** working tree），**读取本文件即可获得完整公开 API，无需扫描包源码**。
> 信息不足时按文末「深入阅读」指引查阅，不要盲目 grep 整个包。

## 概览

- **compelem** v0.30.0-beta.17（MIT，作者 holyhigh2）：现代化、响应式、轻量的 WebComponent 开发库，基于 Class + 装饰器构建。
- TypeScript 编写；发布入口由 `package.json` `exports` 条件映射：`development` → `dist-dev/`，`production`/默认 → `dist/index.esm.js`，类型 `dist/index.d.ts`。产物 **ESM-only**（无 `main`、无 `require` 条件）：浏览器只认 ESM/UMD，Node 侧不再提供 CJS 入口。**`myfx` 是 peerDependency（`^2.0.0`），构建时作 external 处理、不打包进产物**——宿主工程必须自装，切勿假设 compelem 已内联它。配套编译插件 `@compelem/compiler` 同样把 `myfx` 声明为 peerDependency（源码 `codegen/template-dom.ts`、`codegen/attr-name.ts` 直接 `from 'myfx'` 导入），宿主工程也需自装。
- 使用前提：TypeScript 需开启 `experimentalDecorators: true`；**必须挂载编译插件 `@compelem/compiler`（`compelemCompiler()` Vite 插件，仓库 `F:\github\compelem-compiler`）**——`prop/state/computed/watch/emits/resource/debounced/throttled/onced` 的语义全部由编译期前移，运行时是 no-op 存根，约定违规仅由编译期报错；`tag/csscope/event/query` 的运行时实现是真身（见下文「装饰器」节）。
- 本仓库脚本：`npm run build`（= `build:prod` 压缩 + `build:dev` 未压缩，产物 `dist/` 与 `dist-dev/`）· `npm run typecheck`（tsc --noEmit）· `npm test`（vitest + happy-dom，跑 `test/**/*.test.ts`，零网络零浏览器；**含 `test/dist-artifact.test.ts`，故要求 `dist/` 已构建——缺产物是有意的失败断言**）· `npm run test:unit`（同上但排除 `dist-artifact`，是未 build 时唯一能跑的单测）· `npm run test:web`（Playwright + 本机 Chrome，跑 `test/browser/**/*.spec.ts`，真浏览器里的组件级用例）· `npm run verify`（= `typecheck → build → test → test:web`；**build 必须排在 test 之前**，产物断言依赖 `dist/`）· `npm run check:pkg`（`publint && attw && size-limit`，都在已构建的产物上跑）· `npm run dev:pages`（起 web test 的 :8817 dev server 并打开人工看板 `/pages/playground.html`；其他页面把 URL 换掉即可，`strictPort` 下端口被占会直接退出）。`npm pack` / `npm publish` 前由 `prepack` 自动跑 `typecheck + build + test`——**不含 `test:web`**（它按相对路径依赖兄弟仓 `compelem-compiler/dist`，发布机上不保证存在）；`dist*` 被 gitignore，不重建就可能把旧产物发出去。**仓库本身不装 `@compelem/compiler`**（它只是宿主侧 peer）——只有 web test 的 Vite 配置按**相对路径**引用兄弟仓库 `../compelem-compiler/dist/index.js`（需先在其内 build），不进依赖表。`dev/` demo 页已外移到 `F:\github\compelem-harness`（private 项目：`npm run dev` 起 :8818，`compelem` 与 `compelem/src` 两个说明符都精确别名指向 `../compelem/src/index.ts`——同一文件保证单运行期实例；`npm run dev:dist` 起 :8819，同一批页面，但两个别名都改指 `../compelem/dist/index.esm.js`，用于验证发布物。**必须锁步本地**：占位符等编译契约在发布版与 working tree 间不兼容，裸 `compelem` 落回 node_modules 旧发布版会静默失效）。⚠️ 仓库**当前没有 lint 门禁**：eslint 配置仍是 v9 之前的旧格式（`npm run lint` 会报 config migration 错误，该脚本已移除），静态把关只有 `typecheck`。⚠️ 宿主若挂了删除保护（如 WorkBuddy 的 safe-delete shim），`emptyOutDir` 批量清理 `dist` 会失败且**可能只删掉一半产物**；此时先 `cp -r dist ../dist-snapshot` 留快照，再用 `npx vite build --mode production --emptyOutDir false` 覆盖重建（`dist*` 被 gitignore，没有第二份拷贝）。
- 构建产物差异：prod 出 `index.esm.js`（terser 压缩、drop `debug/info/log`）；dev 额外产出 UMD `compelem.umd.js`（挂 `window.compelem`，myfx 全局名 `myff`）。两者都不再产出 CJS。
- 包元数据与 DCE：`"sideEffects": false`——整包可按需 tree-shake。`installCompElemDevtools()` 只在 `process.env.DEV` 分支内调用，prod 分支只留一行握手 `__COMPELEM_ECOSYSTEM__.core = { version: CORE_META_VERSION }`，devtools 模块整体可被摇掉（`data-compelem` / `DEVTOOLS_NO_HINT` / `computedKeys` / `stampPage` 在 prod 产物中零命中）。**注意** `CORE_META_VERSION` 在 `constants.ts`，devtools 与 `index.ts` 握手都读它，改版本号只改这一处。
- tree-shaking 的两条硬约束（**新增模块级代码时必须遵守**）：①**不准有模块顶层副作用**——`document.addEventListener`、`new ResizeObserver()`、`document.createElement()` 这类调用要收进惰性初始化函数（现有实现：`events/extends.ts` 的 `ensureOutsideListeners` / `getResizeObserver`、`directives/Html.ts` 的 `compiler ??= …`）；②**顶层工厂调用要挂 `/*#__PURE__*/`**——11 个内置指令的 `directive(...)`、`TRANSITION_CSS = /*#__PURE__*/ css\`…\`` 都靠它才可摇除。`test/treeshake.test.ts` 用 vite 打一个 `import { signal }` 的最小入口守着这两条（阈值 25 KB，实测约 4 KB）。
- 消费者侧实测形态与数字（2026-12-07 复核，vite 8 + oxc minify，`myfx` external）：产物**不是单文件 bundle**——根入口 + `chunks/esm/` 共享 chunk + 两个子路径导出（`compelem/signal|resource`）。两条子路径链 gzip 实测：signal 2674 B / resource 3199 B（真解耦，链只含 signal chunk）。根入口全量命名空间导入 = 83423 B / 29196 B gz。`test/dist-artifact.test.ts` 用「两条子路径链的 gz 预算 + 根入口 90 KB raw 阈值」守着退化；预算 = 上文全链实测 + 约 10%，chunk 切分演进后应下调预算到新实测值。过渡与事件能力从根入口引入。
- 单实例契约：全局调度器与模块级注册表按**模块实例**存在，宿主出现两份 compelem = 两个调度岛（batch/事件委托/组件注册互不相通）。`src/runtime-identity.ts` 的 `registerRuntime()` 用 `Symbol.for('compelem.runtime.token')` 检出第二份并告警一次；token 字符串在 dist/dist-dev/UMD 产物中必须保留（`dist-artifact.test.ts` 断言）。浏览器侧 `test/browser/dual-runtime.spec.ts` 守双副本检测：`runtime-identity.ts` 以 `?dup=1/2` 加载为两个真实模块实例，断言恰好一条告警与 `duplicates===1`。
- 验证手段：分两层。①仓库内 `npm test`（vitest + happy-dom，只覆盖**不依赖编译器**的纯逻辑：样式/class 解析、`t2s`、信号调度与 `batch`、provide/inject 解析、FACE、`@resource` 生命周期、`@state` 播种、运行时单实例登记、tree-shaking、`dist` 产物断言）；②仓库内 `npm run test:web`（Playwright + 本机 Chrome，用例在 `test/browser/*.spec.ts`，页面在 `test/browser/pages/*.html|ts`，宿主 `test/browser/vite.config.mts` 把 `compelem` / `compelem/src` 精确别名到本仓库 `src/index.ts` 并挂编译插件）。web test 覆盖**必须真浏览器**的组件级行为：`context.spec.ts` 守 provide/inject 的插槽 owner 语义与响应式更新，`events.spec.ts` 守「一次事件一轮 flush」与多根委托（委托用 CDP `DOMDebugger.getEventListeners` 验证监听挂在 shadowRoot 而非按钮上），`fnattr.spec.ts` 守函数值不落 DOM 的四条通道，`stale.spec.ts` / `upv.spec.ts` 守跨层子模板的数据刷新，`transition.spec.ts` 守过渡契约（enter/leave 类、`data-ce-leaving` 占位、`getAnimations` 真的有动画、`delay` 内联与还原、`--ce-i` 批内下标、show 的 display 时序、函数型插槽换内容、`data-ce-vt` 标记、`prefers-reduced-motion` 同步降级），`freeze.spec.ts` 守离场子树冻结 / 批次隔离 / 慢帧双 rAF / sheet 缓存复用，`teardown.spec.ts` 守 forEach/html/结构指令删除子树后子组件与更新点表不残留、组件销毁时释放自身 computed（上游信号不再触发重算），`slot.spec.ts` 守函数型插槽的 `assignedNodes` 分发与钩子登记，`diff.spec.ts` 守 keyed diff 的中段存活顺序 / 离场项原位 / 终态无残留 / 新增 + 重排的落位顺序，`directives.spec.ts` 守结构指令「初值 `undefined` → 首个真值」的往返与 `styles` 的数值 `0`，`leave.spec.ts` 守删头部时离场节点停在原位与两批离场并存，`flip.spec.ts` 守 FLIP 移动（逐帧 top 不跳变、往返回到同一 top），`iter.spec.ts` 守多次迭代动画的时长结算与 View Transition 接管/清理，`stagger.spec.ts` 守 `--ce-i` 阶梯延迟与落定后清理，`resource.spec.ts` 守「source 变空时 load() 不挂到在飞请求」，`resource-view.spec.ts` 守 `@resource` 的视图语义（状态机 idle→loading→ok→refreshing 保旧值→error 保旧数据、超时错误是 `RESOURCE_TIMEOUT` symbol、换参 abort 旧请求且不闪 error、连续换参的迟到响应被丢弃、空结果落定为 ok、销毁后资源回 idle、async loader 只把 await 之前同步段的读取算依赖），`resource-inherit.spec.ts` 守 `@resource` 声明在基类时两种实例化顺序都拿得到访问器、以及资源名撞 DOM 内建属性（`title`）时跳过安装并告警一次，`css.spec.ts` 守 insertStyleSheet 实例隔离 / 同调用点去重 / 静态共享 / devtools 声明查询 / 销毁后清理，`css-entry.spec.ts` 守 css 入参只认 CssTemplate 与 CSSStyleSheet、`trusted-types-csp.spec.ts` 守强制 TT 下「未放行 `compelem` 则首屏建树抛 TypeError、放行后正常」（三个 iframe 各带不同 `<meta>` CSP，页面 `pages/tt-demo.html` 可直接打开看对比）、`playground.spec.ts` 是**人工看板** `pages/playground.html` 的冒烟用例（看板只摆「断言看不见」的现役对比：离场占位脱流前后、FLIP 补位与交叉、`show` 的 display 时序、插槽样式作用域、closed + delegatesFocus、`ifElse` 换分支的并排横跳、函数型插槽换内容的高度塌陷、`emit-native` 的 bubbles/composed 边界、`@resource` refreshing 保旧值、`--ce-i` 阶梯；spec 只守探针读数与框架行为一致 + 零报错，防止看板腐烂）、`registry.spec.ts` 守注册表无原型（`constructor` / `toString` / `__proto__` 不被当成组件）与 `@csscope` 求值时 `this` 绑定到类，`round4.spec.ts` 守插槽换内容销毁旧子树、mutate 槽路由、组件默认 props、空属性转换、setup 抛错重试、首屏 slotChange、混合模板拆分、watch source 实参，`props.spec.ts` 守 prop 继承与 `attribute:false` 初值、`model` 三路分派（父端流入 / 无人接本地兜底 / 接了不回写）、`@query` 家族、skipInjection 子类、连续两层无自有 prop、`bind()` 查表、兄弟类 type 推断隔离、跨文件基类与 mixin、`observedAttributes`，`model-watch.spec.ts` 守 radio 组与 checkbox 的 model 往返、`@watch` 的 immediate / once / deep（deep 只对引用变化做 JSON 比较，就地改嵌套字段不触发）与子类继承。编译器侧的约定检查（过渡选项告警码、保留成员名、`when` 第三参、splitPlan 切片、模板守卫与 `E-MUTATE-MODIFIER` / `W-PROP-CUSTOM-CTOR`、`@resource` 产物与 `E-RESOURCE` 全谱）在 `F:\github\compelem-compiler` 的 `test/*.test.mjs`（`npm test` = `node --test`，不需要 vite/浏览器，`splitplan.test.mjs` 直接 import `src/utils/entities.ts` 依赖 Node 的类型擦除）。改动 `src/` 或编译器 dist 后需重启该 dev server（Vite 会缓存依赖预构建）。**过渡演示页仍在 harness**：`F:\github\compelem-harness\dev\transition.html`（源码 `transition-demo.ts`），走 `compelem/src` 精确别名直连本地源码、不必先 build；改过本库或编译器 dist 后，先在 harness 里 `rm -rf node_modules/.vite` 再起服务，避免依赖重新优化的瞬时假失败。
- 类型权威以 `src/index.ts`、`src/types.ts` 和本文件为准；`dist/*.d.ts` 仅作参考。

## 心智模型

1. 组件 = `CompElem` 子类 + `@tag("x-foo")` 注册 → HTML 中直接 `<x-foo>` 使用（或调 `defineComponents()` / `defineComponentsSubset(names[])` 注册）。
2. `render()` 返回 `h` 模板；返回 `null` 或不定义 = 无视图组件（不创建 Shadow DOM，仅支持 HOST/GLOBAL 样式）。**运行时没有 render 回退路径**——`__ce_static__.buildTemplate` 是视图唯一来源（见下「编译契约」）。
3. 数据流：`@prop`（外部传入、组件内只读）→ `@state`（内部可变）→ `@computed`（缓存 getter）→ `@watch`（监视）→ 模板自动响应。
4. 样式：`@csscope(...)` + 静态 getter + `css` 模板；动态样式走 `cssVars` getter（自动转 `--kebab-case` CSS 变量）。
5. `@prop/@state/@computed` 的定义表由编译器沿构造器原型链**浅替换合并**后写进每个类自己的 `__ce_static__`（子类重声明同名 key 整体替换父类选项对象，不逐字段深合并）；`@watch/@emits` 各有独立产物表。

## 模板系统

```ts
render(): Template | null {
  return h`<div @click="${this.onClick}" .value="${v}" ?disabled="${d}">...</div>`
}
```

| 表达式位置 | 类型 | 说明 |
|---|---|---|
| 特性值内 `attr="${...}"` | ATTR | 可内嵌多个插值 |
| 属性 `.value="${...}"` | PROP | 仅组件标签（`CompElem` 或 `<slot>`），传类型参数，单个插值 |
| 标签体内 `${...}` | TEXT | 文本/结构指令，可多个 |
| 组件标签体内 `${...}` | SLOT | 同 TEXT，但宿主必须是组件 |
| 标签上 `<div ${show(x)}>` | TAG | 指令直接挂在标签上 |

属性前缀：`@`=事件、`.`=组件 prop、`?`=toggle 类布尔特性。`*` 前缀（求值后才设置，支持 `:camel/:kebab/:snake` 格式转换，如 `*view-box:camel`）由**编译器**在 `codegen/template-dom.ts` 处理，运行时无此前缀概念。

其他：`key=${id}` 用于 `forEach` 项；`ref="${refObj}"` 配合 `createRef`（用于 DOM 被移出仍需访问的场景）。

## 装饰器（全部从包根导出）

`@prop` / `@state` / `@computed` / `@watch` / `@emits` / `@resource` / `@debounced` / `@throttled` / `@onced` 在运行时是 no-op 存根，语义全部由编译器前移。**例外**：`@tag`、`@csscope`、`@event`、`@query` / `@queryAll` 的运行时实现是真身——`@tag` 往 `DefinitionTagMap` / `DefinitionComponentMap` 登记（表为 `Object.create(null)`），`{ shadow }` 选项另登记进 `TagShadowOptionsMap`，`@csscope` 真的求值静态 getter 并把表塞进 `CssScopeCacheMap` / `CssScopeGetterMap`（求值时 `this` 绑定到类本身），`@event` 登记进事件表。

| 装饰器 | 签名 | 说明 |
|---|---|---|
| `@tag` | `(name: string, immediate?: boolean \| TagOptions)` | 注册组件标签名；`immediate=true`（或 `{immediate:true}`）立即 `customElements.define`，否则等 `defineComponents()`。`TagOptions.shadow` 传 `ShadowInit`（`mode` 可省，缺省 `open`；支持 `delegatesFocus` / `slotAssignment` / `serializable` / `clonable`），按构造器登记进 `TagShadowOptionsMap`（表为 `WeakMap`，与 `__ce_static__` 分开：装饰器与编译器产物写入时序不确定）。**只对 `buildTemplate` 分支生效**：`noView` 分支不建 shadow，选项被忽略并 DEV 提示一次（每个类一次，`ShadowOptWarned` 去重） |
| `@prop` | `(options?: PropOption)` 或无参 | 外部传入属性，组件内**不可直接赋值**。无默认值必须显式 `type`。不支持 3 参命令式形态 |
| `@state` | 无参或 `(options?: StateOption)` | 组件内部响应状态，仅组件内修改 |
| `@computed` | 用于**非静态 getter** | 缓存计算属性，依赖的 prop/state 变化才重算 |
| `@watch` | `(source: string \| string[], options?: WatchOptions)` | 监视 prop/state；handler `(nv, ov, source, subNv?, subOv?)` |
| `@query` / `@queryAll` | `@query(selector, cache?: QueryCache)` / `@queryAll(selector)` | ShadowDOM 内 CSS 查询，结果为响应式字段，访问器门控 `isMounted`（`mounted()` 前读到 `undefined`）；`QueryCache.ONCE` 仅查一次。`@queryAll` **没有** cache 参数 |
| `@csscope` | `(...scopes: Csscope[])` | 用于 **static getter**，返回 `css`\`\` / CSSStyleSheet / 数组 |
| `@event` | `(eventName: string, eventTarget?: (comp) => Element \| Window)` | 绑定非视图事件（window/document/自身元素），事件名支持修饰符；登记进 `DefinitionCompEventMap`（沿父类链继承）。**targetFn 必须同步返回**——`bindEvents` 不 await，返回 thenable 时 DEV 报可读错误并跳过该事件（旧签名曾允许 `Promise<HTMLElement>`，实际从未生效） |
| `@emits` | `(...names: string[])` | 声明组件事件（必须先声明才能 `emit`），支持通配 `'update:*'` |
| `@debounced` | `(wait: number, immediate = false)` | 方法防抖（编译期前移，同时保留原函数）；运行时无防抖 |
| `@throttled` | `(wait: number)` | 方法节流（编译期前移）；运行时无节流 |
| `@onced` | 无参（也支持 `@onced()`） | 方法只执行一次（编译期前移）；运行时无一次性 |
| `@resource` | `(loader: ResourceLoader<T>, options?: ResourceDecoratorOptions)` | 声明式异步资源。**装饰字段**（`rows!: ResourceView<Row[]>`），编译期删字段并把 loader 搬成 `__rl_<field>`，运行期由 `CompElem` 按 `__ce_static__.resources` 在原型上装同名 getter，读 `this.rows.data/.status/.error/.busy` 与 `.load()`。`loader` 形参是 `(self, signal)`：`self` 必须显式传（装饰器实参里 `this` 是 globalThis，TS7041），**只有同步段**的读取成为依赖（`await` 之后不算，且不报错）。选项 `{ timeout?, immediate?, track?, source? }`；`source` 给出时 `track` 自动关。字段不能带初始值、不能 `static`、不能私有、不能与其它装饰器同用、不能与 `CompElem` 原型链成员同名（均报 `E-RESOURCE`） |

选项类型（均已导出，权威定义在 `src/types.ts`）：

- `PropOption`: `{ type?, required?, model?, attribute?(默认 true), shallow?, hasChanged?(nv, ov, chain, subNv, subOv), converter?(stringValue => any), isValid?(value, props?) }`
  - `model: true` → 赋值走 `writeModelProp`（`events/event.ts`，包根导出）按宿主三路分派：①父端接了 `update:xxx`（父组件的 `_subComponentEventMap` 里该节点有记录）⇒ 只 emit 不写本地；②没人接 ⇒ 本地兜底；③没人接但有 `emit-native` 特性 ⇒ 本地兜底 + 发原生 CustomEvent。同值（`Object.is`）直接跳过，防原生监听回写自激。判据是「有没有人注册监听」而非「有没有父组件」
- `StateOption`: `{ shallow?, hasChanged?(...) }`。**`{prop: 'x'}` 已废弃**——用初始化器播种：`@state page = this.pageSize`（播种发生在 props 落定之后）；写 `@state({prop})` 会被编译期报 `E-STATE-ARG`。`options` 里也不支持 `type` / `defaultValue`（`E-FIELD-ARG`）
- `WatchOptions`: `{ immediate?, deep?, once? }`
- `Csscope`: `INNER`('inner' 组件内/shadowDOM) | `HOST`('host' 宿主) | `GLOBAL`('global' document)

低层扩展：自定义指令用 `directive(fn, scopes: EnterPointType[])`（`EnterPointType`: `TEXT/SLOT/TAG`），executor 第 4 参 meta 为 `{ pointType?, renderComponent?, slotComponent?, varChain?, attrName?, up?: UpdatePoint }`。

## 内置指令（11 个，普通函数调用，返回值插入模板；括号内为允许的插入位置）

| 指令 | 位置 | 签名 | 说明 |
|---|---|---|---|
| `bind` | TAG | `(obj: Record<string, any>)` | 组件标签自动区分 prop/attr |
| `show` | TAG | `(visible: boolean, cbk?: ((el, visible) => void) \| ShowOptions, opts?: ShowOptions)` | 基于 display 切换；带 `transition` 时改为「淡出结束后再 display:none」。第二参可直接传选项（`show(v, { transition: 'fade' })`），内部按 `typeof` 区分回调与选项。**回调时序不对称**：显示时同步调用 `cb(el, true)`；隐藏时等离场落定、`display:none` 之后才调用 `cb(el, false)` |
| `model` | TAG | `(value: any, updateProp = 'value', modelProp?: string)` | 双向绑定；监听 `update:xxx`，input/textarea/select/checkbox 自动适配。**仅支持静态路径** |
| `classes` | TAG | `(cls: Record<string, boolean\|string> \| string[] \| string)` | 可与静态 class 混写 |
| `styles` | TAG | `(style: StyleInput)`（`string \| Record<string, string\|number\|{value, important}> \| Array<...>`） | 可与静态 style 混写；串形式按**顶层** `;` 切分（括号/引号内的分号不切，`url(data:…;base64,…)` 安全），`!important` 拆进 `important`。数值 `0` 是**有效值**（`parseValue` 判 `isNil(v) \|\| v === ''`，不是 `isEmpty`）——否则 `0` 既写不进去，又会被 diff 当成「本轮没声明」而移除上一轮的值 |
| `forEach` | TEXT/SLOT | `(value: any[] \| Record, keyFn: KeyFn, tmpl: TplFn, opts?: StructureTransitionOptions)` | keyed diff；**key 重复/nil 时该项被跳过并 showError**（nil 仅 DEV 下报）；`opts.enter/leave` 走过渡。落位规则见下「keyed diff 的落位顺序」 |
| `ifTrue` | TEXT/SLOT | `(cond: boolean, tplFn: TplFn, opts?: StructureTransitionOptions)` | 条件渲染；`opts.enter/leave` 走过渡 |
| `ifElse` | TEXT/SLOT | `(cond: boolean, ifTmpl: TplFn, elseTmpl: TplFn, opts?: StructureTransitionOptions)` | 二分支；切换时旧分支走 leave、新分支走 enter，短暂并存 |
| `when` | TEXT/SLOT | `(value: string \| number, cases: Array<[(v)=>boolean, TplFn]> \| Record<key, TplFn>, opts?: StructureTransitionOptions)` | switch 模式时 `'default'` 是关键字 key；分支切换走 leave/enter，`opts` 可写字面量 |
| `slot` | SLOT | `(cbk: TplFn, slotName?: string)` | 函数型插槽，见下「插槽与 provenance」 |
| `html` | TAG/TEXT/SLOT | `(htmlStr?: string)` | 插入原始 HTML；同文件模块级 `const` 字符串可被编译器折进建树序列（零运行期开销），否则走运行期 `convertHTML` |

**没有 `transition` 指令 / `<transition>` 伪标签**。过渡走「结构指令末尾实参 + 类契约」，见下节。

**keyed diff 的落位顺序**（`reconcileEach`）：先按新序列算出 `adds`（新项 + 参照 key）与 `moveQueue`（需移动的分组，每组带**组内首项的新下标**），然后把「插入」与「移动」合并成一条按新下标**升序**执行的操作队列。这条顺序是契约，不能退回「先全部 add、再统一 move」：① 参照项是本轮新增节点时，移动在 add 之前执行，`refNode.after` 会静默 no-op（`['a','b'] → ['x','b','a']` 终态变 `['x','a','b']`）；② 锚在「之后会移动的旧项」上的新增，插在旧位置不跟着走（`['a','b','c'] → ['c','x','b','a','y']` 得到 `['c','y','b','a','x']`）。升序保证「每个操作执行时参照项已在最终位置」，链式组（整体反转）因此不需要按组长度排序或提前修剪末项。`moveIndex` 字段是组起始下标（旧实现写入的是「当前下标 + 组长度」，不能当位置用）。

## 过渡（`src/transition/`）

DOM 级过渡，不是组件包装器。四个收口点：**入口** = `insertSubView`（`render.ts`）/ `reconcileEach` 的 add 分支 / `#swapSlotNodes`；**出口** = `commitRemove`（结构指令删除的唯一汇集点）+ `#updateSlot` 的 `onCleanup`；**移动** = `reconcileEach` 的 FLIP（`captureRects` 在变更前读、`playMove` 在 `writeCells` 之后播）；**插槽** = `<slot transition="fade">`。

`src/transition/core.ts` 是 enter/leave 共用的唯一运行时（`leave.ts` / `enter.ts` 只是再导出）：同一队列、双 rAF 起跑、写阶段换类 → 一次强制重排 → 读阶段逐元素取实际创建的动画。

```ts
${ifTrue(this.open, () => h`<dl>…</dl>`, { enter: 'slide-up', leave: 'fade' })}
${ifElse(cond, tplA, tplB, { enter: 'fade', leave: 'fade' })}          // 切换时新旧并存
${forEach(rows, r => r.id, r => h`<li>…</li>`, { enter: 'fade', leave: 'fade', move: 'slide' })}
<p ${show(this.on, { transition: 'fade' })}>…</p>
<slot transition="fade" name="body"></slot>                                // 子组件模板里声明
```

| 能力 | 说明 |
|---|---|
| 类契约 | `ce-{name}-enter-from/-active/-to`、`ce-{name}-leave-from/-active/-to`；`name` 缺省时前缀为 `ce`。预设样式见 `TRANSITION_CSS`（`css` 模板） |
| 样式注入 | **不自动注入**：结构指令的 DOM 在 shadow root 内，document 层样式无效。两条路：① `setDefaults({ css: [TRANSITION_CSS] })`（全局进每个组件 shadow）；② 组件静态 `css` getter 里 `return [style, TRANSITION_CSS]`（**必须排在末尾**，否则被同特异性的组件 transition 覆盖） |
| css getter 入参 | 静态 `css` getter 与 `insertStyleSheet()` 只认 `CssTemplate` 与 `CSSStyleSheet`：CSS 文件用 `?tmpl` 导入（需安装 `vite-plugin-compelem-css` 插件，转成**无插值** `CssTemplate`），或 `?inline` 取字符串后 `setDefaults({ css: [str] })`（`setDefaults` 接受裸字符串，内部经 `createSheet`）。**constructable stylesheets 是硬前提**：`@csscope` 在类定义时就要建表，Safari < 16.4 / Firefox < 101 在 `new CSSStyleSheet()` 处抛 `Illegal constructor`，框架不做 `<style>` 回退 |
| 离场顺序 | `UpdatePoint.freeze()` / `freezeSubComponents()` 冻结订阅（后者遍历整棵离场子树并穿透 shadowRoot，含嵌套子组件）→ 摘 `__c-*` key 标记 → 类动画 → `finalize` 才 `remove` + `destroy` |
| 首屏 | `appear` 恒关闭：`buildStaticView` 期间置 `component.__firstBuild`，`insertSubView` / `show` 据此跳过入场 |
| 时长判定 | 起跑用**双 rAF**（起始帧先绘制，否则过渡不触发）；换到 `-to` 并强制重排后，用 `el.getAnimations()` 只挑**实际创建**的 `CSSTransition`/`CSSAnimation`，逐条等 `finished` 全部结束。数量天然精确：`transition: all` 不会把多属性算成 1 个、属性值未变化时不产生动画对象，因此也不会空等超时。没有动画对象时立即落定（显式 `duration` 仍按它计时，保持「声明了动画就等」的语义）。元素逐个计时，多根子视图不会被首个元素截断。**`getAnimations` 是硬前提**：旧「解析 computed style + `transitionend` 计数」的回退已删除 |
| `delay` | 写进元素内联 `transition-delay` / `animation-delay`，**真的延后播放**（不是只加超时预算）。内联长属性优先级高于使用者的 `.ce-*-active` 规则（含其中的 `transition` 简写），所以传了就会覆盖 CSS 自带的 delay；`cleanup` 与 `cancelEnter` 按写入前的基线恢复，不残留。`startClasses` 在插入前/离场前写，落定前一直有效 |
| 超时预算 | `getAnimations` 路径用 `totalMsOf(anims)`，**不再叠加** `job.delay` —— `effect.getTiming()` 里已经含它，重复加会变成 `duration + 2×delay` 的兜底。显式 `duration` 且无动画对象时才用 `duration + delay` 计时 |
| `--ce-i` | 过渡期间写在元素上的序号（`INDEX_VAR`），`cleanup` / `cancelEnter` 时移除。结构指令按**批内下标**（`ifTrue` 多根 = 0/1/2，同一项的多根**共享**该序号）；`forEach` 逐项插入/删除、每项各成一批，下标推不出来，由 `adds.forEach((add, addIndex))` 与 `delKeysArr.forEach((k, delIndex))` 传**本批第几个**，首屏多根项同样走逐项 `prepareEnter(roots, spec, i)`。取列表绝对位置会让「长列表追加一项」算出几秒延迟。使用者 `transition-delay: calc(var(--ce-i, 0) * 70ms)`；传了 `delay` 时内联值覆盖它 |
| 无限动画 | `cssAnimationsOf` 跳过 `iterations === Infinity` 的动画：元素上的长驻动画（`animation: spin 1s infinite`）永远不结束，收进来会让每次过渡落定都卡在超时兜底 |
| 入场被中断 | 结构指令删除 / `#updateSlot` 换内容前统一 `cancelEnter(nodes)`：同一元素上「入场未落定就被删」时两段 job 不再共用元素级状态（`DELAY_BASE` / `--ce-i` / `ACTIVE`），入场先落定的 `cleanup` 不会抽走离场刚写的内联 delay 与序号 |
| 零时长 | `duration: 0` / `prefers-reduced-motion: reduce` 时 enter 不挂类、leave 同步 finalize（`delay` 一并忽略，不写内联） |
| 动效偏好 | `prefers-reduced-motion: reduce` 时全部退化为同步路径（`prefersReducedMotion()`） |
| `when` 的 opts | `when(value, cases, opts?)` 的第三参可直接写对象字面量：`TEMPLATE_ARG_INDEX` 里 `when: [1]`，只有第 2 参是模板位（cases 由 `collectWhenCases` 逐个展开分支），第 3 参归调用方作用域。运行时 `execCond` 的 REPLACE 与 `ifElse` 走同一条 `replaceSubView` + `optsOf`（`transitionOptsOf` 从实参尾部嗅探带 `enter`/`leave` 的对象）。cases 本身仍必须是字面量对象/数组 |
| 状态翻转 | `show()` 按「显示代次」守卫离场落定：动画期间再次切换会取消上一次离场/入场（`ActiveLeave` + `cancelEnter`），旧落定作废 |
| 中断 | 离场期间同 key 重插会并存，动画结束后收敛；`runLeave` 返回取消器 |
| 离场标记 | 离场节点带 `data-ce-leaving`（`@query`/`@queryAll` 仍能查到，业务侧需自行过滤） |
| 列表 move | `reconcileEach` 的 FLIP：变更前批量读一次 rect（读到的是**含动画位移**的屏幕位置，即新动画要接上的起点）；变更后 `playMove` 先 `cancel()` 上一段动画、再批量读新位置与基础 transform，然后用 **WAAPI**（`fill: 'none'`）从反向位移归零。取消必须在读 rect 之前：带旧动画读数会把旧动画的当前偏移算进位移量，连续重排时元素会先跳一下再走；取消与重新起动画在同一次任务内完成，中间不产生绘制。不写内联 `transform/transition`，结束/取消自动还原。只测元素根（文本节点无盒子）。字符串 spec 只表示启用（默认 200ms `cubic-bezier(.4,0,.2,1)`，与预设同一曲线），不再映射预设名 |
| 离场占位（最容易当成 bug） | 离场节点在落定前**仍在原位占位**（只改 opacity）。三种表现：列表删除时剩余项在落定瞬间跳一下；`ifElse` / `when` 换分支时新旧节点在 flex 容器里**并排**，落定后整体横跳（实测错开 67px）；函数型插槽换内容时新旧是**块级堆叠**，落定后高度从 90px 塌回 58px、新内容纵向跳 36px。三种观感都是「闪一下」。修法是使用者给离场项脱流：容器 `position:relative` + `[data-ce-leaving]{position:absolute;left:0;top:0}`。用属性选择器而非 `-leave-active`，不依赖 prefix 且覆盖 leave 全阶段。插槽场景下脱流的绝对定位基准是**宿主元素**，偏移要算上插槽容器自身的 border + padding，否则落定瞬间仍有 1~8px 微跳。Vue 的 `<TransitionGroup>` 同样要求，框架不强制 |
| 交叉的「不明显」 | 两头都停在原位时，两段不同文字会叠成虚影（旧 24% + 新 76% 实测），看起来是「颜色变了」而不是「换了一个」。要方向感得自定义预设给位移：`enter-from{transform:translateX(16px)}` + `leave-to{transform:translateX(-16px)}`，配合上面的脱流 |
| 插槽过渡 | 子组件模板写 `<slot transition="fade" name="x">`（**静态属性**），父组件用**函数型插槽** `slot(cbk, name)` 换内容时旧内容离场、新内容入场。直接往组件里塞 light DOM 子节点走的是父组件自己的结构指令，不经过这条路径。实现上 `#updateSlot` 的 effect `onCleanup` 改为「冻结 + 按节点标记 `#leavingNodes`（WeakSet）+ 延后收尾」，`#swapSlotNodes` 见到任一旧节点在标记里就跳过摘除，多代重叠时各代只清自己的标记。组件销毁（`isDestroyed`）时退回同步拆除 |
| 插槽样式作用域 | slotted 内容在**宿主元素的 light DOM**：`.ce-*` 规则与脱流规则都要写在 document 或父组件 shadow root，写在子组件 shadow root 里对插槽内容无效 |
| 未覆盖 | `destroy()` 整体销毁（不等动画） |
| 覆盖边界 | 结构指令只覆盖「节点增删」。**同一节点的状态切换**（`is-collapsed + max-height`、`display` 直切、`transform` 位移）不在覆盖范围内——那类由组件自己的 CSS transition 负责。判断某处能不能用：看该处是不是 `ifTrue`/`ifElse`/`when`/`forEach`/`slot` 产出的节点增删 |

包根导出：`withViewTransition(update, opts?)`（原生 View Transitions，`opts.name` 选 `fade/slide-up/slide-down/scale`，自动注入 `VIEW_TRANSITION_CSS`）、`createViewTransition(opts?)` + 类型 `ViewTransitionHandle`（分段式，`started` / `commit()` / `finished`；路由这类「更新时机不在自己手上」的场景用）、`supportsViewTransition()`、`installViewTransitionStyles()`、`transitionMsOf(el)`、`whenTransitionEnds(el, ms, done, prop?)`、`TRANSITION_CSS`、`VIEW_TRANSITION_CSS`，以及类型 `ViewTransitionOptions`（`TransitionSpec` / `MoveSpec` / `StructureTransitionOptions` 由 `./types` 提供）。后两个函数是**公开**工具而非内部符号：`compelem-ui` 的 `Drawer` / `Overlay` / `Tooltip` / `LoopList` 从包根引用它们做「等自己的 CSS transition 结束」的判定，不能收。其余运行时符号（`prepareEnter` / `cancelEnter` / `runLeave` / `captureRects` / `playMove` / `transitionInfoOf` / `stripViewKeyMarkers` / `transitionOptsOf` / `nextFrame` / `normalizeSpec`）**不进包根出口**——`src/transition/index.ts` 仍是内部 barrel，框架与 harness 探针按深路径引用。

`withViewTransition` 的 `update` 必须**同步**改状态（内部随后调 `flushSync()`），否则快照停在旧 DOM；`finished` / `ready` 在过渡被 skip 时 reject，已统一收敛为成功；`update` 自身抛出的异常会透传给调用方。同一文档后发起的调用接管 `data-ce-vt` 标记，先前调用的收尾不会误清。`createViewTransition()` 的 `finished` 额外与 `ready` 的拒绝赛跑：update 回调的 promise 一直 pending（没 `commit`）时，Chrome 连 `skipTransition()` 都不结算原生 `finished`，不兜住就会挂住调用方并漏掉 `data-ce-vt` 清理。

## 渲染 / 响应式原语

- `h(strings, ...vars): Template` — HTML 模板标签函数（`render/render.ts`）
- `css(strings, ...vars): CssTemplate` — CSS 模板。**无插值**：按 strings 缓存共享（`CssTemplateCacheMap`），`sheetOfCssTemplate` 建共享表；**含插值**：每次调用返回携带当前 vars 的新实例（不缓存，否则首次插值被固化），`sheetOfCssTemplate` 建独占表。`CssTemplate.dynamic` 标识是否含插值
- `createRef<T extends Node>(): RefObject<T>` — `{ current?: T }`
- `createResource<T>(loader, source?, opts?): Resource<T>` — 命令式异步资源，`@resource` 的底层（`src/resource.ts`）。5 态 `idle / loading / refreshing / ok / error`；`load()` 是**首拉与刷新同一个入口**（`immediate:false` 靠它转正），返回**本轮**结算 promise、**不 reject**（结果读 `data`、失败读 `error`）；换参时 abort 旧请求 + `seq` 丢弃迟到响应；`refreshing` 期保留旧值但**那个值属于上一次成功的参数**。返回值不能用「读 `current` 信号」实现：事件派发全程包 `batch()`，handler 里读到的仍是上一轮的 promise，`await load()` 会等到上一轮结算。实现是 `waiters` 队列——`load()` 每次新建 promise 并登记，成功 / 超时 / 失败 / 被取代 / abort、idle 与 source 未就绪分支、`dispose()` 都 `flushWaiters()`。超时的 `error` 是 `RESOURCE_TIMEOUT`（symbol，框架不写文案）。`opts`: `{ timeout?(不设=不限时), track?, immediate? }`。`track` 模式（`@resource` 未给 `source` 时的默认）把 loader 同步段上的读取当依赖，但**读自己的 `data/status/error` 不算依赖**（`untrackIfInTrackLoader`，否则「取数 → 写 data → 重取」自激）；`dispose()` 后 `status` 回 `idle`，abort 的调用一律容错（用户挂在 signal 上的监听器抛错不会让超时跳过 `reject(RESOURCE_TIMEOUT)`）。`@resource` 的视图成员：`data / status / error / busy / load()`，`busy = loading || refreshing`（**不是** `status === 'loading'`）
- 信号原语（`src/signal.ts`，包根导出）：`signal(initial)` · `computed(fn)`（包根导出名为 `signalComputed`，避免与装饰器 `@computed` 撞名）· `effect(fn, opts?: { asChild?: boolean })` → `EffectNode`（`node.run()` 手动重跑、`node.dispose()`、`node.disposed`）· `node.dispose?.()`（`SubCell` 内部新增：摘上游并在 computed 时减 `computedCount`，已 dispose 的 computed 读缓存不重算；普通 signal 是 no-op）· `batch(fn)` · `onCleanup(fn)` · `flushSync()` · `untrack(fn)` · `onEffectError(cb: (err, effect?) => void)`（登记 effect 运行期异常的全局处理器；异常被隔离不中断本轮其余 effect，未登记任何处理器时 `console.error` 兜底）。**订阅方向是「上游强引用下游」**（源节点的 `links` 里存 `link.sub = 订阅者`），所以「长命源 ← 短命订阅者」必须显式 `dispose`，否则订阅者的闭包（乃至整个组件实例）被源永久钉住。组件侧已自动兜底：`__finalize()` 遍历 `this.__s` 调 `dispose()`，`@computed` 不需要用户手工释放；只有框架外自建、且生命周期短于其上游的 `signalComputed` 节点才需自己调
- `defineComponents()` — 注册所有 `@tag`（非 immediate）组件；`defineComponentsSubset(names: string[])` — 按需注册子集（宿主只用少部分组件时省启动开销）
- `writeModelProp(key, v, comp)` / `hasEmitListener(comp, node, evName)` / `hasModelListener(key, comp)` — model 三路分派原语（编译注入的 prop setter 直调；同值早退）
- `slotOriginOf(fn): SlotOrigin \| undefined` / `type SlotOrigin { owner, subId, fx?, bv? }` — 插槽钩子出处查询（见下）
- **DevTools**：`src/devtools.ts` 在模块加载期自动 `installCompElemDevtools()`——零公开 API 面，挂 `globalThis`、给 `documentElement` 打 `data-compelem` 标记；DEV 下扩展未安装时 `notifyDevtoolsMissing()` 出提示（可用 `__COMPELEM_DEVTOOLS_NO_HINT__` 关闭）

内部导出（面向框架/编译产物，业务代码勿直接使用）：`render/render.ts` 的 `buildStaticView`/`renderTemplate`/`convertTemplateMeta`/`buildSubTemplateView`/`resolveSubTemplateMeta` 等；`render/walk.ts` 的 `walkSplitText`（innerHTML 快路径的文本拆分**机械执行器**：分段/trim/空段丢弃语义全在编译期算成 `splitPlan` 偏移量计划，经 `CompElem._ceWalkSplit(f, nodes, plan)` 三参转发——签名是编译器契约，两侧必须同步改。**双向版本守卫**：产物侧在 walk 前校验 `this._ceWalkSplit.length === 3`，旧运行时两参方法会静默忽略 plan，不匹配即抛可读错误；运行时侧对 plan 缺失/条目缺失抛错、DEV 下断言计划被完全消费。元数即契约版本，无额外标记字段。**占位符 token 自 beta.13 起为三明治形 `⟬ĊN⟭`**（`constants.ts` 的 `PLACEHOLDER_OPEN`/`PLACEHOLDER_CLOSE`，旧形 `⟬Ċ⟭N` 会被尾随字面数字粘连索引）；元数守卫探测不到格式错配（签名相同、正则不命中 → 静默不拆分），编译器与运行期必须锁步同版本）；`render/write.ts` 的 `wText/wAttr/wAttrT/wToggleProp/wProp/wCssVars/t2s`（编译产物直调的 DOM 写入器；`wClass/wStyle/wShow` 仍导出但编译器已不再 emit，属 legacy）；`directive/index.ts` 的 `execEach/execCond/execDir` 与 `directive()`；`utils.ts` 的 `showError/showTagError/_queryGet/_observedAttrs/convertValue/getCssVarKey/memo` 等；`helpers.ts` 的 `CssHelper/CompElemHelper`；`utils.ts` 的 `applyClassDiff/applyStyleDiff`（class/style diff 写入门，Bind 与 Classes/Styles 共用）；`config.ts` 的 `getBaseSheets/getDefaultCss/getDefaultComponentProps`。CompElem 实例另有编译产物调用的 `_bindSlot/_updateSlot/_regViewEffect/_ceWalkSplit` 等。

### 指令点的运行期分派（三入口，`directive/index.ts`）

| 入口 | 覆盖指令 | 处理哪些 tag |
|---|---|---|
| `execEach` | `forEach` | `UPDATE`（keyed diff）/ `REFRESH` / `REMOVE` |
| `execCond` | `ifTrue`/`ifElse`/`when` | `REFRESH` / `REMOVE` / `REPLACE` |
| `execDir` | `slot()` + TAG 位指令 + 第三方自定义指令 | `REFRESH` / `REMOVE` / `REPLACE` |

`DirectiveUpdateTag` 枚举：`NONE / REFRESH / REMOVE / REPLACE / UPDATE（forEach 独占）/ INIT（首次渲染）`。

## CompElem 内置成员（`src/CompElem.ts`）

只读 getter：`cid` · `attrs` · `props` · `renderRoot` / `renderRoots`（WeakRef 快照；`renderRoot` 只是**第一个**顶层元素，`#renderRoots` 未赋值前返回 `[]`）· `eventRoot`（事件委托锚点：有 Shadow DOM 时是 `shadowRoot`，否则退回 `renderRoot`——不能用 `renderRoot` 当锚点，多根模板与首屏 `forEach` 首批会漏）· `internals`（`ElementInternals`，仅当子类声明 `static formAssociated = true` 且环境支持时存在）· `parentComponent` · `wrapperComponent` · `rootComponent` · `slotHooks` · `cssSheets` · `isMounted`（DOM 是否可用：首屏渲染时先置 true 再调 `mounted()`，`__finalize()` 随 DOM 拆解清零）· `isDestroyed`（freeze 或 finalize 之后即为 true）· `cssVars`（返回 `{ c: v }` 自动生成 `--c` 类变量并建 effect）

`slots`（`Record<string, Node[]>`，无名插槽为 `default`）由**构造器装到具体子类的原型**上（读内部 `__s.slots` 信号，模板里 `this.slots.xxx` 可作依赖源）；基类只留 `declare slots` 类型声明。**子类类体自己声明 `get slots()` 会顶掉框架实现、恒读空桩**——不要在子类写 slots 访问器。

方法：`emit(evName, arg?, event?)` · `on(evName, cb)` · `once(evName, cb)` · `off(evName, cb?)` · `provide(key, value)`（见「上下文」）· `inject(key, fallback?)`（返回惰性响应式引用）· `nextTick(cbk)` · `forceUpdate()` · `updateProps(props, force?)` · `insertStyleSheet(sheet): CSSStyleSheet \| null`（动态模板按调用点 strings 去重：重复调用复用同一张表并 `replaceSync` 最新文本，不重复 adopt；`null` 表示该组件没有 shadow root） · `getSubViewNodes(tmplFn, ...args): Node[]`（把已编译子模板回调渲染成节点；回调必须带 provenance——经 `slot()` 登记，否则 DEV 报错返回 `[]`）· `destroy()` = `__freeze()` + `__finalize()`

`emit()` 把 `event`（传入时）与 `target`（组件实例）挂到 `arg` 上；`target` 是**不可枚举**属性，读取正常，但 `JSON.stringify(arg)` 不会因实例更新树的 `parent ↔ children` 成环而抛 TypeError。

`@query(selector, QueryCache.ONCE)` 只缓存首次查到的**非空**结果；空结果（节点尚未出现）不占缓存。未传 ONCE 时每次重查且不写缓存。`isMounted` 为 false 时 `_queryGet` 直接返回 `undefined` 且不写缓存。

销毁拆两段：`__freeze()` 只停「响应能力」（`beforeDestroyed()` → 事件 → 视图/setup effect → 资源），**DOM 与 shadow 原样保留**；`__finalize()` 才清 shadow/槽、`remove()`、触发 `destroyed()`。`isDestroyed` 在 freeze 后即为 true（离场动画期间组件已不可用）。`isMounted` 是「DOM 可用」判据，在 `__finalize()` 里随 DOM 拆解清零——freeze 期间仍为 true（shadow 未拆、可读），销毁落定后为 false，与 @query 门控一致。离场路径由 `commitRemove` 与 `#updateSlot` 的离场分支调 `freezeSubComponents()` 冻结整棵子树，动画结束后 `destroy()` 收尾。实例订阅（`on/once/off`）的表随 `__freeze()` 清空，`emit()` 在 `isDestroyed` 后直接返回；若订阅方先于发射方销毁，需由订阅方在 `beforeDestroyed()` 里 `off()`（EventEmitter 标准契约）。

清理链全程异常隔离：`beforeDestroyed()` 与嵌套子组件的用户钩子抛错时记一条错误日志并继续释放，不跳过后续步骤（否则组件会停在「已销毁、仍响应、元素不消失」的僵尸态）；`__freeze()` / `__finalize()` 各自用 try/finally 保证状态与 DOM 落定；批量移除路径（`DomUtil.clear` / `commitRemove` / `UpdatePoint.destroy`）逐个隔离，单个节点抛错不会让同批其余节点留在文档里。`destroyed()` 位于清理末尾，异常在清理完成后照常上抛。

`nextTick(cbk)` 的队列只在挂载期间存在：`__freeze()` 把剩余回调全部执行（不静默丢弃），未挂载即被销毁的实例直接进微任务。所以销毁后回调仍会执行一次，但此时 `renderRoot` 是 `undefined`（读取本身不抛，后续 `.querySelector` / `.offsetHeight` 才抛）——回调里只能做清理，不能读 DOM。

生命周期（按序）：`propsReady(props)` → `render()`（**运行时为存根**，视图唯一来源是编译产物 `__ce_static__.buildTemplate`；源码里仍写 `render()` 返回 `h` 模板）→ `beforeMount()` → `mounted()`；更新时**没有** `shouldUpdate(changed)`/`updated(changed)` 钩子——一轮 flush 结束后、且本组件有视图 effect 真的跑过时触发 `afterUpdate()`（`@watch`/`cssVars` 变化不触发；无视图组件永不触发）；`<slot>` 变动时 `slotChange(slot, name)`；外部属性变更时 `attributeChangedCallback(name, oldValue, newValue)`；销毁时 `beforeDestroyed()` → `destroyed()`。

**表单关联（FACE）**：子类声明 `static formAssociated = true` 即参与 `form.elements` / `FormData` / `form.reset()`，构造期自动 `attachInternals()`（失败静默为 `undefined`），经 `this.internals` 调 `setFormValue` / `setValidity`。四个标准回调在基类留空实现，按需覆盖：`formAssociatedCallback(form)` · `formDisabledCallback(disabled)` · `formResetCallback()` · `formStateRestoreCallback(state, mode)`。未声明 `formAssociated` 的组件**不** attach，避免被无端纳入表单。

### setup 三分支（`setup()` 首屏）

1. `__ce_static__.noView` → 无视图组件，不建 Shadow DOM，仅装 `watchEffects`/`cssEffect`（`setupViewIndependentEffects`）
2. `__ce_static__.buildTemplate` → `attachShadow`（选项取 `TagShadowOptionsMap.get(ctor)`，缺省 `{mode:'open'}`；三级复用 `#shadow ?? this.shadowRoot ?? attachShadow`，所以 closed / 预 attach open root / setup 重试都安全） + `buildStaticView` + 装 watch/css effects
3. 两者皆无 → **throw `Component is not compiled @compelem/compiler plugin is required`**

基类自带 `static __ce_static__ = { noView: true }`：为 skipInjection 类（mixin 工厂 / 跨文件基类，编译器看不见 super 链的视图）的 `{...Reflect.getPrototypeOf(this).__ce_static__}` 继承兜底。副作用是未编译类也会经原型链继承到 `noView`，故 noView 分支额外要求 `isCompilerTouched(ctor)`（沿原型链找自有 `__ce_static__`）——**不要删基类这个字段**（见 `CompElem.ts:99-122` 注释的实测记录）。

## 事件

1. **原生事件**：`<div @click>` → 回调收原生 Event
2. **扩展原生事件**（`events/extends.ts`）：`resize`（ResizeObserver）· `outside[.mousedown/mouseup/click/dblclick]`（默认 click）· `mutate[.attr/child/char/tree]`（MutationObserver，必须带修饰符，裸 `@mutate` 报 `E-MUTATE-MODIFIER`）。mutate 回调 detail 含 `type`（attr/child/char）、`target`、`deep`（是否深层变动）；`.attr`/`.child` 只收浅层，`.char` = 直接文本子节点（浅语义，observe 自动开 subtree——characterData 变动发生在 Text 子节点上，不开 subtree 一条记录都收不到），`.tree` 全收。组合修饰符（`@mutate.tree.attr.child`）把同一 handler 登记进多个槽，运行期**按记录去重**（每条记录只调一次），回调内按 `type + deep` 分支。两种观察者都是**硬前提**：构造器缺失时直接抛，不做兼容回退。
3. **组件事件**：`emit()` 运行期**不校验** `@emits`；`@emits` 决定的是「父端能否用 `@xxx` 绑定」——未声明的名字会被 `registerEvent` 当原生事件监听（`matchEmit` 沿父类链查 `DefinitionCompEmitMap`，支持通配 `update:*`）。`emit()` 无 `wrapperComponent` 时模板通道无人接收（`on()` 订阅者仍会收到）；宿主带 `emit-native` 特性时改走 `dispatchEvent(new CustomEvent(...))`（`bubbles:false, composed:false, cancelable:true`，载荷在 `detail`）。另有实例订阅通道 `on/once/off`（回调收 emit 载荷对象），与模板绑定互不影响，供「监听方不是渲染 owner」的场景使用。处理器登记在**写回调的那个组件**（provenance owner）的 `_subComponentEventMap` 上，key 是子节点本身（`WeakMap`）：节点回收即释放，移除路径上不需要显式清理；插槽内容登记在父组件、宿主自己的子节点登记在宿主，两边互不可见

事件修饰符（`.` 连接，可组合）：通用 `debounce:100/throttle:100/once/capture/passive`；原生 `stop/prevent/self`；鼠标 `left/right/middle`；键盘 `ctrl/alt/shift/meta`（可组合）+ `esc/字母...`（并列可选、不可组合）。跨框架（React/Vue）时给标签加 `emit-native` 属性把组件事件转 CustomEvent。

`once` 与输入过滤（键位 `/` 鼠标键 `/` 修饰键）组合时，`once` 收在**过滤之后**的最内层（`applyEventModifiers` 的 `wrapControlFn(cbk, f, hasInputFilter(f))`），委托预摘也只在 `hasInputFilter(f)` 为假时发生：否则监听会在「按错键」那一次就被消耗掉。SVG 元素同样走委托——派发守卫用 `el instanceof Element`，不是 `HTMLElement`。

**单绑定约定（编译期强制）**：同一元素上每个事件名只允许一条绑定，修饰符不区分——`@click.stop` + `@click.prevent` 报 `E-EVENT-DUP`，多路逻辑在回调内自行分支；每种 TAG 指令同样只允许一次（`E-DIRECTIVE-DUP`，含自定义指令）。多类型观测写组合修饰符（`@mutate.tree.attr.child`），不写多条 `@mutate.*`。动态 `@event` 路径编译期不可见，运行期保持原生多监听语义（mutate 多注册仍合并回调与 observe 选项，DEV warn 提示）。

委托机制（`events/event.ts`）：`focus/blur/visibilitychange/wheel` 恒走捕获（`CAPTURE_EVENTS`）；`mouseenter/mouseleave/pointerenter/pointerleave` 不委托（`NO_DELEGATE_EVENTS`）；`scroll` 等元素级事件独立注册（`ELEMENT_EVENTS`）；其余在 **`eventRoot`（shadowRoot）** 上做委托——锚点必须是 shadowRoot 而不是 `renderRoot`：后者只是第一个顶层元素，多根模板的其余根与首屏 `forEach` 首批会退化成逐元素监听。捕获/冒泡分桶（`::c` / `::b`）以免同节点混写时重复派发。

**一次事件一轮 flush**：`wrapControlFn`（debounce/throttle/once 的最内层）、`dispatchDelegated` 整趟派发、`emitEvent` 都包 `batch()`，因此 handler 里连写多个 state 只跑一轮 effect、只触发一次 `afterUpdate()`。flush 仍是**同步**的——handler 返回时 DOM 已落定，不需要 `await nextTick`；反过来，handler 内部写完后立即读 DOM 拿到的是**批量前的状态**，需要中途读请自己 `flushSync()`。

子模板（`buildSubTemplateView`，插槽内容与 `getSubViewNodes`）的事件条目在 `renderTemplate` 里只压进 owner 的 `bindList`，构建末尾统一 `bindEvents(ctx)` flush。首屏那次挂载末尾的 flush 只覆盖首代，换代时必须靠这一句，否则第二代起插槽内容的绑定全部失效。

`bindEvents` 对**尚未入文档**的节点只做寄存（`deferredList`），不立即注册：首屏模板与子视图 fragment 在插入前就会 flush，此时注册会退化成逐元素监听，并被组件级 `AbortController` 强持有到销毁（keyed 删除的行节点因此泄漏）。节点入文档后由 mount 末尾 / `insertSubView` 插入后 / 插槽 append 后的 flush 统一走委托；微任务兜底只对「始终没进文档」的条目退回逐元素监听。`forEach` 增量新增的 flush 必须放在 `placeOps` 落位之后。

## 上下文（provide / inject）

```ts
import { createContextKey } from 'compelem'

// 键是模块级共享的 Symbol（createContextKey 用 Symbol.for，跨打包副本也能对齐）
export const THEME = createContextKey('theme')

// 提供端
@state theme = 'light'
propsReady() { this.provide(THEME, this.theme) }             // 必须早于子孙第一次读取
@watch('theme') onTheme(v: string) { this.provide(THEME, v) } // 后续更新（写 signal，消费者自动重渲染）

// 消费端
theme = this.inject(THEME, 'fallback')                        // ContextRef<string>，T 由 fallback 推导
render() { return h`<p>${this.theme.value}</p>` }
```

| 规则 | 说明 |
|---|---|
| 返回类型 | `inject()` 返回 `ContextRef<T>`（只有 `value` getter），**不是**裸值。字段初始化器在构造期执行、父链还没建立，裸值只能拿到 `undefined`——getter 把解析推迟到第一次读（render / mounted / 事件回调） |
| 响应式 | provider 侧的值存成 signal，`provide(key, 新值)` 即更新；消费者在 effect（模板）里读 `.value` 会自动重渲染。传裸值的最初版本若能读到就不会"冻结"，与 Vue 的 ref 语义一致 |
| 查找链 | `wrapperComponent ?? parentComponent` 逐级上溯——**渲染 owner 优先**，不是 DOM 父节点。插槽内容的 DOM 父是子组件、渲染 owner 是外层父组件，按 Vue 语义应该看到外层提供的值（`test/browser/context.spec.ts` 里验证过） |
| 自身不可见 | 从父级开始找，自己 `provide` 的 key 自己 `inject` 不到（与 Vue 一致） |
| 无 provider | 有 fallback 就用它；没给 fallback 则 DEV `console.warn` 一次并返回 `undefined`。`provide(key, undefined)` 算「提供了」——命中后不再回落 fallback |
| 时机 | 构造器 / `propsReady` / `beforeMount` 都行；**写到 `mounted()` 太晚**（子组件在父组件 setup 期间已挂载并读完了） |
| 销毁 | `__finalize()` 清表（`disposeContext`），signal 随之释放；此后再读回落 fallback/告警 |
| 键 | `ContextKey` 是 Symbol，只能用 `createContextKey('name')` 创建；不接受 string（拼写错误/撞名无法在编译期发现）。key 不带值类型，`T` 在 `provide<T>` / `inject<T>`（或 fallback）处表达 |
| 底表 | 实例上的 `Symbol('compelem.context')` 属性（不可枚举），不进 `props` / 不参与序列化 |

实现：`src/context.ts`（`provideContext` / `createInjection` / `disposeContext`），`CompElem#provide/#inject` 是薄包装。`inject` 用 `arguments.length` 区分「传了 undefined 作 fallback」与「没传」。

## 样式

- `@csscope(Csscope.INNER, Csscope.GLOBAL) static get anyName()` + `css` 模板，3 层域可任意组合；INNER 走组件 shadowRoot，HOST 注入最近宿主 shadowRoot（无宿主则 document）
- **样式注入只有一个入口**：`render/style-sheet.ts` 的 `adoptStyleSheets(target, sheets)`——并入 `adoptedStyleSheets`（追加合并，target 原有的表不被覆盖；批内与表内去重；整批只赋值一次）。全仓不得再直接写 `adoptedStyleSheets`（devtools 只读不写）。**没有 `<style>` 回退路径**：constructable stylesheets 是硬前提
- **建表**：`createSheet(text)` = `new CSSStyleSheet()` + `replaceSync`；`sheetOfCssTemplate` 对无插值模板按 `strings` 共享一张表（`CssStyleSheetCacheMap`），含插值模板每次新建。模块顶层不建表（建表只在被调用时发生），这是 tree-shaking 与「Node 里 import 本模块不抛」的分界——但**不解**救 `@csscope` 的装饰期求值：没有 `CSSStyleSheet` 的环境在类定义时就失败
- **GLOBAL 域在装饰期注入**：`@csscope(..., Csscope.GLOBAL)` 求值时直接把表并入 `document.adoptedStyleSheets`（语义就是「定义即生效」）；没有登记表、也没有延迟补注，devtools 直接从 `document.adoptedStyleSheets` 读全局表
- **Trusted Types**：全仓 `innerHTML` 写入收敛到 `render/safe-html.ts` 的 `setHTML`（惰性建 `compelem` 策略，`trusted-types` 指令需放行该名字；创建失败只 DEV 告警一次并退回裸字符串）。编译产物的 `buildTemplate` 不再直接写 `template.innerHTML`，改调 `this._ceSetHTML(el, html)`——这是产物/运行时之间的新契约，与 `_ceWalkSplit` 同类，**改编译器后必须锁步升级运行时**
- 全局配置：`setDefaults({ css: [sheet...], '组件tag名': {默认props} })`（`config.ts`）。组件级默认 props 的键必须是**含连字符的小写 tag 名**（自定义元素命名约束；`css`/`global` 为保留键），由 `#initProps` 消费，优先级：外部传入 props/attributes > setDefaults 组件默认 > 类字段默认值。`global` 键目前仅存在于类型声明，运行时未消费

## 最小完整示例

```ts
import { CompElem, tag, prop, state, computed, watch, emits, csscope, Csscope, css, h, forEach, ifElse } from "compelem";

@emits('change')
@tag("my-counter")
export class MyCounter extends CompElem {
  @prop({ type: Number, model: true }) value = 0;
  @prop label: string;                       // 无默认值必须显式 type
  @prop items: Array<{ id: number, name: string }>;
  @state count = 0;

  @computed
  get doubled() { return this.count * 2 }

  @watch('count', { immediate: true })
  onCount(nv: number, ov: number) { console.log(nv, ov) }

  @csscope(Csscope.INNER)
  static get css() {
    return css`button{ color: var(--c, black); }`
  }
  get cssVars() { return { c: this.count > 9 ? 'red' : 'black' } }

  mounted() {
    this.emit('change', { value: this.count })
  }

  render(): Template {
    return h`<div>
      <span>${this.label}: ${this.count}</span>
      <button @click="${() => this.count++}">+1</button>
      ${forEach(this.items, it => it.id, it => h`<li key=${it.id}>${it.name}</li>`)}
      ${ifElse(this.count > 5, () => h`<b>big</b>`, () => h`<i>small</i>`)}
    </div>`
  }
}
```

## 插槽与 provenance（`render/slot-provenance.ts`）

- **函数型插槽**：父模板里 `${slot(cbk, name)}` 写进子组件标签。`slot()` 指令 executor（`directives/Slot.ts`）**必先** `registerSlotOrigin(cbk.bind(renderComponent), { owner, subId, fx, bv })` 再把绑定后的钩子放进 `ComponentUninitializedSlotFunctionMap`；子组件 `setup()` 从该 Map 一次性取走 `#slotHooks`，逐名跑 `#updateSlot`。
- **渲染归属**：钩子的 DOM 结构挂在**写回调的那个类**的 `__ce_static__.subViews[subId]` 上，必须用 provenance.owner（回调所属组件）查表，**不能用插槽所在组件**——撞上对方的 subId 会静默渲染错内容。`#updateSlot` 依赖此不变量（钩子恒带 provenance，无判空）。
- **subId 的双来源**（`render.ts` `subIdOf`）：slot 钩子查 provenance；同一模板内结构指令（`forEach`/`ifTrue` 等）的字面量回调不走 slot()，靠编译器内联在函数对象上的 `__subId`/`__fx`/`__bv` 字段。
- **props 传递**：回调形参 `ctx` 来自子模板 `<slot>` 元素上的 attribute（`_bindSlot` 存进 `#slotPropsMap`）；`<slot>` 上没绑属性则 `ctx` 为 `undefined`。首屏内容以带 `slot="xxx"` 属性的节点放进 child 的 light DOM、由原生 `<slot name>` 分发——**断言插槽内容要查 `assignedNodes()`，不是 shadowRoot.innerHTML**。
- `registerSlotOrigin` 不在公开导出面（`index.ts` 只导出读端 `slotOriginOf`）。

## 结构指令的惰性依赖（重要）

`ifTrue`/`ifElse`/`when` 等结构指令模板函数中的依赖是**惰性的**：只有分支首次被渲染执行时才建立监听。初始条件为 `false` 的分支里读取的变量，在条件变 true 前不会被追踪。**应对**：在根模板上下文读取该变量，或用 `@watch` 显式监视。

**结构指令回调必须字面出现在 render() 模板内**——prop/运行时构造的回调（`when(v, this.cases)`）编译器无法静态分配 `__subId`。

| 分类 | 指令 | 特征 |
|---|---|---|
| **结构指令** | `forEach` `ifTrue` `ifElse` `when` `slot` | 产生/删除 DOM 子树，模板函数必须返回创建函数而非直接返回模板 |
| **非结构指令** | `show` `bind` `classes` `styles` `model` | 仅修改已有 DOM 属性，依赖在外部收集 |

**旧值从哪来（`buildArgs` 契约）**：指令的「上一轮值」按更新点自存（`up.__ov` 值 / `up.__ovk` key），首次更新回落到建树时由 `seedOldArg()` 写入的首屏值（`up.__iv` / `up.__ivk`），最后才退回 `ov === undefined ? args[0] : ov`。旧实现只有最后一档，于是「首屏值是 `undefined`、首个真值是 `true`」被当成同值丢弃——`ifTrue` / `ifElse` / `when` / `show` / `html` 此后永久不渲染。改 `buildArgs` 签名或建树点时必须成对同步（`render.ts` 两处 push 点）。

## 常见坑

- **prop 不可在组件内赋值**（编译期 E-PROP-ASSIGN）；修改请 `model: true` 或 `emit('update:xxx', ...)`
- **非指令中的普通表达式变量无法被追踪**——只在普通插值（非指令返回值）中使用的变量变化不触发更新
- `model` 指令只支持静态属性路径
- `render()` 返回 `null` 的组件没有 Shadow DOM，`@query` 查不到内容
- 组件事件监听名用 kebab-case；未 `@emits` 声明的事件不能 emit
- **`myfx` 是 peerDependency**（`^2.0.0`，compelem 与 `@compelem/compiler` 都是），构建时作 external，不内联进 compelem 产物——宿主工程必须自己 `npm i myfx`
- `@state({ prop: 'x' })` 已废弃，用初始化器 `@state y = this.x` 播种
- **`render()` 内不能写 `super`**（编译器 `E-SUPER-IN-TEMPLATE` 阻断）；基类只保留 prop/state/computed/@watch/样式，视图下沉到叶子组件。render() 之外的 `super.xxx()` 普通方法调用正常
- **基类要复用一段静态视图**：定义模块级 `const` 字符串，模板里 `${html(CONST)}`（同文件时编译器折进建树序列，跨文件走运行期 `html`，语义相同）
- 组件有多种「基类视图」需求时，优先**独立子组件 + slot/prop 组合**而不是视图继承
- 子类不要自己声明 `get slots()`（顶掉框架原型安装，恒读空桩）
- **函数值只能走 `.prop`**：属性通道（`@prop` 反射 `helpers.ts` `updateAttribute`、slot props `#applySlotProps` / `_updateSlot`、模板属性插值 `write.ts` `wAttr` / `wAttrT`）跳过不写；文本 / class / style 通道（`wText` / `wClass` / `wStyle` 共用 `t2s`）与 `cssVars` 宿主镜像渲染为空串（`cssVars` 落 `initial`）——函数源码不会进 DOM；任一通道命中函数时 DEV 报一次错（每个 node + 通道，`WarnedValues` 去重），文案带通道与改法提示（如 text 通道："call it or pass the result"）。同理，`wText` 拿到**普通对象**会渲染 `[object Object]`（与 Lit 一致），DEV 另发一条一次性提示——只提示不改语义，因为「对象转文本」没有唯一正确解（要 `String()`、`JSON`、还是自定义格式化由调用方决定）。代价：prop 反射不做移除，`string → function` 切换后旧特性会残留（移除会触发 `attributeChangedCallback` 回落默认值，反而冲掉函数值）
- **`html()` 里的 `<PascalCase>` 靠类名反查标签**（`DefinitionTagMap` 以 `ctor.name` 为键）：宿主 minify 改类名后运行期对不上，此时**任何环境都报错**并原样保留标签（编译期能静态替换的字面模板不受影响）。需要 minify 安全的写法：直接写 kebab 标签，或让编译器做静态转换
- **`DefinitionTagMap` / `DefinitionComponentMap` 是无原型对象**：`constructor` / `toString` / `__proto__` 都不会被误判成已注册组件（不要换回 `{}`）
- **`bind(obj)` 的移除语义**：上一轮有、本轮消失的键会被**主动移除**（prop 传 `undefined`、attr 传 `null`），不是「保持上次的值」
- **`DomUtil.clear(el)` 只销毁子树里的组件、不摘 DOM**；要连节点一起删请用 `DomUtil.remove`（它带同父守卫，`endNode` 不在同一父节点时只摘 `startNode`）
- **`@csscope` 的静态 getter 里可以读 `this`**（装饰器求值时会 `call(target)`）；devtools 只求值被 `@csscope` 标注的 getter（`CssScopeGetterMap`），其他静态 getter 不会被探测
- **`setDefaults` 的组件键必须是含连字符的小写 tag 名**：`{ MyButton: … }` / `{ button: … }` 会被 DEV 告警并忽略；`css` 入参接受裸字符串（内部建表），而 `@csscope` 静态 getter 只认 `CssTemplate` / `CSSStyleSheet`
- **`@resource` 的 loader 可以读自己的 view**：创建期的重入由「idle 空壳占位」挡住，track 模式下这类读取也不成为依赖（不会「取数 → 写 data → 重取」自激）

## 编译契约 `__ce_static__`（权威定义：`src/types.ts` `CompiledStatic`）

配套编译插件向 CompElem 子类注入 `static __ce_static__`。**运行时消费的字段**：

| 字段 | 类型 | 消费点 |
|---|---|---|
| `buildTemplate` | `(this: CompElem) => { fragment, ups, emptyEvents?, nodes?, updateSns?, updatePaths? }` | `buildStaticView`：**首实例**调 `buildTemplate.call(component)` 现建并把结构 hydrate 进 `TMPL_META_CACHE`；**后续实例走 `cloneBuiltTemplate(缓存)`**。`updateSns/updatePaths` 是快速路径（跳过全量节点扫描） |
| `subViews` | `Record<number, { buildTemplate?, pointEffects?, fx? }>` | 结构指令子模板（`__subId` → 独立产物）；`resolveSubTemplateMeta`/`buildSubTemplateView` 消费；缺失 = DEV 报错 "Structural sub-template is not compiled" |
| `props` / `states` / `computedGetters` | 定义表 | `#initProps`/`#initStates` 读默认值与选项；沿原型链浅替换合并后的完整表 |
| `watchEffects` | `((comp) => () => void)[]` | setup 期逐条 `effect(factory(this))` |
| `cssEffect` | `(comp) => () => void` | `cssVars` 的响应式 effect 工厂 |
| `resources` | `Record<string, { timeout?, immediate?, track?, source? }>` | `@resource` 的**纯数据**选项。`CompElem` 构造时按 key 在原型上装 `get <key>()`（调 `viewResource`，类级一次性），原型链上已有同名成员时跳过该键并在 DEV 下告警。`bindResource` 读它建 `createResource`。loader / source 是函数（要 `this`），由编译期搬成 `__rl_<字段>` / `__rs_<字段>` 方法，不进表；`source: true` 只标记「有 `__rs_` 方法」。前缀是编译期契约，两侧逐字一致（`analyze/resource-extract.ts` 的 `LOADER_PREFIX/SOURCE_PREFIX` ↔ `decorators/resource.ts`） |
| `pointEffects` | `(number \| FxFn)[]` | 值点 per-point effect 工厂表；**数值条目 = `fx` 下标**（`resolvePointFactories` 解引用），取值表达式已内联进工厂体 |
| `fx` | `FxFn[]` | 逐实例产物工厂表（指令实例/事件 handler/ref 等），下标 = `up.ux` |
| `noView` | `boolean` | 无视图标记 |

取值表达式内联在 `fx`/`pointEffects` 工厂里，依赖在 effect 运行期建立（读 `rc.__s.<k>.value` / `signalComputed`）。`accessors` 注入段、`directiveVarChain` 等其余产物细节以编译器仓库（`F:\github/compelem-compiler/src`）为准。

### 降级与错误码（编译期唯一出口，运行时无报错路径）

- **D 系列**（放弃注入、阻断构建）：D0 无 render 且非 CompElem 子类 · D1 动态成员访问 `this[expr]` · D2 非响应式 getter · D3 未知自由标识符（指令回调形参已词法追踪，不触发）· D4/D5 顶层 return 缺失/多个 · D6 跨文件继承 render 且不可见 · D7 插值内嵌套 `h\`\`` · D8 render() 顶层 return 为条件/短路/逗号/函数包装（会静默丢条件） · `E-SUPER-IN-TEMPLATE` render() 内出现 super
- **skipInjection**：无 own render 且同文件链上有 render → 继承父类 `__ce_static__`（视图字段整体 spread，own 一律覆盖）；super 链不可知（mixin 形参/跨文件基类）且被家族装饰器准入者一律 skipInjection，**绝不判 noView**（`@tag` 不豁免）
- **组件准入三选一**：同文件 super 链解析到 CompElem / `@tag` / 类体带家族装饰器（`@prop/@state/@computed/@query/@queryAll`——运行时全 no-op，带它们必是组件；覆盖 mixin 工厂内类与跨文件基类）
- **E 码系列**（阻断构建，编译器 `analyze/` 各模块）：`E-PROP-TYPE/ASSIGN/CASE/ARG/INTERP/TARGET`、`E-STATE-ARG`（含 `@state({prop})` 已废弃）、`E-FIELD-ARG`（`@prop`/`@state` 的 options 不支持 `defaultValue`/`type`）、`E-COMPUTED-NOT-GETTER/ARG`、`E-CSSCOPE-TARGET`、`E-QUERY-ARG`、`E-DECO-COEXIST`（多族/族外装饰器须拆独立成员）、`E-EMIT-UNDECLARED/ARG/EMITS-ARG`、`E-EVENT-FN`、`E-EVENT-DUP`（同一元素同一事件名多条绑定，修饰符不区分）、`E-DIRECTIVE-DUP`（同一元素同种 TAG 指令多次，含自定义指令）、`E-REF-TYPE`、`E-DIRECTIVE-SCOPE`、`E-CONST-KEY`、`E-METHOD-DECO-ARG/HOOK`、`E-MUTATE-MODIFIER`（裸 `@mutate` 缺 attr/child/char/tree）、`E-SUPER-IN-TEMPLATE`、`E-RESOURCE`（`@resource`：非字段声明 / 私有或非法名 / 同类重名 / 与其它装饰器同用 / 首参不是内联箭头函数 / 形参数不对 / `static` / 字段带初始值 / 资源名撞 `CompElem` 原型链成员 / 未知选项——旧键 `fetch`·`fetcher` 会给专项改名提示）。五族提取 all-or-nothing：出错的族不删不注（运行时 no-op 无兜底）
- **W 码系列**（提示级，`ConventionError.severity:'warn'`，恒 `console.warn` 不随 `conventions` 档位阻断）：`W-PROP-CUSTOM-CTOR`（prop `type` 含自定义构造器且无 `converter`、属性通道未关——属性字符串将作单参传给构造器）。mutate 同节点多注册的运行期 DEV warn 保留（静态模板已由 `E-EVENT-DUP` 阻断，只有动态 `@event('mutate.*')` / 外部 eventTarget 路径会走到合并）；`utils.ts` convertValue 的对应 DEV 告警已删，只留防崩守卫
- 提取失败诊断：`DEPS_TRACE=1`（compiler `deps-extract.ts`，stderr `[deps-fail] <原因>`）

## 深入阅读（按需，勿全量扫描）

- `README.md` / `README_ZH.md` — 完整教程
- `_SPEC.md`、`_Algo.md` 等下划线文件 — 内部设计规格（注意可能滞后于 working tree）
- `F:\github\compelem-compiler` — 配套编译插件仓库（D/E 码、`__ce_static__` 注入、前移逻辑的权威）
- `F:\github\compelem-harness` — demo 宿主（private，不发布；`dev/index.html` 主入口，`dev/transition*.{html,ts}` 过渡演示，`dev/resource-*/` 演示 `@resource` 的各种写法，经别名直接消费本仓库 `src/`）。**只放手工验证页，不放自动化断言**——手写 CDP 探针已全部迁走并删除
- `test/browser/` — 浏览器端 web test（`*.spec.ts` 用例 + `pages/` 页面 + `vite.config.mts` 宿主）；组件级行为以这里为准
- `src/index.ts` — 导出总入口；`src/types.ts` — 全部选项类型与 `CompiledStatic` 契约
- `dist/index.d.ts` — ⚠️ 可能滞后于 src，仅作参考

## 维护约定

**修改 `src/` 中任何公开 API（新增/改名/删除导出、装饰器与指令签名、选项字段、`CompiledStatic` 契约字段）时，必须同步更新本文件与概览中的版本号。** 本文件是 AI 与开发者的首要 API 参考，滞后比没有更危险。

**新增/改名 `CompElem` 公开成员时，还要同步编译器里三处手工镜像**（少列 = 模板里合法引用被误报，多列 = 漏报）：`compelem-compiler/src/analyze/conventions.ts` 的 `COMPELEM_MEMBERS`、`src/analyze/resource-extract.ts` 的保留名集合（`E-RESOURCE` 撞名判定）、`src/analyze/template-rules.ts` 的 `KNOWN_BASE_MEMBERS`（`this.x` 成员校验）。改完必须 `npm run build` 重编 compiler dist，再清 harness 的 `node_modules/.vite` 并跑 `dev/_members_audit.mjs` 复核。

**诊断文案口径（两侧各自统一，不混用）**：运行期 console（`showError/showTagError/showWarn`、signal 兜底日志）一律**英文事实态**，机读优先；编译器 E/W 码说明一律**中文**，面向开发者的构建指引。新增诊断按所在侧遵循，不引入第三种风格。
