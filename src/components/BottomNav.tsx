import { useApp } from '../store'
import { cx } from '../lib/utils'
import { VIEWS } from './TopBar'

export default function BottomNav() {
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)

  return (
    <nav className="bottom-nav" aria-label="视图切换">
      {VIEWS.map((item) => (
        <button
          key={item.key}
          className={cx('bottom-btn', view === item.key && 'active')}
          aria-current={view === item.key ? 'page' : undefined}
          data-nav-switch
          onClick={() => setView(item.key)}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
