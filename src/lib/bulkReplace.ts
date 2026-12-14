import type { JSONContent } from '@tiptap/react'

// mention 是原子节点，文本属性是人物 id，不能被替换正文误伤
const SKIP_TYPES = new Set(['mention'])

export interface DocFindResult {
  count: number
  snippet: string
}

function fold(text: string, caseSensitive: boolean) {
  return caseSensitive ? text : text.toLowerCase()
}

function sliceSnippet(text: string, index: number, length: number) {
  const start = Math.max(0, index - 12)
  const end = Math.min(text.length, index + length + 18)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\n+/g, ' ')}${end < text.length ? '…' : ''}`
}

export function findInDoc(doc: JSONContent | null | undefined, needle: string, caseSensitive = false): DocFindResult {
  if (!doc || !needle) return { count: 0, snippet: '' }
  const pin = fold(needle, caseSensitive)
  let count = 0
  let snippet = ''

  const walk = (node: JSONContent) => {
    if (node.type === 'text' && typeof node.text === 'string') {
      const hay = fold(node.text, caseSensitive)
      let from = 0
      for (;;) {
        const index = hay.indexOf(pin, from)
        if (index < 0) break
        count += 1
        if (!snippet) snippet = sliceSnippet(node.text, index, needle.length)
        from = index + Math.max(1, pin.length)
      }
      return
    }
    if (SKIP_TYPES.has(node.type || '')) return
    if (Array.isArray(node.content)) for (const child of node.content) walk(child)
  }

  walk(doc)
  return { count, snippet }
}

export interface DocReplaceResult {
  doc: JSONContent
  count: number
}

export function replaceInDoc(
  doc: JSONContent,
  needle: string,
  replacement: string,
  caseSensitive = false,
): DocReplaceResult {
  if (!needle) return { doc, count: 0 }
  const pin = fold(needle, caseSensitive)
  let count = 0

  const walk = (node: JSONContent): JSONContent => {
    if (node.type === 'text' && typeof node.text === 'string') {
      const hay = fold(node.text, caseSensitive)
      let from = 0
      let out = ''
      let hits = 0
      for (;;) {
        const index = hay.indexOf(pin, from)
        if (index < 0) break
        out += node.text.slice(from, index) + replacement
        from = index + Math.max(1, pin.length)
        hits += 1
      }
      if (!hits) return node
      count += hits
      return { ...node, text: out + node.text.slice(from) }
    }
    if (SKIP_TYPES.has(node.type || '') || !Array.isArray(node.content)) return node
    let changed = false
    const content = node.content.map((child) => {
      const next = walk(child)
      if (next !== child) changed = true
      return next
    })
    return changed ? { ...node, content } : node
  }

  const next = walk(doc)
  return { doc: count ? next : doc, count }
}