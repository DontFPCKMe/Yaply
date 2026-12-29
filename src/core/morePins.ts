/**
 * 侧栏常驻功能项的共享状态（Console 的更多功能宫格 与 Sidebar 的常驻列表共用）
 * 存 localStorage：yh.more.pinned = 插件页 path 数组
 */
import { reactive } from 'vue'

const KEY = 'yh.more.pinned'
const DEFAULTS = ['/bots', '/community', '/userbot']
const MIGRATION = 'yh.more.defaults.1.0.49'

function load(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]')
    const paths: string[] = Array.isArray(raw) ? [...new Set(raw.filter(p => typeof p === 'string' && p.startsWith('/')))] as string[] : []
    if (!localStorage.getItem(MIGRATION)) {
      for (const path of DEFAULTS) if (!paths.includes(path)) paths.push(path)
      localStorage.setItem(KEY, JSON.stringify(paths)); localStorage.setItem(MIGRATION, '1')
    }
    if (!localStorage.getItem('yh.more.lakeside.1')) {
      if (!paths.includes('/lakeside')) paths.splice(Math.max(0, paths.indexOf('/community') + 1), 0, '/lakeside')
      localStorage.setItem(KEY, JSON.stringify(paths))
      localStorage.setItem('yh.more.lakeside.1','1')
    }
    return paths
  } catch { return [...DEFAULTS] }
}

export const morePins = reactive({ paths: load() })

export function toggleMorePin(path: string) {
  const i = morePins.paths.indexOf(path)
  if (i >= 0) morePins.paths.splice(i, 1)
  else morePins.paths.push(path)
  localStorage.setItem(KEY, JSON.stringify(morePins.paths))
}

/** 拖拽排序：把 path 移到 target 之前（rail 常驻图标顺序） */
export function moveMorePin(path: string, target: string) {
  const from = morePins.paths.indexOf(path)
  if (from < 0) return
  morePins.paths.splice(from, 1)
  let to = morePins.paths.indexOf(target)
  if (to < 0) to = morePins.paths.length
  morePins.paths.splice(to, 0, path)
  localStorage.setItem(KEY, JSON.stringify(morePins.paths))
}

export function isMorePinned(path: string) { return morePins.paths.includes(path) }
