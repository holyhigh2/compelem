import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

interface FlipRun {
  secondAt: number
  switchAt: number
  frames: number
  /** 交接帧前后的屏幕位移差（连续则 ≈ 0） */
  switchJump: number | null
  /** 交接后往回走的最大距离（>0 表示「跳回去再走」） */
  reversal: number
  finalTop: number | null
}

const runFlip = (page: any): Promise<FlipRun> =>
  page.evaluate(async () => {
    const flip = document.querySelector('#f') as any
    const ORDER: number[] = (window as any).__ORDER
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const el0 = () => (flip.shadowRoot as ShadowRoot).querySelector('[data-k="0"]') as HTMLElement | null

    flip.order = [...ORDER]
    await wait(600)

    const t0 = performance.now()
    const samples: Array<{ t: number; top: number; lay: number }> = []
    let running = true
    const loop = () => {
      const el = el0()
      if (el) {
        samples.push({
          t: Math.round(performance.now() - t0),
          top: +el.getBoundingClientRect().top.toFixed(2),
          // 布局位不受 transform 影响：布局没变而 top 突变 = 动画本身不连续
          lay: el.offsetTop
        })
      }
      if (running) requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)

    flip.order = [1, 2, 3, 4, 0]
    await wait(60)
    const secondAt = Math.round(performance.now() - t0)
    flip.order = [2, 3, 4, 0, 1]

    await wait(600)
    running = false
    await wait(60)

    const finalLay = samples[samples.length - 1].lay
    let switchIdx = -1
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].t >= secondAt && samples[i].lay === finalLay) {
        switchIdx = i
        break
      }
    }

    const switchJump =
      switchIdx > 0 ? +(samples[switchIdx].top - samples[switchIdx - 1].top).toFixed(2) : null

    let reversal = 0
    if (switchIdx >= 0 && switchIdx < samples.length - 1) {
      const dir = Math.sign(samples[samples.length - 1].top - samples[switchIdx].top) || 1
      for (let i = switchIdx + 1; i < samples.length; i++) {
        const back = -(samples[i].top - samples[i - 1].top) * dir
        if (back > reversal) reversal = back
      }
    }

    return {
      secondAt,
      switchAt: switchIdx >= 0 ? samples[switchIdx].t : -1,
      frames: samples.length,
      switchJump,
      reversal: +reversal.toFixed(2),
      finalTop: samples.length ? samples[samples.length - 1].top : null
    }
  })

test('FLIP 连续重排：交接帧不跳、不往回走（新动画起点按当前屏幕位置接上）', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'flip')

  const runs: FlipRun[] = []
  for (let i = 0; i < 3; i++) runs.push(await runFlip(page))

  for (const [i, r] of runs.entries()) {
    expect(r.frames, `run#${i} 采样帧数`).toBeGreaterThan(10)
    expect(r.switchAt, `run#${i} 找到交接帧`).toBeGreaterThan(0)
    // 一帧的位移约 3~5px；几十 px 的跳变说明起点用了带旧动画偏移的读数
    expect(Math.abs(r.switchJump ?? 0), `run#${i} 交接帧位移差`).toBeLessThanOrEqual(8)
    expect(r.reversal, `run#${i} 交接后回退距离`).toBeLessThanOrEqual(4)
  }

  // 三次运行的终态位置一致（重排收敛到同一布局）
  expect(new Set(runs.map((r) => r.finalTop)).size).toBe(1)

  expect(errors).toEqual([])
})
