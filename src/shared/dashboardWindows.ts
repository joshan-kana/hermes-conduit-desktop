/**
 * A dashboard window (Eric, 2026-12-06, from Lyuseefur's eight Hermes): the
 * whole app on one saved Hermes, beside the main window and its dashboard.
 * Each window is pinned to one Hermes — several can be on the same one, the
 * Hermes the main window shows included. Its page names its Hermes in its
 * hash; the main process reads its calls through that Hermes' kept
 * connection, or the main window's connection when it's the Hermes on screen.
 */
import type { KeptHostState } from './ipc'
import { readPlace, type WindowPlace } from './windowPlaces'

/**
 * Whether the main window's Needs you counts a kept Hermes' waits: only while its kept connection is live
 * (useKeptWaiting). The tray and badge sum leaves out a dashboard window's count by the same rule (windowsWaiting).
 */
export const keptWaitsCounted = (state: KeptHostState): boolean => state === 'live'

/** The page hash a dashboard window opens on. */
export function dashboardWindowHash(url: string): string {
  return `#dashboard=${encodeURIComponent(url)}`
}

/** The Hermes a dashboard window is on, from its page's hash; null for any other page. */
export function dashboardWindowHost(hash: string): string | null {
  const match = /^#dashboard=(.+)$/.exec(hash)
  if (!match) return null
  try {
    const url = decodeURIComponent(match[1]!)
    return /^https?:\/\//i.test(url) ? url : null
  } catch {
    return null
  }
}

/**
 * Whether New Window (or another Hermes' window button) opens a dashboard window on `url`: it's saved (or the Hermes on
 * screen, which needs no kept connection), and the Hermes kept connected for windows — every saved Hermes with a
 * window but the one the main window shows — stays within `cap`. `open` is each open dashboard window's Hermes; a
 * Hermes can appear several times, and those share its slot.
 */
export function dashboardWindowOpens(url: string, { shown, saved, open, cap }: { shown: string | null; saved: readonly string[]; open: readonly string[]; cap: number }): boolean {
  if (url !== shown && !saved.includes(url)) return false
  const windowed = new Set([...open, url].filter(host => host !== shown && saved.includes(host)))
  return windowed.size <= cap
}

/** An app window (the main window or a dashboard window) and when it was last in front. Higher `focusedAt` is more recent. */
export interface AppWindowFocus {
  id: number
  host: string
  focusedAt: number
}

/**
 * The app window on `host` the user used last: it notifies for that Hermes, a chat opened for it goes there, and a
 * switch to a Hermes with windows brings it forward.
 */
export function lastFocusedWindowFor(host: string, windows: readonly AppWindowFocus[]): number | null {
  let last: AppWindowFocus | null = null
  for (const window of windows) {
    if (window.host !== host) continue
    if (!last || window.focusedAt > last.focusedAt) last = window
  }
  return last?.id ?? null
}

/**
 * The Hermes New Window opens another window on: the app window in front's, or, when a window that isn't one of the
 * app's (Quick Ask, a chat's own) or none is in front, the Hermes window used last. `windows` holds the main window on
 * the Hermes it shows and each dashboard window on its own.
 */
export function newWindowHostFor({ focusedId, windows, shownHost }: { focusedId: number | null; windows: readonly AppWindowFocus[]; shownHost: string | null }): string | null {
  const focused = focusedId === null ? null : windows.find(window => window.id === focusedId)
  if (focused) return focused.host
  let last: AppWindowFocus | null = null
  for (const window of windows) if (!last || window.focusedAt > last.focusedAt) last = window
  return last?.host ?? shownHost
}

/** A dashboard window to open again at the next launch: its Hermes and where its window was (stage 2b). */
export interface DashboardReopen {
  url: string
  place?: WindowPlace
}

/**
 * The stored list (open-dashboard-windows.json): every http(s) Hermes with a good place, one entry per window — a
 * Hermes can appear several times, as several windows can be open on one; anything else is left out.
 */
export function readDashboardReopen(value: unknown): DashboardReopen[] {
  if (!Array.isArray(value)) return []
  const entries: DashboardReopen[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') continue
    const url = (item as { url?: unknown }).url
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) continue
    const place = readPlace((item as { place?: unknown }).place)
    entries.push({ url, ...(place ? { place } : {}) })
  }
  return entries
}

/**
 * What the next launch reopens: the dashboard windows open now, in order (a Hermes as many times as it has windows),
 * then the ones this launch hasn't reopened yet (Conduit quit before the main window's dashboard opened) while their
 * Hermes is still saved.
 */
export function dashboardWindowsForNextLaunch(open: readonly DashboardReopen[], waiting: readonly DashboardReopen[], saved: readonly string[]): DashboardReopen[] {
  return [...open, ...waiting.filter(entry => saved.includes(entry.url))]
}

/**
 * The waiting dashboard windows to open now the main window shows a dashboard: those whose Hermes is still saved,
 * the one on screen included — a window of its own on that Hermes is no longer a repeat, since several may share it.
 */
export function dashboardWindowsDue(waiting: readonly DashboardReopen[], saved: readonly string[]): DashboardReopen[] {
  return waiting.filter(entry => saved.includes(entry.url))
}

/**
 * What the dashboard windows add to the main window's tray count and app badge: each Hermes counted once, however
 * many windows show it (its highest reported count), and never one the main window counts already — the Hermes on
 * screen, or a combined one live beside it, which its Needs you lists.
 */
export function windowsWaiting(counts: readonly { host: string; waiting: number; badge: number }[], countedByMain: readonly string[]): { waiting: number; badge: number } {
  const perHost = new Map<string, { waiting: number; badge: number }>()
  for (const count of counts) {
    if (countedByMain.includes(count.host)) continue
    const had = perHost.get(count.host)
    perHost.set(count.host, {
      waiting: Math.max(had?.waiting ?? 0, count.waiting),
      badge: Math.max(had?.badge ?? 0, count.badge)
    })
  }
  let waiting = 0
  let badge = 0
  for (const count of perHost.values()) {
    waiting += count.waiting
    badge += count.badge
  }
  return { waiting, badge }
}
