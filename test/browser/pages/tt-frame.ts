// Trusted Types 演示：同一个组件在「无 CSP / 未放行策略 / 放行策略」三种文档里的建树结果
import { CompElem, Csscope, css, csscope, h, tag } from 'compelem'

type DemoWindow = Window & {
  __ttLogs?: string[]
  __ttErrors?: string[]
  __ttResult?: Record<string, any>
  __ready?: boolean
}

/**
 * 最小组件：一张卡片。
 *
 * 视图走编译产物 `__ce_static__.buildTemplate` → `this._ceSetHTML(t, "...")`
 * → `render/safe-html.ts` 的 `setHTML`。也就是说：只要文档开了
 * `require-trusted-types-for 'script'`，这张卡片能不能出现，完全取决于
 * `trusted-types` 指令有没有放行 `compelem` 这个策略名。
 */
@tag('tt-card', true)
class TtCard extends CompElem {
  @csscope(Csscope.INNER)
  static get css() {
    return css`
      .card {
        padding: 12px 14px;
        border-radius: 10px;
        background: #eef4ff;
        color: #14427a;
        font: 600 13px/1.6 system-ui, -apple-system, sans-serif;
      }
      .card b { color: #0b2b57; }
    `
  }

  render() {
    return h`<div class="card"><b>首屏建树成功</b><br>这段文字来自编译产物的 innerHTML 快路径</div>`
  }
}

const w = window as DemoWindow
const host = document.getElementById('host')!

/**
 * 平台是否在强制 TT：拿一个无关元素试一次裸字符串写入。
 *
 * 注意不能用 `trustedTypes.createPolicy('compelem', …)` 来探测——策略同名二次创建
 * 会抛 `TypeError: already exists`（Chrome 实测），而 compelem 在支持的环境里
 * 已经建过这个策略，那样测出来的永远是「失败」。
 */
const enforced = (() => {
  try {
    const probe = document.createElement('div')
    probe.innerHTML = '<b>x</b>'
    return false
  } catch (e) {
    return true
  }
})()

const card = document.createElement('tt-card')

// 建树发生在元素连接时；异常走 window.onerror（custom element 回调抛错不会从 append 里出来）
host.append(card)

setTimeout(() => {
  const root = (card as HTMLElement).shadowRoot
  const first = root?.firstElementChild as HTMLElement | null
  const rendered = !!first

  w.__ttResult = {
    // 平台是否拒绝裸字符串
    enforced,
    // 经策略的写入是否成功：强制 TT 下渲染成功 = 策略可用
    policyPath: !enforced ? 'n/a' : rendered ? 'allowed' : 'blocked',
    hasRoot: !!root,
    rendered,
    text: first?.textContent?.trim() ?? '',
    height: Math.round(card.getBoundingClientRect().height),
    errors: (w.__ttErrors ?? []).slice(0, 3),
    warns: (w.__ttLogs ?? []).slice(0, 3)
  }
  w.__ready = true
}, 80)
