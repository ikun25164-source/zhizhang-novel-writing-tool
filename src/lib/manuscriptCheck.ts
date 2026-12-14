import type { ChapterContent, ChapterMeta } from '../types'
import { countWords } from './utils'

// 体检阈值：低于 300 字算过短，高于 8000 字提示可拆分
export const SHORT_CHAPTER_WORDS = 300
export const LONG_CHAPTER_WORDS = 8000

export type CheckCategory = 'structure' | 'duplicate' | 'punct' | 'quote'

export interface CheckIssue {
  id: string
  category: CheckCategory
  chapterId: string
  chapterTitle: string
  type: string
  title: string
  detail: string
  snippet: string
  count: number
}

export interface CheckStats {
  chapters: number
  words: number
  average: number
  longest: { title: string; words: number } | null
  shortest: { title: string; words: number } | null
}

export interface CheckReport {
  stats: CheckStats
  issues: CheckIssue[]
  totals: Record<CheckCategory, number>
}

const CJK = /[\u3400-\u9fff\uf900-\ufaff]/
const HALF_PUNCT = new Set([',', '.', '?', '!', ':', ';', '(', ')'])
const TYPE_ORDER = [
  'empty',
  'title-empty',
  'short',
  'long',
  'title-dup',
  'dup-para',
  'half-punct',
  'lead-space',
  'repeat-punct',
  'ellipsis',
  'straight-quote',
  'quote-pair',
]
const TYPE_CATEGORY: Record<string, CheckCategory> = {
  empty: 'structure',
  'title-empty': 'structure',
  short: 'structure',
  long: 'structure',
  'title-dup': 'structure',
  'dup-para': 'duplicate',
  'half-punct': 'punct',
  'lead-space': 'punct',
  'repeat-punct': 'punct',
  ellipsis: 'punct',
  'straight-quote': 'quote',
  'quote-pair': 'quote',
}
const TYPE_TITLE: Record<string, string> = {
  empty: '空章',
  'title-empty': '标题为空',
  short: '章节过短',
  long: '章节过长',
  'title-dup': '标题重复',
  'dup-para': '段落重复',
  'half-punct': '半角标点',
  'lead-space': '段首空格',
  'repeat-punct': '重复标点',
  ellipsis: '省略号不规范',
  'straight-quote': '直引号',
  'quote-pair': '引号不配对',
}

function clip(text: string, index: number, pad = 10, length = 28) {
  const start = Math.max(0, index - pad)
  const end = Math.min(text.length, index + length)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\n+/g, ' ')}${end < text.length ? '…' : ''}`
}

function isCjk(char: string | undefined) {
  return Boolean(char) && CJK.test(char as string)
}

function countMatches(text: string, re: RegExp) {
  let count = 0
  let first = -1
  for (const match of text.matchAll(re)) {
    count += 1
    if (first < 0) first = match.index ?? 0
  }
  return { count, first }
}

// 在整章纯文本里找半角标点；数字小数点、英文单词内部的符号不算
function scanHalfPunct(text: string) {
  let count = 0
  let first = -1
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (!HALF_PUNCT.has(char)) continue
    const prev = text[i - 1]
    const next = text[i + 1]
    if (char === '.' && (prev === '.' || next === '.')) continue
    if (char === '.' && /\d/.test(prev || '') && /\d/.test(next || '')) continue
    if (isCjk(prev) || isCjk(next)) {
      count += 1
      if (first < 0) first = i
    }
  }
  return { count, first }
}

// ASCII 省略号：三个及以上英文点，或单个 …（中文规范是 ……）
function scanEllipsis(text: string) {
  const dots = countMatches(text, /\.{3,}/g)
  if (dots.count) return dots
  return countMatches(text, /(?<!…)…(?!…)/g)
}

// 直引号：只统计紧邻中文的 ASCII 双引号，避免误伤英文原文
function scanStraightQuote(text: string) {
  let count = 0
  let first = -1
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== '"') continue
    if (isCjk(text[i - 1]) || isCjk(text[i + 1])) {
      count += 1
      if (first < 0) first = i
    }
  }
  return { count, first }
}

export function checkManuscript(
  chapters: ChapterMeta[],
  contents: Record<string, ChapterContent>,
): CheckReport {
  const issues: CheckIssue[] = []
  const chapterIndex = new Map(chapters.map((chapter, index) => [chapter.id, index]))
  const infos = chapters.map((chapter) => {
    const content = contents[chapter.id]
    const plainText = content?.plainText || ''
    return {
      chapter,
      plainText,
      words: plainText ? countWords(plainText) : 0,
      paragraphs: plainText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    }
  })

  const push = (
    info: (typeof infos)[number],
    type: string,
    detail: string,
    snippet = '',
    count = 1,
  ) => {
    issues.push({
      id: `${type}-${info.chapter.id}-${issues.length}`,
      category: TYPE_CATEGORY[type] || 'structure',
      chapterId: info.chapter.id,
      chapterTitle: info.chapter.title || '未命名章节',
      type,
      title: TYPE_TITLE[type] || type,
      detail,
      snippet,
      count,
    })
  }

  // 1) 结构与标题
  const titleGroups = new Map<string, typeof infos>()
  for (const info of infos) {
    const title = info.chapter.title.trim()
    if (!title) {
      push(info, 'title-empty', '章节没有标题，目录里会显示为未命名')
    } else {
      const group = titleGroups.get(title) || []
      group.push(info)
      titleGroups.set(title, group)
    }

    if (info.words === 0) {
      push(info, 'empty', '本章还没有正文')
    } else if (info.words < SHORT_CHAPTER_WORDS) {
      push(info, 'short', `仅 ${info.words} 字，低于 ${SHORT_CHAPTER_WORDS} 字`, clip(info.plainText, 0, 0, 24), 1)
    } else if (info.words > LONG_CHAPTER_WORDS) {
      push(
        info,
        'long',
        `${info.words} 字，超过 ${LONG_CHAPTER_WORDS} 字，可考虑拆成两章`,
        clip(info.plainText, 0, 0, 24),
        1,
      )
    }
  }
  for (const [, group] of titleGroups) {
    if (group.length < 2) continue
    group.slice(1).forEach((info) => {
      push(info, 'title-dup', `全书共 ${group.length} 章使用同一标题`)
    })
  }

  // 2) 重复段落：忽略所有空白后完全一致，长度至少 20 字
  const paragraphMap = new Map<
    string,
    Array<{ info: (typeof infos)[number]; index: number; text: string }>
  >()
  for (const info of infos) {
    info.paragraphs.forEach((text, index) => {
      const key = text.replace(/\s+/g, '')
      if (key.length < 20) return
      const list = paragraphMap.get(key) || []
      list.push({ info, index, text })
      paragraphMap.set(key, list)
    })
  }
  let dupGroups = 0
  for (const [, list] of paragraphMap) {
    if (list.length < 2 || dupGroups >= 30) continue
    dupGroups += 1
    const first = list[0]
    list.slice(1).forEach((item) => {
      push(
        item.info,
        'dup-para',
        `与《${first.info.chapter.title}》第 ${first.index + 1} 段重复，全文共 ${list.length} 处`,
        clip(item.text, 0, 0, 30),
        1,
      )
    })
  }

  // 3) 标点
  for (const info of infos) {
    if (!info.plainText) continue
    const half = scanHalfPunct(info.plainText)
    if (half.count) {
      push(
        info,
        'half-punct',
        `本章 ${half.count} 处半角标点，建议改成全角`,
        half.first >= 0 ? clip(info.plainText, half.first) : '',
        half.count,
      )
    }

    const lead = info.plainText
      .split('\n')
      .map((line, index) => ({ line, index }))
      .filter(({ line }) => /^[\u3000]|^ {2,}/.test(line))
    if (lead.length) {
      push(
        info,
        'lead-space',
        `本章 ${lead.length} 段开头有多余空格，缩进建议交给排版设置`,
        clip(lead[0].line, 0, 0, 24),
        lead.length,
      )
    }

    const repeat = countMatches(info.plainText, /([，。！？；：、])\1+/g)
    if (repeat.count) {
      push(
        info,
        'repeat-punct',
        `本章 ${repeat.count} 处连续重复标点`,
        clip(info.plainText, repeat.first),
        repeat.count,
      )
    }

    const ellipsis = scanEllipsis(info.plainText)
    if (ellipsis.count) {
      push(
        info,
        'ellipsis',
        `本章 ${ellipsis.count} 处省略号不是「……」`,
        clip(info.plainText, ellipsis.first),
        ellipsis.count,
      )
    }

    const straight = scanStraightQuote(info.plainText)
    if (straight.count) {
      push(
        info,
        'straight-quote',
        `本章 ${straight.count} 处直引号，建议改用「“ ”」`,
        straight.first >= 0 ? clip(info.plainText, straight.first) : '',
        straight.count,
      )
    }
  }

  // 4) 引号配对
  for (const info of infos) {
    const open = countMatches(info.plainText, /“/g).count
    const close = countMatches(info.plainText, /”/g).count
    const cornerOpen = countMatches(info.plainText, /「/g).count
    const cornerClose = countMatches(info.plainText, /」/g).count
    const diff = Math.abs(open - close) + Math.abs(cornerOpen - cornerClose)
    if (!diff) continue
    const parts: string[] = []
    if (open !== close) parts.push(`“ ${open} 个 / ” ${close} 个`)
    if (cornerOpen !== cornerClose) parts.push(`「 ${cornerOpen} 个 / 」 ${cornerClose} 个`)
    const firstIndex = Math.max(info.plainText.indexOf('“'), info.plainText.indexOf('「'))
    push(
      info,
      'quote-pair',
      `本章引号数量不一致：${parts.join('，')}`,
      firstIndex >= 0 ? clip(info.plainText, firstIndex) : clip(info.plainText, 0, 0, 24),
      diff,
    )
  }

  issues.sort((a, b) => {
    const ca = chapterIndex.get(a.chapterId) ?? 0
    const cb = chapterIndex.get(b.chapterId) ?? 0
    if (ca !== cb) return ca - cb
    const ia = TYPE_ORDER.indexOf(a.type)
    const ib = TYPE_ORDER.indexOf(b.type)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
  })

  const words = infos.reduce((sum, info) => sum + info.words, 0)
  const nonEmpty = infos.filter((info) => info.words > 0)
  const longest = infos.reduce<(typeof infos)[number] | null>(
    (best, info) => (!best || info.words > best.words ? info : best),
    null,
  )
  const shortest = nonEmpty.reduce<(typeof infos)[number] | null>(
    (best, info) => (!best || info.words < best.words ? info : best),
    null,
  )

  const totals: Record<CheckCategory, number> = { structure: 0, duplicate: 0, punct: 0, quote: 0 }
  for (const issue of issues) totals[issue.category] += 1

  return {
    stats: {
      chapters: chapters.length,
      words,
      average: chapters.length ? Math.round(words / chapters.length) : 0,
      longest: longest ? { title: longest.chapter.title || '未命名章节', words: longest.words } : null,
      shortest: shortest
        ? { title: shortest.chapter.title || '未命名章节', words: shortest.words }
        : null,
    },
    issues,
    totals,
  }
}