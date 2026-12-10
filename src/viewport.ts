/**
 * iPhone home-screen apps (iOS 26) launch with a web view that is shorter than the
 * screen by the status bar height (viewport 793 on an 852pt iPhone 15), and only that
 * area is drawn. iOS gives the app the full screen only while the document is scrolled
 * away from the top, and takes it back when it returns to 0.
 *
 * So in that situation we "pin" the document: make it a little taller than the screen
 * and keep it scrolled by 1px. The app shell is position:fixed, so nothing visibly moves.
 *
 * Sets the CSS variable --app-h on <html> to the height iOS actually draws.
 */

export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches
}

const isIPhone = () => /iPhone|iPod/.test(navigator.userAgent)

/** Full screen height for the current orientation (iOS keeps screen size in portrait). */
function screenHeight() {
  const portrait = matchMedia('(orientation: portrait)').matches
  return portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
}

/** True when iOS gave the home-screen app less height than the screen. */
export function isShortViewport() {
  return isStandalone() && isIPhone() && window.innerHeight < screenHeight() - 1
}

/** Diagnostics shown on the Account tab. */
export const viewportLog: string[] = []
let pinned = false

function update() {
  document.documentElement.style.setProperty('--app-h', `${window.innerHeight}px`)
}

/** Keep the document scrolled away from the top (iOS shrinks the web view at 0). */
function keepScrolled() {
  if (pinned && window.scrollY < 1) window.scrollTo(0, 1)
}

function pin(reason: string) {
  if (!pinned) {
    if (!isShortViewport()) return
    pinned = true
    document.documentElement.classList.add('vp-pin')
    window.addEventListener('scroll', keepScrolled, { passive: true })
    // Backup in case a scroll event is missed (they are tied to rendering frames).
    setInterval(keepScrolled, 1000)
    viewportLog.push(`pinned (${reason}) at ${window.innerHeight}`)
  }
  keepScrolled()
  setTimeout(() => {
    update()
    viewportLog.splice(1, viewportLog.length, `now ${window.innerHeight}`)
  }, 300)
}

export function isPinned() {
  return pinned
}

export function trackAppHeight() {
  update()
  const onResize = () => {
    update()
    keepScrolled()
  }
  for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, onResize)
  window.visualViewport?.addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pin('resume')
    update()
  })
  setTimeout(() => pin('launch'), 50)
  setTimeout(() => pin('retry'), 800)
}
