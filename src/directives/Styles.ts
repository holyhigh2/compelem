import { each, isNil, isNumber, isNumeric, isObject, isString, kebabCase } from "myfx";
import { directive } from "../directive/index";
import { EnterPointType, StyleValueObjectType, StyleValueType } from "../types";
import { applyStyleDiff } from "../utils";

const KeyCache = new Map();
const OldKeys = new WeakMap<Node, Set<string>>();
//已应用样式值缓存（值级diff用：跳过未变更项的CSSOM写入）
const OldValues = new WeakMap<Node, Record<string, string>>();

const LENGTH_PROPS = new Set([
  // size
  'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
  // padding & margin
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  // border
  'border-width', 'border-radius', 'outline-width', 'outline-offset',
  // position
  'top', 'right', 'bottom', 'left',
  'inset', 'inset-block', 'inset-inline', 'inset-block-start', 'inset-block-end',
  'inset-inline-start', 'inset-inline-end',
  // font
  'font-size', 'letter-spacing', 'word-spacing', 'text-indent',
  // layout
  'gap', 'row-gap', 'column-gap',
  'grid-gap', 'grid-row-gap', 'grid-column-gap',
  'flex-basis', 'border-spacing', 'column-width', 'column-gap',
  // 逻辑属性
  'block-size', 'inline-size', 'min-block-size', 'min-inline-size',
  'max-block-size', 'max-inline-size', 'padding-block', 'padding-inline',
  'margin-block', 'margin-inline', 'border-block-width', 'border-inline-width',
]);

function parseValue(sv: StyleValueType): StyleValueObjectType | undefined {
  if (isNil(sv) || sv === '') return undefined
  let rs: StyleValueObjectType = { value: '' }
  if (isObject(sv)) {
    rs = { ...(sv as StyleValueObjectType) }
  } else if (isString(sv) || isNumber(sv)) {
    rs.value = sv
    rs.important = false
  } else {
    return undefined
  }
  return rs
}

/**
 * 按顶层 `;` 切分声明串：忽略括号内与引号内的分号。
 *
 * `background: url(data:image/svg+xml;base64,…)`、`content: "a;b"` 这类值里的分号
 * 不属于声明分隔符，裸 `split(';')` 会把一条声明切成两条废声明。
 */
function splitDeclarations(text: string): string[] {
  const out: string[] = []
  let buf = ''
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      buf += ch
      if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === '(') depth++
    else if (ch === ')' && depth > 0) depth--
    if (ch === ';' && depth === 0) {
      out.push(buf)
      buf = ''
      continue
    }
    buf += ch
  }
  if (buf.trim()) out.push(buf)
  return out
}

/** 串形式里的 `!important` 尾缀拆到 `important`，值里不留 */
const IMPORTANT_RE = /\s*!\s*important\s*$/i

/** 样式集合的入参形态：串 / 对象（值可为 number 与 `{value, important}`）/ 数组 */
export type StyleInput = string | Record<string, StyleValueType> | Array<string | Record<string, StyleValueType>>

export function normalizeStyle(val: StyleInput) {
  let rs: Record<string, StyleValueObjectType> = {};
  if (isString(val)) {
    const trimmed = val.trim();
    if (trimmed) {
      splitDeclarations(trimmed).forEach(rule => {
        const colonIndex = rule.indexOf(':');
        if (colonIndex <= 0) return
        const key = rule.slice(0, colonIndex).trim();
        if (!key) return
        let rawVal = rule.slice(colonIndex + 1).trim();
        let important = false
        if (IMPORTANT_RE.test(rawVal)) {
          important = true
          rawVal = rawVal.replace(IMPORTANT_RE, '').trim()
        }
        if (!rawVal) return
        const pv = parseValue(rawVal);
        if (!pv) return
        pv.important = important
        rs[key] = pv;
      });
    }
    return rs;
  }

  let tmp: Record<string, any> = {}
  if (Array.isArray(val)) {
    for (const item of val) {
      const normalizedItem = normalizeStyle(item);
      Object.assign(tmp, normalizedItem);
    }
  } else if (isObject(val)) {
    tmp = val;
  }

  each(tmp, (v, k) => {
    let nk = normalizeKey(k)
    let nv = parseValue(v)
    if (!nv) return

    if (LENGTH_PROPS.has(nk) && !nk.startsWith('--') && isNumeric(nv.value)) {
      nv.value = nv.value + 'px';
    }
    rs[nk] = nv
  })

  return rs;
}

function normalizeKey(key: string) {
  if (key.startsWith('--')) {
    return key;
  }
  if (KeyCache.has(key)) {
    return KeyCache.get(key);
  }

  const result = kebabCase(key)
  // 键名可能来自业务侧动态拼出的样式名：加个上限兜底，防长命进程里表无限增长
  if (KeyCache.size > 512) KeyCache.clear()
  KeyCache.set(key, result);
  return result;
}
/**
 * 根据变量内容设置元素样式
 * @param styles 对象/字符串
 */
export const styles = /*#__PURE__*/ directive(function Styles(style: StyleInput) {
  return (pointNode: Node, newArgs: any[], oldArgs: any[] | undefined) => {
    applyStyleDiff(pointNode as HTMLElement, OldKeys, OldValues, normalizeStyle(newArgs[0]));
  }
}, [EnterPointType.TAG])
