import type { SyncConfig, SyncResult } from '../types'
import { ApiError } from './errors'
import { localApplySnapshot, localProjects, localSnapshot, type LocalSnapshot } from './localBackend'
import { webdavEnsure, webdavGet, webdavList, webdavPut, type WebdavTarget } from './webdav'

const CONFIG_KEY = 'zhizhang.webdav'
const PROJECT_DIR = 'projects'
const CONFLICT_DIR = 'conflicts'

interface StoredConfig {
  url: string
  username: string
  password: string
  remotePath: string
  lastSyncAt: string | null
  lastResult: SyncResult | null
}

const blank: StoredConfig = {
  url: '',
  username: '',
  password: '',
  remotePath: 'zhizhang',
  lastSyncAt: null,
  lastResult: null,
}

function load(): StoredConfig {
  try {
    return { ...blank, ...(JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') as Partial<StoredConfig>) }
  } catch {
    return { ...blank }
  }
}

function save(cfg: StoredConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg))
  } catch {
    /* storage may be unavailable */
  }
}

export function localSyncConfig(): SyncConfig {
  const cfg = load()
  return {
    method: cfg.url ? 'webdav' : 'local',
    webdav: {
      url: cfg.url,
      username: cfg.username,
      remotePath: cfg.remotePath,
      hasPassword: Boolean(cfg.password),
    },
    configured: Boolean(cfg.url && cfg.username && cfg.password),
    lastSyncAt: cfg.lastSyncAt,
    lastResult: cfg.lastResult,
  }
}

export function localSaveSyncConfig(input: {
  method?: 'local' | 'webdav'
  webdav?: { url?: string; username?: string; password?: string; remotePath?: string }
}): SyncConfig {
  const cfg = load()
  const next: StoredConfig = {
    ...cfg,
    url: (input.webdav?.url ?? cfg.url).trim(),
    username: (input.webdav?.username ?? cfg.username).trim(),
    remotePath: (input.webdav?.remotePath ?? cfg.remotePath).trim() || 'zhizhang',
    password: input.webdav?.password ? input.webdav.password : cfg.password,
  }
  if (input.method === 'local') next.url = ''
  save(next)
  return localSyncConfig()
}

function target(): WebdavTarget {
  const cfg = load()
  if (!cfg.url || !cfg.username || !cfg.password) throw new ApiError('请先填写 WebDAV 地址、用户名和密码', 400)
  return { url: cfg.url, username: cfg.username, password: cfg.password, remotePath: cfg.remotePath }
}

export async function localTestSync(): Promise<{ ok: boolean; message: string }> {
  const cfg = load()
  if (!cfg.url || !cfg.username) throw new ApiError('请先填写 WebDAV 地址与用户名', 400)
  const webdav = target()
  try {
    await webdavEnsure(webdav, PROJECT_DIR)
    const entries = await webdavList(webdav, PROJECT_DIR)
    return { ok: true, message: `连接成功：${cfg.remotePath}/${PROJECT_DIR} 下已有 ${entries.length} 个作品文件` }
  } catch (err) {
    const message = err instanceof TypeError ? '无法连接：可能是网络不通，或该 WebDAV 服务不允许跨域访问' : err instanceof Error ? err.message : '连接失败'
    throw new ApiError(message, 400)
  }
}

const STATE_KEY = 'zhizhang.syncState'
const TOLERANCE = 1500

/** 每个作品上一次同步完成时的远端时间戳，用来判断「这一轮到底有没有变化」 */
function loadState(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY) || '{}') as Record<string, number>
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

function saveState(state: Record<string, number>): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state))
  } catch {
    /* storage may be unavailable */
  }
}

export async function localRunSync(): Promise<SyncResult> {
  const webdav = target()
  const at = new Date().toISOString()
  const result: SyncResult = { at, uploaded: 0, downloaded: 0, skipped: 0, conflicts: 0, projects: 0 }
  const state = loadState()
  try {
    await webdavEnsure(webdav, PROJECT_DIR)
    const remote = await webdavList(webdav, PROJECT_DIR)
    const remoteFiles = remote.filter((entry) => !entry.isDir && entry.name.endsWith('.json'))
    const remoteById = new Map(remoteFiles.map((entry) => [entry.name.replace(/\.json$/, ''), entry]))
    const locals = await localProjects()
    const localById = new Map(locals.map((item) => [item.id, item]))

    for (const project of locals) {
      const entry = remoteById.get(project.id)
      const localMs = Date.parse(project.updatedAt || '') || 0
      const remoteMs = entry?.mtime || 0
      const known = state[project.id] || 0
      const remoteChanged = Boolean(entry) && remoteMs > known + TOLERANCE
      const localChanged = localMs > known + TOLERANCE

      if (entry && !remoteChanged && !localChanged) {
        result.skipped += 1
        continue
      }

      // 云端更新：先把快照拉下来按块合并（逐章比较时间），再回传合并结果，
      // 这样手机与电脑各自改的内容都能留下，不会出现「只上传、永不下载」。
      if (remoteChanged) {
        const rawText = await webdavGet(webdav, `${PROJECT_DIR}/${project.id}.json`)
        if (rawText) {
          try {
            const snapshot = JSON.parse(rawText) as LocalSnapshot
            if (snapshot?.kind === 'zhizhang.project' && snapshot.id === project.id) {
              // 两边都改过：先把云端原件留一份，合并时被本地版本盖掉的那一份还能找回
              if (localChanged) {
                await webdavPut(webdav, `${CONFLICT_DIR}/${project.id}-${remoteMs}.json`, rawText)
                result.conflicts += 1
              }
              await localApplySnapshot(snapshot)
              const merged = await localSnapshot(project.id)
              await webdavPut(webdav, `${PROJECT_DIR}/${project.id}.json`, JSON.stringify(merged))
              result.downloaded += 1
              state[project.id] = Date.now()
              continue
            }
          } catch {
            /* 云端文件损坏：退回到上传本地版本 */
          }
        }
      }

      const snapshot = await localSnapshot(project.id)
      await webdavPut(webdav, `${PROJECT_DIR}/${project.id}.json`, JSON.stringify(snapshot))
      result.uploaded += 1
      state[project.id] = Date.now()
    }

    for (const entry of remoteFiles) {
      const id = entry.name.replace(/\.json$/, '')
      if (localById.has(id)) continue
      const rawText = await webdavGet(webdav, `${PROJECT_DIR}/${id}.json`)
      if (!rawText) continue
      let snapshot: LocalSnapshot
      try {
        snapshot = JSON.parse(rawText) as LocalSnapshot
      } catch {
        continue
      }
      await localApplySnapshot(snapshot)
      result.downloaded += 1
      state[id] = entry.mtime || Date.now()
    }

    saveState(state)
    result.projects = (await localProjects()).length
    const cfg = load()
    save({ ...cfg, lastSyncAt: at, lastResult: result })
    return result
  } catch (err) {
    const message =
      err instanceof ApiError
        ? err.message
        : err instanceof TypeError
          ? '无法连接：可能是网络不通，或该 WebDAV 服务不允许跨域访问'
          : err instanceof Error && err.message
            ? err.message
            : '同步失败'
    const failed: SyncResult = { ...result, error: message }
    const cfg = load()
    save({ ...cfg, lastResult: failed })
    throw new ApiError(message, 400, failed)
  }
}
