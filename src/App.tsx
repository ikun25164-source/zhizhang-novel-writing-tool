import { useEffect } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { useApp } from './store'
import type { ViewName } from './types'
import { installArrowNav } from './lib/arrowNav'
import { installA11y } from './lib/a11y'
import AppShell from './components/AppShell'
import ProjectPicker from './components/ProjectPicker'

declare global {
  interface Window {
    /** 桌面端关窗前调用，确保最后一次输入已经落盘 */
    __zhizhang?: { flush: () => Promise<void> }
  }
}

// 安卓硬件返回键：逐层关闭，最后才退出应用
async function handleAndroidBack() {
  const st = useApp.getState()
  const masks = document.querySelectorAll('.modal-mask')
  if (masks.length) {
    const close = masks[masks.length - 1].querySelector<HTMLElement>('.modal-close')
    if (close) {
      close.click()
      return
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    return
  }
  if (st.searchOpen) {
    st.setSearchOpen(false)
    return
  }
  if (st.peek) {
    st.closePeek()
    return
  }
  if (st.settingsOpen) {
    st.setSettingsOpen(false)
    return
  }
  if (st.mobileSheet !== 'none') {
    st.setMobileSheet('none')
    return
  }
  if (st.focusMode) {
    st.setFocusMode(false)
    return
  }
  if (st.project && st.view !== 'write') {
    st.setView('write')
    return
  }
  if (st.project) {
    await st.closeProject()
    return
  }
  await CapacitorApp.exitApp()
}

export default function App() {
  const ready = useApp((s) => s.ready)
  const project = useApp((s) => s.project)
  const settings = useApp((s) => s.project?.settings)
  const uiStyle = useApp((s) => s.uiStyle)
  const leftWidth = useApp((s) => s.leftWidth)
  const rightWidth = useApp((s) => s.rightWidth)

  useEffect(() => {
    void useApp.getState().init()
  }, [])

  // 给桌面壳一个「落盘」入口：关窗时先 flush 再退出，避免最后几百毫秒的输入丢掉
  useEffect(() => {
    window.__zhizhang = { flush: () => useApp.getState().flushAll() }
    return () => {
      delete window.__zhizhang
    }
  }, [])

  useEffect(() => installArrowNav(), [])

  // 纯图标按钮统一补可访问名称；只在挂载时扫一次，新增按钮由观察器增量处理
  useEffect(() => installA11y(), [])

  // 原生端接管返回键：先关弹层 / 抽屉，再回写作页，最后回列表或退出
  useEffect(() => {
    if (!useApp.getState().native) return
    let disposed = false
    let remove: (() => Promise<void>) | null = null
    void CapacitorApp.addListener('backButton', () => {
      void handleAndroidBack()
    }).then((handle) => {
      if (disposed) void handle.remove()
      else remove = () => handle.remove()
    })
    return () => {
      disposed = true
      void remove?.()
    }
  }, [])

  useEffect(() => {
    const root = document.documentElement
    const glass = uiStyle === 'glass'
    root.dataset.ui = uiStyle
    root.dataset.theme = glass ? 'light' : settings?.theme || 'light'
    root.style.setProperty('--editor-width', `${settings?.editorWidth || (glass ? 720 : 760)}px`)
    root.style.setProperty('--editor-font-size', `${settings?.fontSize || 18}px`)
    root.style.setProperty('--editor-line-height', String(settings?.lineHeight || 1.9))
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', glass ? '#f2f3f4' : settings?.theme === 'dark' ? '#171613' : '#f1ece2')
    }
    document.title = project ? `${project.title} · 码字机` : '码字机 · 小说创作工作台'
  }, [uiStyle, settings?.theme, settings?.editorWidth, settings?.fontSize, settings?.lineHeight, project])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--left-panel-width', `${leftWidth}px`)
    root.style.setProperty('--right-panel-width', `${rightWidth}px`)
  }, [leftWidth, rightWidth])

  useEffect(() => {
    const root = document.documentElement
    // 键盘有两种实现：压小 WebView（adjustResize，innerHeight 直接掉）或盖在上面（只有 visualViewport 掉）。
    // 只看 visualViewport 差值的话，前者会被判成「没弹键盘」，所以两种都算，基准高度随尺寸变化重置。
    let baseHeight = window.innerHeight
    let baseWidth = window.innerWidth
    const sync = () => {
      const viewport = window.visualViewport
      const visible = viewport ? viewport.height + viewport.offsetTop : window.innerHeight
      if (Math.abs(window.innerWidth - baseWidth) > 24 || window.innerHeight > baseHeight) {
        baseHeight = window.innerHeight
        baseWidth = window.innerWidth
      }
      const overlay = Math.max(0, window.innerHeight - visible)
      // 「压小 WebView」这种键盘只出现在触屏设备上；否则桌面端竖向缩小窗口会被误判成弹了键盘
      const touch = window.matchMedia('(hover: none)').matches || window.matchMedia('(pointer: coarse)').matches
      const squeezed = touch ? Math.max(0, baseHeight - window.innerHeight) : 0
      const keyboard = Math.max(overlay, squeezed)
      root.style.setProperty('--kb-inset', `${Math.round(overlay)}px`)
      root.style.setProperty('--app-safe-top', `${Math.round(viewport ? viewport.offsetTop : 0)}px`)
      root.dataset.keyboard = keyboard > 120 ? 'open' : 'closed'
    }
    sync()
    window.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('scroll', sync)
    window.addEventListener('focusin', sync)
    return () => {
      window.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('scroll', sync)
      window.removeEventListener('focusin', sync)
    }
  }, [])

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.isComposing) return
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        useApp.getState().setSearchOpen(true)
        return
      }
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault()
        const st = useApp.getState()
        void st
          .flushAll()
          .then(() => st.toast(useApp.getState().saveState === 'error' ? '保存失败，请检查数据目录' : '已保存'))
          .catch(() => st.toast('保存失败，请稍后重试'))
        return
      }
      // 全书查找替换：Ctrl/⌘ + Shift + H
      if (mod && event.shiftKey && event.key.toLowerCase() === 'h') {
        const st = useApp.getState()
        if (!st.project) return
        event.preventDefault()
        st.setBulkOpen(true)
        return
      }
      // 成稿体检：Ctrl/⌘ + Shift + M（Manuscript）
      if (mod && event.shiftKey && event.key.toLowerCase() === 'm') {
        const st = useApp.getState()
        if (!st.project) return
        event.preventDefault()
        st.setCheckOpen(true)
        return
      }
      // 专注模式：只留正文，隐藏左右两栏
      if (mod && event.shiftKey && event.key.toLowerCase() === 'f') {
        const st = useApp.getState()
        if (!st.project || st.view !== 'write') return
        event.preventDefault()
        st.setFocusMode(!st.focusMode)
        return
      }
      // 快捷键总览：? 或 F1，输入中不劫持按键
      if ((event.key === '?' || event.key === 'F1') && !event.altKey && !mod && useApp.getState().project) {
        const target = event.target instanceof HTMLElement ? event.target : null
        if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
        if (document.querySelector('.modal-mask')) return
        event.preventDefault()
        useApp.getState().setHelpOpen(true)
        return
      }
      const VIEWS: ViewName[] = ['write', 'structure', 'timeline', 'characters', 'maps']
      if (event.altKey && !mod && /^[1-5]$/.test(event.key) && useApp.getState().project) {
        event.preventDefault()
        useApp.getState().setView(VIEWS[Number(event.key) - 1])
        return
      }
      if (event.key === 'Escape' && useApp.getState().mobileSheet !== 'none') {
        useApp.getState().setMobileSheet('none')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  useEffect(() => {
    const flush = () => {
      if (useApp.getState().project) void useApp.getState().flushAll()
    }
    const onVisibility = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  if (!ready) {
    return (
      <div className="splash">
        <span className="splash-seal">码</span>
        <div className="row gap-8 small">
          <span className="spinner" /> 正在打开工作台…
        </div>
        <small>ZHIZHANG · NOVEL STUDIO</small>
      </div>
    )
  }

  if (!project) return <ProjectPicker />
  return <AppShell />
}
