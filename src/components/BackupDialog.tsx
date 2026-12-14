import { useEffect, useMemo, useState } from 'react'
import { History, Loader2, Plus, RotateCcw } from 'lucide-react'
import { api } from '../lib/api'
import type { BackupDetail, BackupSummary } from '../types'
import { cx, formatNumber } from '../lib/utils'
import { Confirm, Modal } from './ui'

function sizeText(bytes: number) {
  if (!bytes) return '—'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function dateText(item: BackupSummary) {
  const day = new Date(`${item.date.slice(0, 10)}T00:00:00`)
  if (Number.isNaN(day.getTime())) return item.date
  const date = day.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
  const week = day.toLocaleDateString('zh-CN', { weekday: 'short' })
  const base = `${date} ${week}`
  return item.kind === 'manual' && item.time ? `${base} ${item.time}` : base
}

export default function BackupDialog({
  open,
  onClose,
  projectId,
  onRestore,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  onRestore: (date: string) => Promise<void>
}) {
  const [items, setItems] = useState<BackupSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<BackupDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [creating, setCreating] = useState(false)

  const selectedItem = useMemo(() => items.find((item) => item.date === selected) || null, [items, selected])
  const selectedLabel = selectedItem ? dateText(selectedItem) : selected || ''

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError('')
    setDetail(null)
    setSelected(null)
    api
      .backups(projectId)
      .then((res) => {
        if (cancelled) return
        setItems(res.items)
        setSelected(res.items[0]?.date || null)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '读取备份失败')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, projectId, reloadKey])

  useEffect(() => {
    if (!open || !selected) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetailLoading(true)
    api
      .backup(projectId, selected)
      .then((data) => {
        if (!cancelled) setDetail(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '读取备份失败')
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, projectId, selected])

  const restore = async () => {
    if (!selected) return
    setRestoring(true)
    try {
      await onRestore(selected)
      setConfirming(false)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复失败')
      setConfirming(false)
    } finally {
      setRestoring(false)
    }
  }

  const snapshot = async () => {
    setCreating(true)
    setError('')
    try {
      await api.createSnapshot(projectId, '手动留档')
      setReloadKey((key) => key + 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : '留档失败')
    } finally {
      setCreating(false)
    }
  }

  return (
    <>
      <Modal
        open={open}
        title={
          <>
            <History size={16} /> 版本历史
          </>
        }
        onClose={onClose}
        wide
        footer={
          <>
            <button className="btn btn-ghost" disabled={creating || restoring} onClick={() => void snapshot()}>
              {creating ? <Loader2 size={14} className="spin" /> : <Plus size={14} />}
              留一份快照
            </button>
            <button className="btn btn-ghost" onClick={onClose}>
              关闭
            </button>
            <button
              className="btn btn-primary"
              disabled={!selected || !detail || restoring}
              onClick={() => setConfirming(true)}
            >
              {restoring ? <Loader2 size={14} className="spin" /> : <RotateCcw size={14} />}
              恢复到这个版本
            </button>
          </>
        }
      >
        <div className="col gap-10">
          <div className="small muted" style={{ lineHeight: 1.7 }}>
            每天第一次修改后自动留一份快照，也可以随时手动留档；两者各保留最近 30 份。恢复会覆盖当前正文、目录与设定；恢复前会自动把当前状态另存一份「恢复前」快照。
          </div>

          {error && <div className="hint-box small" style={{ color: 'var(--danger)' }}>{error}</div>}

          {loading ? (
            <div className="row gap-8 small muted">
              <Loader2 size={14} className="spin" /> 正在读取备份…
            </div>
          ) : items.length === 0 ? (
            <div className="hint-box small muted">
              还没有可用备份。作品在今天第一次保存后会自动生成第一份，之后每天一份。
            </div>
          ) : (
            <div className="form-grid">
              <div className="col gap-6">
                <div className="field-label">备份日期</div>
                <div className="backup-list">
                  {items.map((item) => (
                    <button
                      key={item.date}
                      data-date={item.date}
                      data-kind={item.kind || 'auto'}
                      className={cx('backup-item', selected === item.date && 'active')}
                      onClick={() => setSelected(item.date)}
                    >
                      <span className="col" style={{ minWidth: 0 }}>
                        <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {dateText(item)}
                        </strong>
                        <span className="row gap-6 small muted">
                          <span className={cx('backup-kind', item.kind === 'manual' && 'manual')}>
                            {item.kind === 'manual' ? '手动留档' : '每日快照'}
                          </span>
                          <span>{sizeText(item.size)}</span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="col gap-6">
                <div className="field-label">这个版本里有什么</div>
                {detailLoading || !detail ? (
                  <div className="hint-box small muted">
                    {detailLoading ? '正在展开…' : '选一个版本查看'}
                  </div>
                ) : (
                  <div className="hint-box col gap-6" style={{ maxHeight: 320, overflow: 'auto' }}>
                    <div className="row gap-8" style={{ flexWrap: 'wrap' }}>
                      <b>{detail.title || '未命名作品'}</b>
                      {detail.kind === 'manual' && <span className="backup-kind manual">手动留档</span>}
                      {detail.note && detail.note !== '手动留档' ? (
                        <span className="small muted">{detail.note}</span>
                      ) : null}
                    </div>
                    <div className="small muted">
                      {detail.chapters} 章 · {formatNumber(detail.words)} 字
                      {detail.createdAt ? ` · 生成于 ${new Date(detail.createdAt).toLocaleString('zh-CN')}` : ''}
                    </div>
                    <div className="col gap-2 small">
                      {detail.items.slice(0, 14).map((chapter) => (
                        <div key={chapter.id} className="row gap-8">
                          <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {chapter.title}
                          </span>
                          <span className="muted">{formatNumber(chapter.wordCount)}</span>
                        </div>
                      ))}
                      {detail.items.length > 14 && (
                        <div className="muted">还有 {detail.items.length - 14} 章…</div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </Modal>

      <Confirm
        open={confirming}
        title="恢复到历史版本"
        danger
        message={
          selected
            ? `将用 ${selectedLabel} 的快照覆盖当前作品，未保存的修改会先落盘，然后整体被替换。恢复前会自动留一份当前状态的快照，误操作还能再回来。`
            : ''
        }
        confirmText={restoring ? '恢复中…' : '恢复'}
        onConfirm={() => void restore()}
        onClose={() => !restoring && setConfirming(false)}
      />
    </>
  )
}
