import { Keyboard } from 'lucide-react'
import { useApp } from '../store'
import { Modal } from './ui'

const GROUPS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: '全局',
    rows: [
      ['Ctrl/⌘ K', '全局搜索'],
      ['Ctrl/⌘ ⇧ H', '全书查找替换'],
      ['Ctrl/⌘ ⇧ M', '成稿体检'],
      ['Ctrl/⌘ S', '立即保存'],
      ['Alt + 1…5', '切换 写作 / 结构 / 事件线 / 人物 / 地图'],
      ['? 或 F1', '打开这份快捷键总览'],
    ],
  },
  {
    title: '写作',
    rows: [
      ['Ctrl/⌘ F', '本章查找 / 替换'],
      ['Ctrl/⌘ ⇧ F', '专注模式开关'],
      ['Ctrl/⌘ B / I / U', '加粗 / 斜体 / 下划线'],
      ['Ctrl/⌘ Z', '撤销（⇧ + Z 重做）'],
    ],
  },
  {
    title: '目录与导航',
    rows: [
      ['↑ ↓ ← →', '按屏幕位置移动焦点'],
      ['Home / End', '跳到同一组的第一项 / 最后一项'],
      ['Tab', '按界面顺序移动焦点'],
      ['Enter / 空格', '打开选中的章节、执行按钮'],
      ['F2', '重命名当前章节或分卷'],
      ['Esc', '关闭弹窗、菜单或查找栏'],
    ],
  },
]

export default function ShortcutsDialog() {
  const open = useApp((s) => s.helpOpen)
  const setOpen = useApp((s) => s.setHelpOpen)

  return (
    <Modal
      open={open}
      title="键盘与快捷键"
      onClose={() => setOpen(false)}
      icon={<Keyboard size={17} />}
      narrow
      footer={
        <button className="btn btn-primary" onClick={() => setOpen(false)}>
          知道了
        </button>
      }
    >
      <div className="shortcut-list">
        {GROUPS.map((group) => (
          <div key={group.title} className="shortcut-group">
            <div className="shortcut-group-title">{group.title}</div>
            {group.rows.map(([keys, text]) => (
              <div className="shortcut-row" key={`${keys}-${text}`}>
                <kbd>{keys}</kbd>
                <span>{text}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="hint-box" style={{ marginTop: 14 }}>
        方向键和 Tab 可以混用：Tab 走固定顺序，方向键按屏幕上的位置走，更接近手感。所有按钮都能用 Enter 或空格触发。
      </div>
    </Modal>
  )
}
