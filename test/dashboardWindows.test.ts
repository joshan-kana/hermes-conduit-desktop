import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  dashboardWindowHash,
  dashboardWindowHost,
  dashboardWindowOpens,
  dashboardWindowsDue,
  dashboardWindowsForNextLaunch,
  forgetAppWindowRecord,
  gatewayEventReachesWindow,
  keptWaitsCounted,
  lastFocusedWindowFor,
  menuCommandRoute,
  newWindowHostFor,
  notificationOwnersFor,
  notificationOwnershipChanges,
  ownsNotificationsFor,
  readDashboardReopen,
  windowsWaiting
} from '../src/shared/dashboardWindows'
import { MAX_KEPT } from '../src/main/keptHosts'
import strings from '../src/shared/strings.json'

describe('dashboard windows', () => {
  it('names its Hermes in the page hash, and reads it back', () => {
    const url = 'https://hermes.example:9119/sub?x=1'
    expect(dashboardWindowHost(dashboardWindowHash(url))).toBe(url)
    expect(dashboardWindowHost('#chat=%7B%7D')).toBeNull()
    expect(dashboardWindowHost('#dashboard=javascript%3Aalert(1)')).toBeNull()
    expect(dashboardWindowHost('#dashboard=%E0%A4%A')).toBeNull()
    expect(dashboardWindowHost('')).toBeNull()
  })

  it('opens another window on a saved Hermes, the one on screen included; duplicates share their Hermes’ kept slot', () => {
    const saved = ['https://a.example', 'https://b.example', 'https://c.example']
    const at = { shown: 'https://a.example', saved, open: ['https://b.example'], cap: 2 }
    expect(dashboardWindowOpens('https://a.example', at)).toBe(true)
    expect(dashboardWindowOpens('https://b.example', at)).toBe(true)
    expect(dashboardWindowOpens('https://c.example', at)).toBe(true)
    expect(dashboardWindowOpens('https://d.example', at)).toBe(false)
    // One other Hermes kept already, a window of its own again, at a cap of one: still its one slot.
    expect(dashboardWindowOpens('https://b.example', { ...at, open: ['https://b.example', 'https://b.example'], cap: 1 })).toBe(true)
    expect(dashboardWindowOpens('https://c.example', { ...at, open: ['https://b.example', 'https://b.example'], cap: 1 })).toBe(false)
  })

  it('finds the app window on a Hermes the user used last, and the Hermes New Window opens on', () => {
    const windows = [
      { id: 1, host: 'https://a.example', focusedAt: 5 },
      { id: 2, host: 'https://a.example', focusedAt: 9 },
      { id: 3, host: 'https://b.example', focusedAt: 12 }
    ]
    expect(lastFocusedWindowFor('https://a.example', windows)).toBe(2)
    expect(lastFocusedWindowFor('https://b.example', windows)).toBe(3)
    expect(lastFocusedWindowFor('https://c.example', windows)).toBeNull()
    // The app window in front: its Hermes.
    expect(newWindowHostFor({ focusedId: 2, windows, shownHost: 'https://a.example' })).toBe('https://a.example')
    expect(newWindowHostFor({ focusedId: 3, windows, shownHost: 'https://a.example' })).toBe('https://b.example')
    // A window that isn't an app window (a chat's own, Quick Ask) or none in front: the Hermes window used last.
    expect(newWindowHostFor({ focusedId: 99, windows, shownHost: 'https://a.example' })).toBe('https://b.example')
    expect(newWindowHostFor({ focusedId: null, windows, shownHost: 'https://a.example' })).toBe('https://b.example')
    // Nothing open at all: the Hermes on screen, or none.
    expect(newWindowHostFor({ focusedId: null, windows: [], shownHost: 'https://a.example' })).toBe('https://a.example')
    expect(newWindowHostFor({ focusedId: null, windows: [], shownHost: null })).toBeNull()
  })

  it('reads the reopen list: every http(s) Hermes with a good place, one entry per window, duplicates kept', () => {
    const place = { x: 10, y: 20, width: 900, height: 600, maximized: true }
    const read = readDashboardReopen([
      { url: 'https://a.example', place },
      { url: 'https://a.example' },
      { url: 'file:///etc/passwd' },
      { url: 'https://b.example', place: { x: 'no' } },
      null,
      'https://c.example',
      { url: 'https://c.example' }
    ])
    expect(read).toEqual([{ url: 'https://a.example', place }, { url: 'https://a.example' }, { url: 'https://b.example' }, { url: 'https://c.example' }])
    expect(readDashboardReopen({ url: 'https://a.example' })).toEqual([])
  })

  it('keeps every window open now, then the ones not reopened yet while their Hermes is saved', () => {
    const open = [
      { url: 'https://a.example', place: { x: 0, y: 0, width: 800, height: 600, maximized: false } },
      { url: 'https://a.example' }
    ]
    const waiting = [{ url: 'https://a.example' }, { url: 'https://b.example' }, { url: 'https://gone.example' }]
    expect(dashboardWindowsForNextLaunch(open, waiting, ['https://a.example', 'https://b.example'])).toEqual([
      ...open,
      { url: 'https://a.example' },
      { url: 'https://b.example' }
    ])
    expect(dashboardWindowsForNextLaunch(open, waiting, ['https://b.example'])).toEqual([...open, { url: 'https://b.example' }])
  })

  it('reopens each waiting window whose Hermes is still saved, the Hermes on screen included', () => {
    const waiting = [{ url: 'https://a.example' }, { url: 'https://b.example' }, { url: 'https://a.example' }, { url: 'https://gone.example' }]
    expect(dashboardWindowsDue(waiting, ['https://a.example', 'https://b.example'])).toEqual([
      { url: 'https://a.example' },
      { url: 'https://b.example' },
      { url: 'https://a.example' }
    ])
  })

  it('adds each Hermes’ waits to the tray and badge once, however many windows show it, but not one the main window counts already', () => {
    const counts = [
      { host: 'https://a.example', waiting: 2, badge: 3 },
      { host: 'https://a.example', waiting: 1, badge: 3 },
      { host: 'https://b.example', waiting: 1, badge: 1 },
      { host: 'https://c.example', waiting: 4, badge: 5 }
    ]
    expect(windowsWaiting(counts, ['https://b.example'])).toEqual({ waiting: 6, badge: 8 })
    expect(windowsWaiting(counts, ['https://b.example', 'https://a.example'])).toEqual({ waiting: 4, badge: 5 })
    expect(windowsWaiting([], [])).toEqual({ waiting: 0, badge: 0 })
  })

  it('says “twelve” where the cap is written, the window on screen and the eleven kept beside it', () => {
    expect(MAX_KEPT + 1).toBe(12)
    const capped = Object.keys(strings).filter(key => /up to twelve/.test(key))
    expect(capped.length).toBeGreaterThanOrEqual(2)
  })

  it('counts a kept Hermes in the main window only while it is live, the rule the tray sum shares', () => {
    expect(keptWaitsCounted('live')).toBe(true)
    for (const state of ['connecting', 'down', 'signIn'] as const) expect(keptWaitsCounted(state)).toBe(false)
  })

  it('gives notification ownership only to the last-used app window on each Hermes', () => {
    const windows = [
      { id: 1, host: 'https://a.example', focusedAt: 5 },
      { id: 2, host: 'https://a.example', focusedAt: 9 },
      { id: 3, host: 'https://b.example', focusedAt: 12 }
    ]
    const owners = notificationOwnersFor(windows, 1)
    expect(owners.get(1)).toBe(false)
    expect(owners.get(2)).toBe(true)
    expect(owners.get(3)).toBe(true)
    // Focusing the main window takes ownership back from the other window on that Hermes.
    const next = notificationOwnersFor([{ ...windows[0]!, focusedAt: 15 }, windows[1]!, windows[2]!], 1)
    expect(next.get(1)).toBe(true)
    expect(next.get(2)).toBe(false)
    expect(next.get(3)).toBe(true)
    // With no Hermes on screen the main window raises whatever notifications there are.
    expect(notificationOwnersFor([], 1).get(1)).toBe(true)
    expect(notificationOwnersFor([windows[2]!], null).get(3)).toBe(true)
  })

  it('sends only the ownership changes that actually flip', () => {
    const previous = new Map([
      [1, true],
      [2, false]
    ])
    const next = new Map([
      [1, false],
      [2, false],
      [3, true]
    ])
    expect(notificationOwnershipChanges(previous, next)).toEqual([
      { id: 1, owned: false },
      { id: 3, owned: true }
    ])
  })

  it('forgets every window record when a dashboard window closes', () => {
    const state = {
      browsers: new Map([[7, 'window'], [8, 'other']]),
      pages: new Set([7, 8]),
      counts: new Map([[7, { waiting: 1 }], [8, { waiting: 2 }]]),
      hosts: new Map([[7, 'https://a.example'], [8, 'https://b.example']]),
      notifyOwners: new Map([[7, true], [8, false]])
    }
    forgetAppWindowRecord(7, state)
    expect(state.browsers.has(7)).toBe(false)
    expect(state.pages.has(7)).toBe(false)
    expect(state.counts.has(7)).toBe(false)
    expect(state.hosts.has(7)).toBe(false)
    expect(state.notifyOwners.has(7)).toBe(false)
    expect(state.browsers.get(8)).toBe('other')
    expect(state.hosts.get(8)).toBe('https://b.example')
  })

  it('routes gateway events to app windows and only watched chat pages', () => {
    expect(gatewayEventReachesWindow({ isEvent: false, isMain: false, isDashboard: false, isFarHost: false, wants: false })).toBe(true)
    expect(gatewayEventReachesWindow({ isEvent: true, isMain: true, isDashboard: false, isFarHost: false, wants: false })).toBe(true)
    expect(gatewayEventReachesWindow({ isEvent: true, isMain: false, isDashboard: true, isFarHost: false, wants: false })).toBe(true)
    expect(gatewayEventReachesWindow({ isEvent: true, isMain: false, isDashboard: false, isFarHost: false, wants: true })).toBe(true)
    expect(gatewayEventReachesWindow({ isEvent: true, isMain: false, isDashboard: false, isFarHost: false, wants: false })).toBe(false)
    expect(gatewayEventReachesWindow({ isEvent: true, isMain: true, isDashboard: true, isFarHost: true, wants: true })).toBe(false)
  })

  it('decides whether a window owns its Hermes notifications, including when no Hermes is on screen', () => {
    const windows = [
      { id: 1, host: 'https://a.example', focusedAt: 5 },
      { id: 2, host: 'https://a.example', focusedAt: 9 },
      { id: 3, host: 'https://b.example', focusedAt: 12 }
    ]
    expect(ownsNotificationsFor({ windowId: 2, host: 'https://a.example', windows })).toBe(true)
    expect(ownsNotificationsFor({ windowId: 1, host: 'https://a.example', windows })).toBe(false)
    expect(ownsNotificationsFor({ windowId: 1, host: null, windows })).toBe(true)
    expect(ownsNotificationsFor({ windowId: 4, host: 'https://c.example', windows })).toBe(true)
  })

  it('routes menu commands: New Window always opens one, other commands go to a dashboard window in front or the main window', () => {
    const dashboardIds = new Set([7])
    expect(menuCommandRoute({ action: 'new-window', frontId: 7, dashboardIds })).toBe('new-window')
    expect(menuCommandRoute({ action: 'new-chat', frontId: 7, dashboardIds })).toBe('dashboard')
    expect(menuCommandRoute({ action: 'new-chat', frontId: 1, dashboardIds })).toBe('main')
    expect(menuCommandRoute({ action: 'new-chat', frontId: null, dashboardIds })).toBe('main')
  })
})

// These checks guard the source wiring (main/preload/renderer references and IPC names) that
// joins the window, tray and notification helpers tested above; the decision logic itself is
// exercised by the pure helper tests. A packaged Electron smoke test would cover registration.
describe('several windows on one Hermes: the wiring', () => {
  const source = (path: string) => readFileSync(join(__dirname, '..', path), 'utf8')
  const main = source('src/main/index.ts')
  const preload = source('src/preload/index.ts')
  const tray = source('src/main/tray.ts')
  const app = source('src/renderer/src/App.tsx')
  const titleBar = source('src/renderer/src/components/TitleBar.tsx')
  const notifications = source('src/renderer/src/state/notifications.ts')

  it('New Window opens another window on the Hermes in front, and the brand buttons open new windows too', () => {
    expect(app).not.toContain('NEW_WINDOW_EVENT')
    expect(titleBar).not.toContain('NEW_WINDOW_EVENT')
    expect(app).toContain('void window.conduit.newWindow?.()')
    expect(app).not.toContain('To open a Hermes in a new window')
    expect(preload).toContain('newWindow: () => ipcRenderer.invoke(IPC.newWindow),')
    expect(tray).toContain('newWindow: () => void')
    expect(tray).toContain('click: () => this.deps.newWindow()')
    expect(main).toContain('newWindow: () => void newWindowForFront(),')
    expect(main).toContain('const route = menuCommandRoute({')
    expect(main).toContain('if (route === \'new-window\') {\n      newWindowForFront()\n      return\n    }')
    expect(main).toContain('ipcMain.handle(IPC.newWindow, event => {\n    const host = newWindowHostFor({ focusedId: event.sender.id, windows: focusedAppWindows(), shownHost })\n    return !!host && openDashboardWindow(host)\n  })')
    expect(titleBar).toContain('host-window')
  })

  it('opens a window on any saved Hermes, several per Hermes, and brings the last-used window forward on a chat or a switch', () => {
    // Open in New Window always opens another; it no longer forwards to the main window or an existing one.
    expect(main).toContain('if (!dashboardWindowOpens(url, { shown: shownHost, saved: savedUrls(), open: pinnedWindowHosts(), cap: MAX_KEPT })) return false')
    expect(main).not.toContain('dashboardWindowFor(')
    expect(main).toContain('const own = lastDashboardWindowFor(url)\n  if (own && !own.isDestroyed()) {')
    expect(main).toContain('const own = host && host !== shownHost ? lastDashboardWindowFor(host) : undefined')
    // Removing a Hermes closes every window on it.
    expect(main).toContain('for (const [id, window] of [...dashboardBrowsers]) if (windowHosts.get(id) === url && !window.isDestroyed()) window.close()')
  })

  it('lets a dashboard window on the Hermes on screen hear every event, as the main window does', () => {
    expect(main).toContain('gatewayEventReachesWindow({')
    expect(main).toContain('isDashboard: dashboardPages.has(id)')
  })

  it('counts a Hermes once in the tray and badge, leaving out the Hermes on screen besides the combined live ones', () => {
    expect(main).toContain('const countedByMain = [...(shownHost ? [shownHost] : []), ...combined]')
    expect(main).toContain('const extra = windowsWaiting(counts, countedByMain)')
  })

  it('reopens every window, a Hermes as often as it had windows, the Hermes on screen included', () => {
    expect(main).toContain('for (const entry of dashboardWindowsDue(waiting, savedUrls())) openDashboardWindow(entry.url, entry.place)')
    expect(main).toContain('return dashboardWindowsForNextLaunch(open, dashboardWindowsWaiting(), savedUrls())')
  })

  it('tells only the app window a Hermes was used in last to notify for it, and the others stay quiet', () => {
    expect(main).toContain('ipcMain.handle(IPC.ownsNotifications, event => {')
    expect(main).toContain('contents.send(IPC.notifyOwnership, owned)')
    expect(preload).toContain('ownsNotifications: () => ipcRenderer.invoke(IPC.ownsNotifications),')
    expect(preload).toContain('onNotifyOwnership: listener => listen<boolean>(IPC.notifyOwnership, listener),')
    expect(app).toContain('void window.conduit.ownsNotifications?.().then(owned => live && setNotificationsOwned(owned), () => undefined)')
    expect(app).toContain('const off = window.conduit.onNotifyOwnership?.(owned => setNotificationsOwned(owned))')
    expect(app).toContain('if (!notificationsOwned()) return')
    expect(notifications).toContain('if (!owned) return null')
  })
})
