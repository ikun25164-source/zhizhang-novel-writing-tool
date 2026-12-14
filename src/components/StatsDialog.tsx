import { useEffect, useMemo, useState } from 'react'
import { Flame, Target, TrendingUp } from 'lucide-react'
import {
  readWordStats,
  recentDays,
  setWordGoal,
  todayWords,
  writingStreak,
  type WordStats,
} from '../lib/stats'
import { formatNumber } from '../lib/utils'
import { Modal } from './ui'

const PRESETS = [1000, 2000, 3000, 5000, 8000]

export default function StatsDialog({
  open,
  onClose,
  projectId,
  totalWords,
}: {
  open: boolean
  onClose: () => void
  projectId: string
  totalWords: number
}) {
  const [stats, setStats] = useState<WordStats>(() => readWordStats(projectId))
  const [goalDraft, setGoalDraft] = useState('')

  useEffect(() => {
    if (!open) return
    const next = readWordStats(projectId)
    setStats(next)
    setGoalDraft(String(next.goal))
  }, [open, projectId, totalWords])

  const days = useMemo(() => recentDays(stats), [stats])
  const today = todayWords(stats)
  const streak = writingStreak(stats)
  const goal = stats.goal
  const ratio = goal > 0 ? Math.min(1, today / goal) : 0
  const weekTotal = days.reduce((sum, day) => sum + day.words, 0)
  const peak = Math.max(goal, ...days.map((day) => day.words), 1)

  const applyGoal = (value: number) => {
    const next = setWordGoal(projectId, value)
    setStats(next)
    setGoalDraft(String(next.goal))
  }

  return (
    <Modal open={open} title="写作统计" onClose={onClose} icon={<TrendingUp size={17} />} narrow>
      <div className="stats-panel">
        <div className="stats-hero">
          <div className="stats-today">
            <span className="stats-label">今日码字</span>
            <b>
              {formatNumber(today)}
              <i>字</i>
            </b>
            <span className="stats-sub">
              目标 {formatNumber(goal)} 字 · {goal > 0 ? `${Math.round(ratio * 100)}%` : '未设目标'}
            </span>
          </div>
          <div className="stats-streak" title="连续写作天数">
            <Flame size={16} />
            <b>{streak}</b>
            <span>天连写</span>
          </div>
        </div>

        <div className="stats-progress" aria-hidden="true">
          <span style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>

        <div className="stats-chart">
          {days.map((day) => (
            <div key={day.date} className={day.isToday ? 'stats-col is-today' : 'stats-col'} title={`${day.date} · ${day.words} 字`}>
              <span className="stats-bar-wrap">
                <span
                  className="stats-bar"
                  style={{ height: `${Math.max(day.words > 0 ? 6 : 2, Math.round((day.words / peak) * 100))}%` }}
                />
              </span>
              <b>{day.words > 0 ? formatNumber(day.words) : '—'}</b>
              <span>{day.label}</span>
            </div>
          ))}
        </div>

        <div className="stats-foot">
          <span>近 7 天共 {formatNumber(weekTotal)} 字 · 全书 {formatNumber(totalWords)} 字</span>
          <span>按天记录在本机，换设备不冲突</span>
        </div>

        <div className="stats-goal">
          <div className="row gap-6" style={{ marginBottom: 6 }}>
            <Target size={13} />
            <span className="small">每日目标</span>
          </div>
          <div className="row wrap gap-4">
            {PRESETS.map((value) => (
              <button
                key={value}
                className={goal === value ? 'chip active' : 'chip'}
                onClick={() => applyGoal(value)}
              >
                {formatNumber(value)}
              </button>
            ))}
            <input
              className="input sm"
              style={{ width: 96 }}
              inputMode="numeric"
              value={goalDraft}
              onChange={(event) => setGoalDraft(event.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => applyGoal(Number(goalDraft) || 0)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') applyGoal(Number(goalDraft) || 0)
              }}
              aria-label="自定义每日目标字数"
            />
            <span className="small muted">字 / 天</span>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            目标只影响这里的进度条与提示，不会限制写作。
          </div>
        </div>
      </div>
    </Modal>
  )
}
