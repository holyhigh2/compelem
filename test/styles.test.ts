import { describe, expect, it } from 'vitest'
import { normalizeStyle } from '../src/directives/Styles'

describe('normalizeStyle - 字符串声明解析', () => {
  it('基础声明按 ; 拆分并 trim', () => {
    expect(normalizeStyle(' color : red ; margin-top: 4px ; ')).toEqual({
      color: { value: 'red', important: false },
      'margin-top': { value: '4px', important: false },
    })
  })

  it('括号内的分号不切分（url(data:…;base64,…)）', () => {
    const rs = normalizeStyle(
      "background-image: url(data:image/svg+xml;base64,PHN2Zy8+); color: blue",
    )
    expect(Object.keys(rs)).toEqual(['background-image', 'color'])
    expect(rs['background-image'].value).toBe('url(data:image/svg+xml;base64,PHN2Zy8+)')
    expect(rs.color.value).toBe('blue')
  })

  it('引号内的分号不切分（content: "a;b"）', () => {
    const rs = normalizeStyle(`content: "a;b"; color: red`)
    expect(Object.keys(rs)).toEqual(['content', 'color'])
    expect(rs.content.value).toBe('"a;b"')
  })

  it('串形式的 !important 拆进 important 字段', () => {
    expect(normalizeStyle('color: red !important')).toEqual({
      color: { value: 'red', important: true },
    })
    expect(normalizeStyle('color: red ! important ;')).toEqual({
      color: { value: 'red', important: true },
    })
  })

  it('嵌套括号 + 引号混合', () => {
    const rs = normalizeStyle(`background: url("a;b.png") center/cover; padding: 2px`)
    expect(Object.keys(rs)).toEqual(['background', 'padding'])
    expect(rs.background.value).toBe('url("a;b.png") center/cover')
  })

  it('空串 / 只有分号 / 缺冒号的声明被忽略', () => {
    expect(normalizeStyle('')).toEqual({})
    expect(normalizeStyle(';; ;')).toEqual({})
    expect(normalizeStyle('color')).toEqual({})
    expect(normalizeStyle(': red')).toEqual({})
  })

  it('对象形式保持原语义，数值型长度补 px', () => {
    expect(normalizeStyle({ marginTop: 4, color: 'red' })).toEqual({
      'margin-top': { value: '4px', important: false },
      color: { value: 'red', important: false },
    })
  })

  it('数组形式后者覆盖前者', () => {
    expect(normalizeStyle(['color: red', { color: 'blue' }]).color.value).toBe('blue')
  })
})
