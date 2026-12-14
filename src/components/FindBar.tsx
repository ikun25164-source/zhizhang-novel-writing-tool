import { useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react'
import { searchHighlightKey } from '../lib/tiptap'
import { useApp } from '../store'

interface Match {
  from: number
  to: number
}

function collectMatches(editor: Editor, term: string): Match[] {
  const matches: Match[] = []
  const needle = term.toLowerCase()
  if (!needle) return matches
  editor.state.doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    const hay = node.text.toLowerCase()
    let index = hay.indexOf(needle)
    while (index >= 0) {
      matches.push({ from: pos + index, to: pos + index + needle.length })
      index = hay.indexOf(needle, index + Math.max(1, needle.length))
    }
  })
  return matches
}

export default function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [active, setActive] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const findRef = useRef<HTMLInputElement>(null)
  const toast = useApp((s) => s.toast)

  useEffect(() => {
    findRef.current?.focus()
    findRef.current?.select()
  }, [])

  // 焦点可能落在替换按钮或正文里，Esc 统一在捕获阶段处理。
  // 监听器只注册一次：Esc 会先被方向键导航挪走焦点，由此触发的重渲染
  // 如果重建监听器，事件正好从"已移除、还没重新挂上"的缝隙里穿过去。
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (document.querySelector('.modal-mask')) return
      event.preventDefault()
      event.stopPropagation()
      editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, ''))
      closeRef.current()
      editor.commands.focus()
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [editor])

  // 正文变化后重新统计命中数（替换、撤销、手动编辑都会触发）
  useEffect(() => {
    const update = () => setTick((value) => value + 1)
    editor.on('transaction', update)
    return () => {
      editor.off('transaction', update)
    }
  }, [editor])

  const matches = useMemo(() => collectMatches(editor, term), [editor, term, tick])

  // 词条变化只更新高亮，不抢焦点：否则在输入框里敲第一个字就会被拽回正文
  useEffect(() => {
    setActive(null)
    editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, term))
  }, [term, editor])

  useEffect(() => {
    if (active !== null && active >= matches.length) setActive(null)
  }, [matches.length, active])

  const close = () => {
    editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, ''))
    onClose()
    editor.commands.focus()
  }

  const goto = (step: 1 | -1) => {
    if (!matches.length) return
    const base = active === null ? (step === 1 ? -1 : 0) : active
    const target = (base + step + matches.length) % matches.length
    const match = matches[target]
    setActive(target)
    editor.chain().focus().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run()
  }

  const replaceCurrent = () => {
    if (!matches.length) return
    const match = matches[active === null ? 0 : Math.min(active, matches.length - 1)]
    if (!match) return
    editor
      .chain()
      .focus()
      .insertContentAt({ from: match.from, to: match.to }, replacement)
      .run()
    setTick((value) => value + 1)
    setActive(null)
  }

  const replaceAll = () => {
    if (!matches.length) return
    const count = matches.length
    const { tr } = editor.state
    // 从后往前替换，位置不会因为前面的改动而失效；整批改动只占一步撤销
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const match = matches[i]
      tr.insertText(replacement, match.from, match.to)
    }
    editor.view.dispatch(tr)
    editor.commands.focus()
    setTick((value) => value + 1)
    toast(`已替换 ${count} 处`)
  }

  return (
    <div className="find-bar" role="dialog" aria-label="查找替换">
      <div className="find-row">
        <Search size={14} />
        <input
          ref={findRef}
          aria-label="查找内容"
          value={term}
          placeholder="查找"
          onChange={(event) => setTerm(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              goto(event.shiftKey ? -1 : 1)
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
        />
        <span className="find-count" role="status" aria-live="polite" aria-atomic="true">
          {term ? (active === null ? `${matches.length} 处` : `${active + 1} / ${matches.length}`) : '—'}
        </span>
        <button
          className="top-icon"
          style={{ width: 24, height: 24 }}
          title="上一处"
          aria-label="上一处"
          onClick={() => goto(-1)}
          disabled={!matches.length}
        >
          <ChevronUp size={14} />
        </button>
        <button
          className="top-icon"
          style={{ width: 24, height: 24 }}
          title="下一处"
          aria-label="下一处"
          onClick={() => goto(1)}
          disabled={!matches.length}
        >
          <ChevronDown size={14} />
        </button>
        <button className="top-icon" style={{ width: 24, height: 24 }} title="关闭" aria-label="关闭查找" onClick={close}>
          <X size={14} />
        </button>
      </div>
      <div className="find-row">
        <Replace size={14} />
        <input
          value={replacement}
          aria-label="替换内容"
          placeholder="替换为"
          onChange={(event) => setReplacement(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              replaceCurrent()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
          }}
        />
        <button className="btn btn-sm" onClick={replaceCurrent} disabled={!matches.length}>
          替换
        </button>
        <button className="btn btn-sm btn-primary" onClick={replaceAll} disabled={!matches.length}>
          全部
        </button>
      </div>
    </div>
  )
}
