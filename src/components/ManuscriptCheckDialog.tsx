import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronRight, Stethoscope } from 'lucide-react'
import { useApp } from '../store'
import { sortByOrder } from '../lib/utils'
import { checkManuscript, type CheckCategory, type CheckIssue } from '../lib/manuscriptCheck'
import { Modal } from './ui'

const CATEGORY_LABEL: Record<CheckCategory, string> = {
  structure: '结构',
  duplicate: '重复',
  punct: '标点',
  quote: '引号',
}

const FILTERS: Array<{ value: 'all' | CheckCategory; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'structure', label: '结构' },
  { value: 'duplicate', label: '重复' },
  { value: 'punct', label: '标点' },
  { value: 'quote', label: '引号' },
]

function jumpTerm(issue: CheckIssue) {
  const clean = issue.snippet.replace(/^…|…$/g, '').trim()
  return clean.length >= 4 ? clean : null
}

export default function ManuscriptCheckDialog() {
  const open = useApp((s) => s.checkOpen)
  const setCheckOpen = useApp((s) => s.setCheckOpen)
  const chapters = useApp((s) => s.chapters)
  const volumes = useApp((s) => s.volumes)
  const contents = useApp((s) => s.contents)
  const openChapter = useApp((s) => s.openChapter)

  const [filter, setFilter] = useState<'all' | CheckCategory>('all')

  // 关闭时顺手复位筛选；下次打开从「全部」开始，避免旧筛选把新问题藏起来
  useEffect(() => {
    if (!open) setFilter('all')
  }, [open])

  const ordered = useMemo(() => {
    const volumeRank = new Map(sortByOrder(volumes).map((v, index) => [v.id, index]))
    return [...chapters].sort((a, b) => {
      const va = volumeRank.get(a.volumeId) ?? 9999
      const vb = volumeRank.get(b.volumeId) ?? 9999
      return va - vb || a.order - b.order
    })
  }, [chapters, volumes])

  const report = useMemo(() => checkManuscript(ordered, contents), [ordered, contents])
  const shown = useMemo(() => {
    const list = filter === 'all' ? report.issues : report.issues.filter((i) => i.category === filter)
    return list.slice(0, 160)
  }, [report, filter])

  const close = () => setCheckOpen(false)

  const jump = (issue: CheckIssue) => {
    void openChapter(issue.chapterId, jumpTerm(issue))
    setCheckOpen(false)
  }

  const footer = (
    <>
      <span className="small muted check-foot-note">只读检查，不会改动正文</span>
      <button type="button" className="btn" onClick={close}>
        关闭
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
          <Stethoscope size={16} /> 成稿体检
        </>
      }
      footer={footer}
    >
      <div className="col gap-10">
        <div className="small muted" style={{ lineHeight: 1.7 }}>
          扫一遍全书的章节结构、重复段落和中文标点习惯，把可疑处列出来。只做检查，不改稿；点任意一条会跳到对应章节，处理完再打开体检即可刷新。
        </div>

        <div className="check-stats" role="group" aria-label="全书统计">
          <div className="check-stat">
            <b>{report.stats.chapters}</b>
            <span>章</span>
          </div>
          <div className="check-stat">
            <b>{report.stats.words.toLocaleString('zh-CN')}</b>
            <span>总字数</span>
          </div>
          <div className="check-stat">
            <b>{report.stats.average.toLocaleString('zh-CN')}</b>
            <span>平均章字</span>
          </div>
          <div className="check-stat">
            <b>{report.issues.length}</b>
            <span>处问题</span>
          </div>
        </div>

        {(report.stats.longest || report.stats.shortest) && (
          <div className="small muted check-extremes">
            {report.stats.longest && (
              <span>
                最长：{report.stats.longest.title}（{report.stats.longest.words.toLocaleString('zh-CN')} 字）
              </span>
            )}
            {report.stats.shortest && (
              <span>
                最短：{report.stats.shortest.title}（{report.stats.shortest.words} 字）
              </span>
            )}
          </div>
        )}

        <div className="check-filters" role="group" aria-label="按类别筛选">
          {FILTERS.map((item) => {
            const count = item.value === 'all' ? report.issues.length : report.totals[item.value]
            return (
              <button
                key={item.value}
                type="button"
                className={`check-filter${filter === item.value ? ' active' : ''}`}
                aria-pressed={filter === item.value}
                onClick={() => setFilter(item.value)}
              >
                {item.label}
                <span className="check-filter-count">{count}</span>
              </button>
            )
          })}
        </div>

        <div className="small bulk-summary" role="status">
          {report.issues.length === 0
            ? '没有发现明显问题，可以安心继续打磨文笔了'
            : shown.length < report.issues.length
              ? `共 ${report.issues.length} 处，当前显示 ${shown.length} 处`
              : `共 ${report.issues.length} 处`}
        </div>

        {report.issues.length === 0 ? (
          <div className="check-empty">
            <CheckCircle2 size={26} />
            <div>
              <b>没有发现明显问题</b>
              <div className="small muted">空章、重复段落、标点与引号都通过了检查。</div>
            </div>
          </div>
        ) : (
          <div className="check-list">
            {shown.map((issue) => (
              <button
                key={issue.id}
                type="button"
                className="check-row"
                onClick={() => jump(issue)}
                aria-label={`${issue.chapterTitle}：${issue.title}，跳到本章`}
              >
                <span className={`check-badge ${issue.category}`}>{CATEGORY_LABEL[issue.category]}</span>
                <span className="check-main">
                  <span className="check-title">
                    {issue.title}
                    {issue.count > 1 && <span className="check-count">×{issue.count}</span>}
                  </span>
                  <span className="check-detail">
                    《{issue.chapterTitle}》 · {issue.detail}
                  </span>
                  {issue.snippet && <span className="check-snippet">{issue.snippet}</span>}
                </span>
                <ChevronRight size={14} className="check-go" />
              </button>
            ))}
          </div>
        )}

        {shown.length < report.issues.length && (
          <div className="small muted">只列出前 160 条，处理完再体检一次即可看到剩余问题。</div>
        )}
      </div>
    </Modal>
  )
}