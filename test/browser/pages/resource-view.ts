// @resource 的视图语义：状态机（idle/loading/refreshing/ok/error）、timeout 符号、换参 abort、
// 销毁回收；以及 async loader 的依赖边界（await 之后的读取不成为依赖）
import { CompElem, ResourceView, Template, h, resource, state, tag } from 'compelem'

type Row = { id: string }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const host = () => document.getElementById('host')!

function mock(mode: string, q: string, sig: AbortSignal, onAbort: () => void): Promise<Row[]> {
  if (mode === 'hang') {
    return new Promise((_res, rej) => {
      sig.addEventListener('abort', () => {
        onAbort()
        rej(new Error('aborted'))
      })
      // 永不结算：靠 timeout 上报
    })
  }
  if (mode === 'fail') {
    return new Promise((_res, rej) => setTimeout(() => rej(new Error('500 boom')), 20))
  }
  const delay = mode === 'slow' ? 500 : mode === 'mid' ? 150 : mode === 'race' ? (q === 'a' ? 200 : q === 'ab' ? 120 : 40) : 20
  if (mode === 'race' && q.startsWith('z')) {
    return new Promise((res) => setTimeout(() => res([]), 40))
  }
  return new Promise((res, rej) => {
    const t = setTimeout(() => res([{ id: q }]), delay)
    sig.addEventListener('abort', () => {
      clearTimeout(t)
      onAbort()
      rej(new Error('aborted'))
    })
  })
}

@tag('rv-box', true)
export class RvBox extends CompElem {
  @state mode = 'normal'
  @state q = 'a'
  started = 0
  aborted = 0

  @resource(
    (self, sig) => {
      // 同步段读取 → 成为 track 依赖（mode 与 q 变了都会自动重取）
      const mode = self.mode
      const q = self.q
      self.started++
      return mock(mode, q, sig, () => {
        self.aborted++
      })
    },
    { timeout: 300, immediate: false }
  )
  rows!: ResourceView<Row[]>

  // 模板内不能出现 TS 语法（as 等），类型收窄放在这里
  get errText(): string {
    const e = this.rows.error as Error | undefined
    return typeof e === 'symbol' ? 'symbol' : (e?.message ?? '-')
  }

  render(): Template {
    return h`<div>
      <span class="st">${this.rows.status}</span>
      <span class="busy">${String(this.rows.busy)}</span>
      <span class="n">${String(this.rows.data?.length ?? 0)}</span>
      <span class="first">${this.rows.data?.[0]?.id ?? '-'}</span>
      <span class="err">${this.errText}</span>
    </div>`
  }
}

// 依赖边界：late 在 await 之后读 q（不成为依赖）；early 在之前读；sourced 由 source 管
@tag('rv-dep', true)
export class RvDep extends CompElem {
  @state q = 'a'
  @state mode = 'x'
  started = { late: 0, early: 0, sourced: 0 }

  // 同步段不读任何状态 ⇒ 零依赖，永不自重取
  @resource(
    (self, _sig) => {
      self.started.late++
      return (async () => {
        await wait(10)
        // await 之后的读取发生在信号追踪之外，不成为依赖
        return [self.q + '/' + self.mode]
      })()
    },
    { immediate: true }
  )
  late!: ResourceView<string[]>

  // 同步段读 q ⇒ 依赖 q
  @resource(
    (self, _sig) => {
      self.started.early++
      const q = self.q
      return (async () => {
        await wait(10)
        return [q + '/e']
      })()
    },
    { immediate: true }
  )
  early!: ResourceView<string[]>

  // source 显式接管依赖
  @resource(
    (self, _sig) => {
      self.started.sourced++
      return (async () => {
        await wait(10)
        return [self.q + '/s']
      })()
    },
    { immediate: true, source: (self) => self.q }
  )
  sourced!: ResourceView<string[]>

  render(): Template {
    return h`<div><span class="late">${this.late.data?.[0] ?? '-'}</span><span class="early">${this.early.data?.[0] ?? '-'}</span><span class="src">${this.sourced.data?.[0] ?? '-'}</span></div>`
  }
}

const snap = (el: any) => ({
  status: el.rows.status,
  busy: el.rows.busy,
  n: el.rows.data?.length ?? 0,
  first: el.rows.data?.[0]?.id ?? null,
  errSymbol: typeof el.rows.error === 'symbol',
  err: el.rows.error?.message ?? null,
  started: el.started,
  aborted: el.aborted
})

export async function grpStateMachine() {
  const el = document.createElement('rv-box') as RvBox
  host().appendChild(el)
  await wait(60)

  const idle = snap(el)

  const p1 = el.rows.load()
  await wait(5)
  const loading = snap(el)
  await p1
  await wait(10)
  const ok = snap(el)

  const p2 = el.rows.load()
  await wait(5)
  const refreshing = snap(el)
  await p2
  await wait(10)
  const refreshed = snap(el)

  el.mode = 'fail'
  await el.rows.load()
  await wait(10)
  const failed = snap(el)

  el.mode = 'hang'
  const pHang = el.rows.load()
  await wait(10)
  const hanging = snap(el)
  await pHang
  await wait(10)
  const timedOut = snap(el)

  el.mode = 'normal'
  await el.rows.load()
  await wait(10)
  const recovered = snap(el)

  return { idle, loading, ok, refreshing, refreshed, failed, hanging, timedOut, recovered }
}

export async function grpAbort() {
  const el = document.createElement('rv-box') as RvBox
  host().appendChild(el)
  await wait(40)
  el.mode = 'mid'
  const p = el.rows.load()
  await wait(40)
  const inflight = snap(el)
  el.q = 'b'
  await wait(30)
  const switched = snap(el)
  // load() 返回的是「下一次取数落定」，换参后要等接替它的那次请求结算
  await p.catch(() => undefined)
  await wait(20)
  const settled = snap(el)
  return { inflight, switched, settled }
}

export async function grpDestroy() {
  const el = document.createElement('rv-box') as RvBox
  host().appendChild(el)
  await wait(40)
  el.mode = 'hang'
  const p = el.rows.load()
  await wait(30)
  const inflight = snap(el)
  el.destroy()
  await p.catch(() => undefined)
  await wait(60)
  return { inflight, after: snap(el), destroyed: el.isDestroyed }
}

export async function grpRace() {
  const el = document.createElement('rv-box') as RvBox
  host().appendChild(el)
  await wait(40)
  el.mode = 'race'
  const p1 = el.rows.load()
  await wait(20)
  el.q = 'ab'
  await wait(20)
  el.q = 'abb'
  await p1.catch(() => undefined)
  // 等到最慢的那个参数（a，200ms）的窗口彻底过去
  await wait(260)
  const settled = snap(el)

  await new Promise<void>((r) => setTimeout(r, 0))
  el.q = 'zzz'
  await wait(140)
  const empty = snap(el)

  return { settled, empty }
}

export async function grpDeps() {
  const el = document.createElement('rv-dep') as RvDep
  host().appendChild(el)
  await wait(80)
  const init = { started: { ...el.started }, late: el.late.data?.[0], early: el.early.data?.[0], src: el.sourced.data?.[0] }

  el.q = 'b'
  await wait(80)
  const afterQ = { started: { ...el.started }, late: el.late.data?.[0], early: el.early.data?.[0], src: el.sourced.data?.[0] }

  el.mode = 'y'
  await wait(80)
  const afterMode = { started: { ...el.started }, late: el.late.data?.[0], early: el.early.data?.[0], src: el.sourced.data?.[0] }

  return { init, afterQ, afterMode }
}

// 事件 handler 内 await load()：派发全程包在 batch 里，nonce 写入不会立刻重跑 effect，
// 所以 load() 必须返回「下一次取数落定」的 promise，而不是 current
@tag('rv-batch', true)
export class RvBatch extends CompElem {
  pending = 'x'
  started = 0
  after: any = null

  @resource(
    (self, _sig) => {
      const v = self.pending
      self.started++
      return new Promise<Row[]>((r) => setTimeout(() => r([{ id: v }]), 60))
    },
    { immediate: false }
  )
  rows!: ResourceView<Row[]>

  async run() {
    this.after = null
    await this.rows.load()
    this.after = this.rows.data?.[0]?.id ?? null
  }

  render(): Template {
    return h`<div><button id="go" @click="${() => this.run()}">go</button><i id="after">${this.after ?? '-'}</i></div>`
  }
}

export async function grpBatch() {
  const el = document.createElement('rv-batch') as RvBatch
  host().appendChild(el)
  await wait(40)
  const btn = el.shadowRoot!.querySelector('#go') as HTMLButtonElement
  btn.click()
  await wait(30)
  const mid = { after: el.after, started: el.started }
  await wait(120)
  return { mid, end: { after: el.after, started: el.started, status: el.rows.status } }
}

// track 模式的 loader 在同步段读**自己**的 data：这条读取不能成为依赖，
// 否则「取数 → 写 data → 重取」会自激成死循环
@tag('rv-self', true)
export class RvSelf extends CompElem {
  @state tick = 0
  started = 0

  @resource(
    (self, _sig) => {
      self.started++
      // 自读：同步段里读自己的 status / data
      const prev = self.rows.data?.length ?? 0
      const st = self.rows.status
      const t = self.tick
      return new Promise<Row[]>((r) => setTimeout(() => r(Array.from({ length: prev + 1 }, (_, i) => ({ id: `${t}-${st}-${i}` }))), 20))
    },
    { immediate: true }
  )
  rows!: ResourceView<Row[]>

  render(): Template {
    return h`<div><span class="self-n">${String(this.rows.data?.length ?? 0)}</span></div>`
  }
}

export async function grpSelfRead() {
  const el = document.createElement('rv-self') as RvSelf
  host().appendChild(el)
  await wait(120)
  const init = { started: el.started, n: el.rows.data?.length ?? 0, status: el.rows.status }
  // tick 变化触发一次正常重取（不是自激）
  el.tick = 1
  await wait(120)
  return { init, afterTick: { started: el.started, n: el.rows.data?.length ?? 0, status: el.rows.status } }
}

;(window as any).__rv = { grpStateMachine, grpAbort, grpDestroy, grpRace, grpDeps, grpBatch, grpSelfRead }
;(window as any).__ready = true
