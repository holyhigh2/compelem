import { expect, test } from '@playwright/test'
import { open, watchErrors } from './helpers'

test('css 入参契约：预设常量是 CssTemplate、setDefaults 转 sheet、静态 getter 共享、裸字符串被忽略', async ({ page }) => {
  const errors = watchErrors(page)
  await open(page, 'css-entry')

  const steps = await page.evaluate(() => {
    const { Csscope, CssTemplate, CompElem, TRANSITION_CSS, csscope, getBaseSheets, getDefaultCss, setDefaults } = (
      window as any
    ).__cssEntryApi

    // A) 预设常量是 CssTemplate，不是裸字符串
    const presetIsTemplate = TRANSITION_CSS instanceof CssTemplate
    const presetHasFade = TRANSITION_CSS.getCssText().includes('.ce-fade-enter-active')

    // B) setDefaults 收 CssTemplate → 转成一张 sheet
    setDefaults({ css: [TRANSITION_CSS] })
    const defaults = getDefaultCss()

    // C) 静态 css getter 收 CssTemplate（csscope 路径）
    class ProbeComp extends CompElem {}
    Object.defineProperty(ProbeComp, 'css', {
      get() {
        return [TRANSITION_CSS]
      },
      configurable: true
    })
    csscope(Csscope.INNER)(ProbeComp, 'css', Object.getOwnPropertyDescriptor(ProbeComp, 'css'))
    const base = getBaseSheets(ProbeComp)

    // D) 样式真的生效
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = host.attachShadow({ mode: 'open' })
    root.adoptedStyleSheets = [base[base.length - 1]]
    root.innerHTML = '<p class="ce-fade-enter-active">x</p><p class="ce-scale-enter-from">y</p>'
    const [p1, p2] = [...root.querySelectorAll('p')] as HTMLElement[]

    // E) 裸字符串不被接受（静默忽略，不产生新的 sheet）
    class StrComp extends CompElem {}
    Object.defineProperty(StrComp, 'css', {
      get() {
        return ['.ce-fade-enter-active{opacity:0}']
      },
      configurable: true
    })
    csscope(Csscope.INNER)(StrComp, 'css', Object.getOwnPropertyDescriptor(StrComp, 'css'))
    const strBase = getBaseSheets(StrComp)

    return {
      presetIsTemplate,
      presetHasFade,
      defaultsCount: defaults.length,
      defaultsIsSheet: defaults[0] instanceof CSSStyleSheet,
      defaultsRuleCount: defaults[0] ? defaults[0].cssRules.length : -1,
      baseSheetCount: base.length,
      baseSheetShared: base[base.length - 1] === defaults[0],
      transitionProp: getComputedStyle(p1).transitionProperty,
      scaleOpacity: getComputedStyle(p2).opacity,
      stringIgnored: strBase.length === defaults.length
    }
  })

  expect(steps.presetIsTemplate).toBe(true)
  expect(steps.presetHasFade, '预设里含 fade 契约类').toBe(true)
  expect(steps.defaultsCount).toBe(1)
  expect(steps.defaultsIsSheet).toBe(true)
  expect(steps.defaultsRuleCount).toBeGreaterThan(0)
  expect(steps.baseSheetCount).toBeGreaterThan(0)
  expect(steps.baseSheetShared, '静态 getter 复用 setDefaults 的同一张 sheet').toBe(true)
  expect(steps.transitionProp).toContain('opacity')
  expect(steps.scaleOpacity).toBe('0')
  expect(steps.stringIgnored, '裸字符串不入表').toBe(true)

  expect(errors).toEqual([])
})
