import type { JSONContent } from '@tiptap/react'

const CJK_RANGE = '\\u3400-\\u9fff\\uf900-\\ufaff'
const CJK_RE = new RegExp(`[${CJK_RANGE}]`)
const CJK_SPACE_RANGE = `${CJK_RANGE}，。！？；：、“”‘’（）《》〈〉…—`

const isCjk = (ch: string | undefined) => Boolean(ch && CJK_RE.test(ch))

const HALF_TO_FULL: Record<string, string> = {
  ',': '，',
  '.': '。',
  ';': '；',
  ':': '：',
  '?': '？',
  '!': '！',
}

/** 省略号 / 破折号先归一，否则三个点会被逐点当成句号处理成「。..」 */
function normalizeRuns(line: string): string {
  return line
    .replace(/\.{3,9}/g, (match, offset: number, source: string) => {
      const prev = source[offset - 1]
      const next = source[offset + match.length]
      return isCjk(prev) || isCjk(next) ? '……' : match
    })
    .replace(/…{2,}/g, '……')
    .replace(/(?<!-)--(?!-)/g, '——')
}

/**
 * 一键排版：把从别处粘进来的稿子整理成中文小说的常见格式。
 * 只做低风险的清理——段首空白、汉字间空格、中文语境里的半角标点、直引号、省略号。
 */
export function normalizeManuscript(input: string): string {
  const text = String(input || '').replace(/\r\n?/g, '\n')
  const lines = text.split('\n').map((line) => line.replace(/^[ \t\u3000]+/, '').replace(/[ \t\u3000]+$/, ''))

  const cleaned = lines.map((line) => {
    let out = normalizeRuns(line)
    // 汉字与中文标点之间被输入法或复制带进来的空格
    for (let i = 0; i < 3; i += 1) {
      const next = out.replace(new RegExp(`([${CJK_SPACE_RANGE}])[ \\t]+([${CJK_SPACE_RANGE}])`, 'g'), '$1$2')
      if (next === out) break
      out = next
    }
    return out
  })

  const result: string[] = []
  let blank = 0
  for (const line of cleaned) {
    if (!line) {
      blank += 1
      if (blank > 1) continue
    } else {
      blank = 0
    }
    result.push(fixPunctuation(line))
  }
  return result.join('\n').trim()
}

function fixPunctuation(line: string): string {
  if (!line) return ''
  let out = ''
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    const prev = out[out.length - 1]
    const next = line[i + 1]
    const mapped = HALF_TO_FULL[ch]
    if (mapped && (isCjk(prev) || isCjk(next))) {
      out += mapped
      continue
    }
    if (ch === '(' && isCjk(next)) {
      out += '（'
      continue
    }
    if (ch === ')' && isCjk(prev)) {
      out += '）'
      continue
    }
    out += ch
  }

  // 直引号成对换成中文引号（每段重新配对，避免跨段错位）
  let open = true
  out = out.replace(/"/g, () => {
    const quote = open ? '“' : '”'
    open = !open
    return quote
  })
  return out
}

/** 按行拆段：中文小说一段一行，空行只是视觉分隔 */
export function paragraphsToDoc(text: string): JSONContent {
  const paragraphs = String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return {
    type: 'doc',
    content: paragraphs.length
      ? paragraphs.map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
      : [{ type: 'paragraph' }],
  }
}
