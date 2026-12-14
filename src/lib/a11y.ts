/**
 * 无障碍补全：给纯图标按钮补一个可访问名称。
 *
 * 界面里大量按钮只有 icon + title，鼠标悬停能看到提示，读屏却经常读成「按钮」。
 * 这里不逐个改几十个组件，而是在挂载后统一把 title 同步成 aria-label，
 * 并只处理「没有可见文字、也没有 aria-label / aria-labelledby」的按钮，
 * 不会覆盖组件里已经写好的更精确的名称。
 */

const ICON_ONLY_BUTTON = 'button:not([aria-label]):not([aria-labelledby])'
const GENERATED = 'a11yLabel'

function syncLabel(el: HTMLElement) {
  const hasOwnName = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')
  const generated = el.dataset[GENERATED] === '1'
  if (hasOwnName && !generated) return
  const title = el.getAttribute('title')?.trim()
  if (!title) return
  if ((el.textContent ?? '').trim()) return
  el.setAttribute('aria-label', title)
  el.dataset[GENERATED] = '1'
}

function scan(root: ParentNode) {
  if (root instanceof HTMLElement && root.matches(ICON_ONLY_BUTTON)) syncLabel(root)
  root.querySelectorAll<HTMLElement>(ICON_ONLY_BUTTON).forEach(syncLabel)
}

export function installA11y() {
  scan(document.body)

  let frame = 0
  let pending: HTMLElement[] = []

  const flush = () => {
    frame = 0
    const nodes = pending
    pending = []
    nodes.forEach((node) => {
      if (node.isConnected) scan(node)
    })
  }

  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target instanceof HTMLElement) {
        pending.push(record.target)
        continue
      }
      record.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement) pending.push(node)
      })
    }
    if (!pending.length || frame) return
    frame = requestAnimationFrame(flush)
  })

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['title'],
  })

  return () => {
    observer.disconnect()
    if (frame) cancelAnimationFrame(frame)
  }
}
