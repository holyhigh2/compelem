# Changelog

## 0.30.x 
基于signal模型的编译架构

### 新增

- 实例事件订阅 `on/once/off`：模板 `@xxx` 只投递给渲染 owner，容器监听插槽子组件、命令式创建、portal 等场景改用实例订阅；回调收到 `emit` 的载荷对象，与模板绑定互不影响。订阅表随发射方 `__freeze()` 清空，销毁后 `emit()` 直接返回。

### 修复

- `writeModelProp` 同值早退：原生通道回写同值时不再重复 `emit`，消除同步自激循环。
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
