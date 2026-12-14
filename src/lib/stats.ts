/**
 * 写作统计：按天记录全书总字数的起止值，用来算「今日码字」与近七天曲线。
 * 只存在本机（localStorage），不进作品文件，避免多端同步时互相覆盖。
 */
export interface DayRecord {
  start: number
  end: number
}

export interface WordStats {
  goal: number
  days: Record<string, DayRecord>
}

const DEFAULT_GOAL = 2000
const KEEP_DAYS = 120

const keyOf = (pid: string) => `zhizhang.stats.${pid}`
const pad = (n: number) => String(n).padStart(2, '0')

export function dateKey(date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function normalize(raw: unknown): WordStats {
  const stats: WordStats = { goal: DEFAULT_GOAL, days: {} }
  if (!raw || typeof raw !== 'object') return stats
  const source = raw as Partial<WordStats>
  const goal = Number(source.goal)
  if (Number.isFinite(goal) && goal >= 0) stats.goal = Math.round(goal)
  const days = source.days
  if (days && typeof days === 'object') {
    for (const [date, value] of Object.entries(days)) {
      const record = value as Partial<DayRecord>
      const start = Number(record?.start)
      const end = Number(record?.end)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      stats.days[date] = { start: Math.max(0, start), end: Math.max(0, end) }
    }
  }
  return stats
}

export function readWordStats(pid: string): WordStats {
  try {
    return normalize(JSON.parse(localStorage.getItem(keyOf(pid)) || '{}'))
  } catch {
    return { goal: DEFAULT_GOAL, days: {} }
  }
}

function writeWordStats(pid: string, stats: WordStats): void {
  try {
    const dates = Object.keys(stats.days).sort()
    for (const date of dates.slice(0, Math.max(0, dates.length - KEEP_DAYS))) {
      delete stats.days[date]
    }
    localStorage.setItem(keyOf(pid), JSON.stringify(stats))
  } catch {
    /* storage may be unavailable */
  }
}

/**
 * 记录当前全书字数。
 * 当天第一次记录时把当前值当作起点，之后只抬高终点——
 * 删掉几段再写回来时，「今日码字」不会因为净减少而变成 0。
 */
export function recordWords(pid: string, total: number): WordStats {
  const stats = readWordStats(pid)
  const date = dateKey()
  const value = Math.max(0, Math.round(total))
  const existing = stats.days[date]
  if (!existing) stats.days[date] = { start: value, end: value }
  else existing.end = Math.max(existing.end, value)
  writeWordStats(pid, stats)
  return stats
}

export function setWordGoal(pid: string, goal: number): WordStats {
  const stats = readWordStats(pid)
  stats.goal = Math.max(0, Math.round(goal))
  writeWordStats(pid, stats)
  return stats
}

export function dayWords(record?: DayRecord | null): number {
  if (!record) return 0
  return Math.max(0, record.end - record.start)
}

export function todayWords(stats: WordStats): number {
  return dayWords(stats.days[dateKey()])
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']

export interface DayPoint {
  date: string
  label: string
  words: number
  isToday: boolean
}

export function recentDays(stats: WordStats, count = 7): DayPoint[] {
  const points: DayPoint[] = []
  const today = new Date()
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)
    const key = dateKey(date)
    points.push({
      date: key,
      label: i === 0 ? '今天' : `周${WEEKDAYS[date.getDay()]}`,
      words: dayWords(stats.days[key]),
      isToday: i === 0,
    })
  }
  return points
}

/** 连续写作天数：今天没写就看昨天，断了就停 */
export function writingStreak(stats: WordStats): number {
  let streak = 0
  const cursor = new Date()
  if (dayWords(stats.days[dateKey(cursor)]) === 0) cursor.setDate(cursor.getDate() - 1)
  for (let i = 0; i < 400; i += 1) {
    if (dayWords(stats.days[dateKey(cursor)]) <= 0) break
    streak += 1
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}
