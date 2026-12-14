import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Loader2, Replace, Undo2 } from 'lucide-react'
import { useApp } from '../store'
import { api } from '../lib/api'
import { findInDoc, replaceInDoc } from '../lib/bulkReplace'
import { extractPlainText } from '../lib/tiptap'
import { countWords, sortByOrder } from '../lib/utils'
import { isLocalMode } from '../lib/localBackend'
import type { BulkReplaceEntry } from '../types'
import { Modal, Segmented } from './ui'

interface Row {
  chapterId: string
  title: string
  count: number
  snippet: string
}

interface DoneInfo {
  count: number
  chapters: number
  snapshot: string
}

function renderSnippet(text: string, term: string, caseSensitive: boolean) {
  if (!term) return text
  const hay = caseSensitive ? text : text.toLowerCase()
  const pin = caseSensitive ? term : term.toLowerCase()
  const parts: ReactNode[] = []
  let from = 0
  for (;;) {
    const index = hay.indexOf(pin, from)
    if (index < 0) break
    if (index > from) parts.push(text.slice(from, index))
    parts.push(<mark key={index}>{text.slice(index, index + term.length)}</mark>)
    from = index + Math.max(1, pin.length)
  }
  if (!parts.length) return text
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

function prettySnapshot(id: string) {
  const m = /^(\d{4}-\d{2}-\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id)
  return m ? `${m[1]} ${m[2]}:${m[3]}:${m[4]}` : id
}

export default function GlobalReplaceDialog() {
  const open = useApp((s) => s.bulkOpen)
  const setBulkOpen = useApp((s) => s.setBulkOpen)
  const projectId = useApp((s) => s.project?.id || '')
  const chapters = useApp((s) => s.chapters)
  const volumes = useApp((s) => s.volumes)
  const contents = useApp((s) => s.contents)
  const activeVolumeId = useApp(
    (s) => s.chapters.find((c) => c.id === s.activeChapterId)?.volumeId || null,
  )
  const openChapter = useApp((s) => s.openChapter)
  const toast = useApp((s) => s.toast)
  const localOnly = isLocalMode()

  const [term, setTerm] = useState('')
  const [replacement, setReplacement] = useState('')
  const [query, setQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [scope, setScope] = useState<'all' | 'volume'>('all')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<DoneInfo | null>(null)
  const undoRef = useRef<BulkReplaceEntry[]>([])
  const busyRef = useRef(false)

  // 输入停顿后再全量扫描，避免每敲一个字都把整本书走一遍
  useEffect(() => {
    const timer = setTimeout(() => setQuery(term), 220)
    return () => clearTimeout(timer)
  }, [term])

  useEffect(() => {
    if (!open) return
    setDone(null)
    setError('')
    undoRef.current = []
  }, [open])

  const ordered = useMemo(() => {
    const volumeRank = new Map(sortByOrder(volumes).map((v, index) => [v.id, index]))
    return [...chapters].sort((a, b) => {
      const va = volumeRank.get(a.volumeId) ?? 9999
      const vb = volumeRank.get(b.volumeId) ?? 9999
      return va - vb || a.order - b.order
    })
  }, [chapters, volumes])

  const volumeTitle = useMemo(
    () => volumes.find((v) => v.id === activeVolumeId)?.title || '',
    [volumes, activeVolumeId],
  )

  const rows = useMemo<Row[]>(() => {
    if (!query) return []
    const target =
      scope === 'volume' && activeVolumeId
        ? ordered.filter((c) => c.volumeId === activeVolumeId)
        : ordered
    const out: Row[] = []
    for (const chapter of target) {
      const content = contents[chapter.id]?.content
      if (!content) continue
      const hit = findInDoc(content, query, caseSensitive)
      if (!hit.count) continue
      out.push({ chapterId: chapter.id, title: chapter.title, count: hit.count, snippet: hit.snippet })
    }
    return out
  }, [query, caseSensitive, scope, activeVolumeId, ordered, contents])

  const total = useMemo(() => rows.reduce((sum, row) => sum + row.count, 0), [rows])
  const canReplace = Boolean(query) && rows.length > 0 && replacement !== query && !busy

  const close = () => {
    if (busy) return
    setBulkOpen(false)
  }

  const jump = (row: Row) => {
    void openChapter(row.chapterId, query || null)
    setBulkOpen(false)
  }

  const applyAll = async () => {
    if (!canReplace || !projectId || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await useApp.getState().flushAll()
      if (useApp.getState().saveState === 'error') {
        throw new Error('当前正文还没有保存成功，已取消替换。请先检查数据目录，再按 Ctrl/⌘ + S 重试。')
      }
      let snapshot = ''
      if (!isLocalMode()) {
        const note = `全书替换「${query.slice(0, 12)}」前`
        const res = await api.createSnapshot(projectId, note)
        snapshot = res.id
      }
      const entries: BulkReplaceEntry[] = []
      const previous: BulkReplaceEntry[] = []
      let replaced = 0
      for (const row of rows) {
        const current = useApp.getState().contents[row.chapterId]
        if (!current) continue
        const result = replaceInDoc(current.content, query, replacement, caseSensitive)
        if (!result.count) continue
        const plainText = extractPlainText(result.doc)
        entries.push({
          id: row.chapterId,
          content: result.doc,
          plainText,
          wordCount: countWords(plainText),
        })
        previous.push({
          id: row.chapterId,
          content: current.content,
          plainText: current.plainText,
          wordCount: current.wordCount,
        })
        replaced += result.count
      }
      if (!entries.length) {
        setError('正文刚刚发生变化，没有可替换的内容，请重新查找。')
        return
      }
      await useApp.getState().applyBulkReplace(entries)
      undoRef.current = previous
      setDone({ count: replaced, chapters: entries.length, snapshot })
      toast(`已替换 ${replaced} 处，涉及 ${entries.length} 章`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '替换失败')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const undo = async () => {
    if (!undoRef.current.length || busy || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      await useApp.getState().applyBulkReplace(undoRef.current)
      undoRef.current = []
      setDone(null)
      toast('已撤销本次替换')
    } catch (err) {
      setError(err instanceof Error ? err.message : '撤销失败')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const footer = done ? (
    <>
      <button className="btn btn-ghost" onClick={close}>
        关闭
      </button>
      <button className="btn" disabled={busy || !undoRef.current.length} onClick={() => void undo()}>
        {busy ? <Loader2 size={14} className="spin" /> : <Undo2 size={14} />}
        撤销本次替换
      </button>
    </>
  ) : (
    <>
      <button className="btn btn-ghost" onClick={close} disabled={busy}>
        关闭
      </button>
      <button className="btn btn-primary" disabled={!canReplace} onClick={() => void applyAll()}>
        {busy ? <Loader2 size={14} className="spin" /> : <Replace size={14} />}
        {busy ? '正在替换…' : `全部替换${total ? ` ${total} 处` : ''}`}
      </button>
    </>
  )

  return (
    <Modal
      open={open}
      onClose={close}
      wide
      title={
        <>
          <Replace size={16} /> 全书查找替换
        </>
      }
      footer={footer}
    >
      <div className="col gap-10">
        <div className="small muted" style={{ lineHeight: 1.7 }}>
          {localOnly
            ? '在所有章节正文里查找并替换，先看预览再执行。替换后可在弹窗里一键撤销；这台设备没有版本历史，关闭弹窗后无法回退，请先确认预览无误。人名、事件等关联标记不会被改动。'
            : '在所有章节正文里查找并替换，先看预览再执行。执行前会自动留一份「手动留档」，替换后可一键撤销；人名、事件等关联标记不会被改动。'}
        </div>

        {error && (
          <div className="hint-box small" style={{ color: 'var(--danger)' }} role="alert">
            {error}
          </div>
        )}

        {done ? (
          <div className="hint-box col gap-8" role="status">
            <div>
              <b>已替换 {done.count} 处</b>，涉及 {done.chapters} 章。
            </div>
            <div className="small muted">
              {done.snapshot
                ? `替换前的版本已存入版本历史（手动留档 ${prettySnapshot(done.snapshot)}），需要时也可以直接恢复。`
                : '这台设备没有版本历史，请用下方「撤销本次替换」回退；关闭窗口后无法再撤销。'}
            </div>
          </div>
        ) : (
          <>
            <div className="bulk-bar">
              <label className="field">
                <span className="field-label">查找</span>
                <input
                  className="input"
                  value={term}
                  placeholder="要查找的文字"
                  autoComplete="off"
                  onChange={(event) => setTerm(event.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">替换为</span>
                <input
                  className="input"
                  value={replacement}
                  placeholder="留空表示删除"
                  autoComplete="off"
                  onChange={(event) => setReplacement(event.target.value)}
                />
              </label>
            </div>

            <div className="row gap-12 wrap bulk-options">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(event) => setCaseSensitive(event.target.checked)}
                />
                区分大小写
              </label>
              <Segmented
                value={scope}
                onChange={(next) => setScope(next)}
                options={[
                  { value: 'all', label: '全书' },
                  { value: 'volume', label: '本卷' },
                ]}
              />
              {scope === 'volume' && (
                <span className="small muted">{volumeTitle ? `范围：${volumeTitle}` : '当前章节没有所属卷，已按全书处理'}</span>
              )}
            </div>

            <div className="small bulk-summary" role="status">
              {!query
                ? '输入查找内容后显示预览'
                : total
                  ? (
                      <>
                        找到 <b>{total}</b> 处，涉及 <b>{rows.length}</b> 章
                        {replacement === query ? '；替换内容与查找内容相同' : ''}
                      </>
                    )
                  : '没有找到匹配内容'}
            </div>

            {rows.length > 0 && (
              <div className="bulk-list">
                {rows.map((row) => (
                  <div className="bulk-row" key={row.chapterId}>
                    <button
                      className="bulk-jump"
                      onClick={() => jump(row)}
                      aria-label={`跳转到 ${row.title}，${row.count} 处`}
                    >
                      <span className="bulk-title">{row.title}</span>
                      <span className="bulk-snippet">{renderSnippet(row.snippet, query, caseSensitive)}</span>
                    </button>
                    <span className="backup-kind">{row.count} 处</span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}