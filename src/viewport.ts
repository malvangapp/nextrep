/**
 * iPhone home-screen apps can report a viewport that is shorter than the screen
 * (by the status bar height), which leaves the bottom menu floating above the
 * bottom edge. In that mode the app always fills the whole screen, so we size the
 * app shell to the screen height instead. Everywhere else the reported height is used.
 *
 * Sets the CSS variable --app-h on <html>.
 */

export function isStandalone() {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    matchMedia('(display-mode: standalone)').matches
}

const isIPhone = () => /iPhone|iPod/.test(navigator.userAgent)

export function appHeight() {
  let h = window.innerHeight
  if (isStandalone() && isIPhone()) {
    // iOS keeps screen.width/height in portrait orientation.
    const portrait = matchMedia('(orientation: portrait)').matches
    const full = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height)
    h = Math.max(h, full)
  }
  return h
}

function update() {
  document.documentElement.style.setProperty('--app-h', `${appHeight()}px`)
}

export function trackAppHeight() {
  update()
  for (const ev of ['resize', 'orientationchange', 'pageshow']) window.addEventListener(ev, update)
  document.addEventListener('visibilitychange', update)
  // iOS sometimes settles the viewport shortly after launch.
  setTimeout(update, 300)
  setTimeout(update, 1000)
}
