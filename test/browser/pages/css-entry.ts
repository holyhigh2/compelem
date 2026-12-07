// css 入参契约：CssTemplate / CSSStyleSheet 是唯二入口，裸字符串静默忽略
import { Csscope, CssTemplate, CompElem, TRANSITION_CSS, csscope, getBaseSheets, getDefaultCss, setDefaults } from 'compelem'

;(window as any).__cssEntryApi = {
  Csscope,
  CssTemplate,
  CompElem,
  TRANSITION_CSS,
  csscope,
  getBaseSheets,
  getDefaultCss,
  setDefaults
}
;(window as any).__ready = true
