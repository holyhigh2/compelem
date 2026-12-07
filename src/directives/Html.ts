import { isBlank, isElement, isNil, isNumber, isString, kebabCase } from "myfx";
import { CompElem } from "../CompElem";
import { DefinitionTagMap } from "../constants";
import { directive } from "../directive/index";
import { EnterPointType } from "../types";
import { DomUtil, showError } from "../utils";
import { setHTML } from "../render/safe-html";

const EXP_TAG_CONVERT = /(<\/?)\s*([A-Z][A-Za-z0-9]*)([\s>])/gm
/**
 * 属性区扫描：**引号段原样跳过**，只对引号外的属性名做 kebab 化。
 *
 */
const EXP_ATTR_SCAN = /("[^"]*"|'[^']*')|(\s+)([\.?@*])?((?:[a-zA-Z]*[A-Z][^\s<>="']+))(?=[\s=>/])/gm
/**
 * 必须保留驼峰的 SVG 属性名：`viewBox` → `view-box` 会让 SVG 直接失去坐标系统。
 * （HTML 里不区分大小写，只有 SVG 需要白名单）
 */
const SVG_CAMEL_ATTRS = new Set([
  'viewBox', 'preserveAspectRatio', 'gradientUnits', 'gradientTransform', 'spreadMethod',
  'patternUnits', 'patternContentUnits', 'patternTransform', 'clipPathUnits',
  'maskUnits', 'maskContentUnits', 'markerWidth', 'markerHeight', 'markerUnits',
  'refX', 'refY', 'startOffset', 'textLength', 'lengthAdjust', 'pathLength',
  'baseFrequency', 'numOctaves', 'keyPoints', 'keyTimes', 'keySplines',
  'repeatCount', 'repeatDur', 'calcMode', 'attributeName', 'attributeType',
  'stdDeviation', 'filterUnits', 'primitiveUnits', 'tableValues', 'diffuseConstant',
  'specularConstant', 'specularExponent', 'surfaceScale', 'limitingConeAngle',
  'xChannelSelector', 'yChannelSelector', 'zoomAndPan', 'crossOrigin'
])
// 属性值感知：引号内的 > 不算标签结束，匹配不到闭合 > 的残缺片段原样保留
const EXP_TAG_SEGMENT = /<(?:"[^"]*"|'[^']*'|[^"'>])*>/gm
const HAS_UPPER_RE = /[A-Z]/

function convertHTML(html: string): string {
  // 非字符串入参不能走 `html + ''`：函数/对象会被字符串化后写进 DOM（函数源码泄漏）
  if (!isString(html)) {
    if (isNumber(html)) return String(html)
    if (process.env.DEV && !isNil(html)) {
      showError('html - expects a string, non-string value is rendered as empty')
    }
    return ''
  }
  if (!HAS_UPPER_RE.test(html)) return html
  //attr convert：仅限标签内的属性区，引号段与 SVG 驼峰属性原样保留
  html = html.replace(EXP_TAG_SEGMENT, (tag: string) => {
    return tag.replace(EXP_ATTR_SCAN, (all: string, quoted: string, space: string, prefix: string, name: string) => {
      if (quoted !== undefined) return quoted
      if (SVG_CAMEL_ATTRS.has(name)) return all
      return `${space}${prefix ?? ''}${kebabCase(name)}`
    })
  })
  //tag convert
  html = html.replace(EXP_TAG_CONVERT, (a: string, b: string, c: string, d: string) => {
    let tag = DefinitionTagMap[c]
    if (tag === undefined) {
      showError(`html - unknown component tag <${c}>, kept as-is (class-name registration is minification-sensitive; use a kebab-case tag or the compiler's static conversion)`)
      tag = c
    }
    return b + tag + d
  })
  return html
}

// 惰性创建：模块顶层 `document.createElement` 是一条副作用，会让打包器把本模块
// （以及它链到的 directive/render/CompElem）整体保留，`sideEffects: false` 失效
let compiler: HTMLTemplateElement | undefined
let startNodeMap = new WeakMap()
/**
 * 向元素/文本中插入指定HTML内容
 * 注意，应用该指令的元素内部不应再出现表达式，否则会导致异常显示
 * @param htmlStr html内容
 */
export const html = /*#__PURE__*/ directive(function Html(htmlStr?: string) {
  return (pointNode: Node, newArgs: any[], oldArgs: any[] | undefined) => {
    if (oldArgs && newArgs[0] == oldArgs[0]) return
    if (isNil(newArgs[0])) return

    if (isElement(pointNode)) {
      // 覆盖前先销毁旧内容里的嵌套组件：innerHTML 只摘节点，实例的 effect / 监听 /
      // 资源会留在原地（`html()` 的入参本就支持组件标签）
      DomUtil.clear(pointNode)
      setHTML(pointNode, convertHTML(newArgs[0]))
    } else {
      let startNode = startNodeMap.get(pointNode)
      if (!startNode) {
        startNode = document.createTextNode('')
        pointNode.parentNode?.insertBefore(startNode, pointNode)
        startNodeMap.set(pointNode, startNode)
      }
      compiler ??= document.createElement('template')
      setHTML(compiler, convertHTML(newArgs[0]));
      if (!isBlank(oldArgs)) {
        // 同理：旧片段里的组件要在摘除前逐个销毁
        let n = startNode.nextSibling
        while (n && n !== pointNode) {
          const next = n.nextSibling
          if (n.nodeType === Node.ELEMENT_NODE) {
            // 文本位的根节点本身可能就是组件：`DomUtil.clear` 只扫描子节点，
            // 根是 CompElem 时不会 destroy，实例的 effect / 监听 / 资源会留下
            try {
              if (n instanceof CompElem) n.destroy()
            } finally {
              DomUtil.clear(n as Element)
            }
          }
          n = next
        }
        DomUtil.remove(startNode, pointNode)
      }
      (pointNode as HTMLElement).before(compiler.content.cloneNode(true))
    }
  };
}, [EnterPointType.TAG, EnterPointType.TEXT, EnterPointType.SLOT])