/**
 * vitepress-mermaid-zoom — VitePress plugin that adds a hover zoom button
 * to every rendered Mermaid diagram and opens a zoomable / pannable
 * lightbox preview.  Ported from the Typora mermaid-zoom community plugin
 * and adapted to the VitePress DOM structure, CSS variables, and SPA
 * navigation lifecycle.
 *
 * API (mirrors vitepress-mermaid-renderer conventions):
 *   import { createMermaidZoom } from "vitepress-mermaid-zoom"
 *   const zoom = createMermaidZoom()
 *
 * In a VitePress theme / enhanceApp hook:
 *   export default { enhanceApp() { createMermaidZoom() } }
 *
 * The returned instance is a singleton — subsequent calls return the same
 * object and are safe no-ops.
 */

// ---------------------------------------------------------------------------
// Selectors — broad enough to cover different VitePress mermaid integrations
// ---------------------------------------------------------------------------

const PANEL_SELECTOR = [
  '.mermaid-wrapper',                 // vitepress-mermaid-renderer wrapper
  '.mermaid-container',               // vitepress-mermaid-renderer inner
  '.language-mermaid',                // native VitePress fenced code blocks
  '.mermaid',                         // generic mermaid diagram container
  '[lang="mermaid"]',
  '[data-lang="mermaid"]',
].join(',')

// SVG child elements that strongly indicate a Mermaid-rendered diagram
const MERMAID_SVG_MARKERS = [
  '.node', '.edgePath', '.cluster',
  '.flowchart-link', '.messageText',
  '.actor', '.loopLine', '.er', '.pieTitle',
]

const STARTUP_SCAN_DELAYS = [0, 250, 1000, 2500]
const ROUTE_SCAN_DELAYS   = [0, 300, 1200]

// ---------------------------------------------------------------------------
// CSS (injected once at init)
// ---------------------------------------------------------------------------

const STYLE_ID = 'vitepress-mermaid-zoom-styles'

function injectStyles() {
  if (typeof document === 'undefined') return
  if (document.getElementById(STYLE_ID)) return

  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = getCSS()
  document.head.appendChild(style)
}

function getCSS() {
  return /* css */ `
/* ---- host & hover button ---- */
.mermaid-zoom-host {
  position: relative;
}

.mermaid-zoom-btn {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 20;
  display: inline-grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.28));
  border-radius: 999px;
  background: var(--vp-c-bg, #fff);
  background: color-mix(in srgb, var(--vp-c-bg, #fff) 82%, transparent);
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14);
  color: var(--vp-c-text-1, #24292f);
  cursor: pointer;
  font-size: 17px;
  line-height: 1;
  opacity: 0;
  transform: translateY(-2px);
  transition: opacity 140ms ease, transform 140ms ease, background 140ms ease, box-shadow 140ms ease;
  backdrop-filter: blur(10px);
}

.mermaid-zoom-host:hover .mermaid-zoom-btn,
.mermaid-zoom-btn:focus-visible {
  opacity: 1;
  transform: translateY(0);
}

.mermaid-zoom-btn:hover {
  background: var(--vp-c-bg-soft, rgba(100, 116, 139, 0.08));
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.2);
}

.mermaid-zoom-btn::after {
  position: absolute;
  top: 50%;
  right: calc(100% + 10px);
  max-width: 220px;
  padding: 5px 8px;
  border: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.24));
  border-radius: 7px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  color: var(--vp-c-text-1, #24292f);
  content: attr(data-tooltip);
  font-size: 12px;
  line-height: 1.45;
  opacity: 0;
  pointer-events: none;
  transform: translate(4px, -50%);
  transition: opacity 140ms ease, transform 140ms ease;
  white-space: nowrap;
}

.mermaid-zoom-btn:hover::after,
.mermaid-zoom-btn:focus-visible::after {
  opacity: 1;
  transform: translate(0, -50%);
}

/* ---- overlay / backdrop ---- */
.mermaid-zoom-overlay {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 28px;
  background: rgba(15, 23, 42, 0.42);
  background: color-mix(in srgb, var(--vp-c-bg, #fff) 30%, rgba(15, 23, 42, 0.54));
  backdrop-filter: blur(6px);
}

/* ---- dialog ---- */
.mermaid-zoom-dialog {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  width: min(94vw, 1600px);
  height: min(92vh, 1100px);
  overflow: visible;
  border: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.22));
  border-radius: 14px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 28px 90px rgba(0, 0, 0, 0.36);
}

/* ---- toolbar ---- */
.mermaid-zoom-toolbar {
  position: relative;
  z-index: 3;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.2));
  background: var(--vp-c-bg, #fff);
  color: var(--vp-c-text-1, #24292f);
  overflow: visible;
  user-select: none;
}

.mermaid-zoom-hint {
  grid-column: 2;
  justify-self: center;
  font-size: 15px;
  line-height: 1.35;
  opacity: 0.78;
  color: var(--vp-c-text-2, #666);
}

.mermaid-zoom-toolbar-btn {
  position: relative;
  justify-self: end;
  width: 40px;
  height: 40px;
  border: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.24));
  border-radius: 999px;
  background: var(--vp-c-bg-soft, rgba(100, 116, 139, 0.12));
  color: var(--vp-c-text-1, #24292f);
  cursor: pointer;
  font-size: 21px;
  line-height: 1;
  padding: 0;
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
}

.mermaid-zoom-toolbar-btn:first-of-type {
  grid-column: 3;
  margin-left: auto;
  margin-right: 48px;
}

.mermaid-zoom-toolbar-btn:last-of-type {
  grid-column: 3;
  position: absolute;
  right: 14px;
}

.mermaid-zoom-toolbar-btn:hover {
  background: var(--vp-c-bg-mute, rgba(100, 116, 139, 0.08));
  box-shadow: 0 8px 22px rgba(15, 23, 42, 0.12);
}

.mermaid-zoom-toolbar-btn::after {
  position: absolute;
  bottom: calc(100% + 8px);
  right: 0;
  z-index: 10;
  padding: 4px 7px;
  border: 1px solid var(--vp-c-border, rgba(100, 116, 139, 0.24));
  border-radius: 7px;
  background: var(--vp-c-bg, #fff);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  color: var(--vp-c-text-1, #24292f);
  content: attr(data-tooltip);
  font-size: 13px;
  line-height: 1.35;
  opacity: 0;
  pointer-events: none;
  transform: translateY(4px);
  transition: opacity 140ms ease, transform 140ms ease;
  white-space: nowrap;
}

.mermaid-zoom-toolbar-btn:hover::after,
.mermaid-zoom-toolbar-btn:focus-visible::after {
  opacity: 1;
  transform: translateY(0);
}

/* ---- viewport ---- */
.mermaid-zoom-viewport {
  position: relative;
  z-index: 1;
  overflow: hidden;
  border-radius: 0 0 14px 14px;
  cursor: grab;
  background:
    linear-gradient(rgba(100, 116, 139, 0.08) 1px, transparent 1px),
    linear-gradient(90deg, rgba(100, 116, 139, 0.08) 1px, transparent 1px),
    var(--vp-c-bg, #fff);
  background-size: 24px 24px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}

.mermaid-zoom-viewport.is-dragging {
  cursor: grabbing;
}

.mermaid-zoom-content {
  position: absolute;
  display: inline-block;
}

.mermaid-zoom-svg {
  display: block;
  max-width: none !important;
  max-height: none !important;
}
`
}

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function readSvgLength(svg, name) {
  const value = svg.getAttribute(name)
  if (!value) return 0
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// ---------------------------------------------------------------------------
// MermaidZoom — singleton class
// ---------------------------------------------------------------------------

class MermaidZoom {
  /** @type {MermaidZoom|null} */
  static instance = null

  constructor() {
    /** @type {MutationObserver|null} */
    this.observer = null

    /** @type {(() => void)|null} active lightbox close handler */
    this.activeClose = null

    /** @type {number} requestAnimationFrame id for batched scans */
    this.scanFrame = 0

    /** @type {Set<Element>} scan roots accumulated since last frame */
    this.pendingScanRoots = new Set()

    /** @type {Set<ReturnType<setTimeout>>} active delayed-scan timers */
    this.delayedScanTimers = new Set()

    /** @type {number} last known mouse X position */
    this.mouseX = 0

    /** @type {number} last known mouse Y position */
    this.mouseY = 0

    /** @type {boolean} whether init() has been called */
    this.initialized = false

    // ---- bound event handlers (stored so they can be removed) ----

    this._handlePointerScan = (event) => {
      this.queueScan(this._getEventScanRoot(event))
    }

    this._handleActivationScan = (event) => {
      const root = this._getEventScanRoot(event)
      ROUTE_SCAN_DELAYS.forEach((delay) => this.scheduleScan(root, delay))
    }

    this._handleMousemove = (event) => {
      this.mouseX = event.clientX
      this.mouseY = event.clientY
    }

    this._handleKeydown = (event) => {
      // Escape: close lightbox (capture phase — fires before anyone else)
      if (event.key === 'Escape' && this.activeClose) {
        event.preventDefault()
        event.stopPropagation()
        event.stopImmediatePropagation()
        this.activeClose()
        return
      }

      // 'F' key: open lightbox when mouse is over a Mermaid diagram
      if (
        event.key?.toLowerCase() !== 'f' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      ) {
        return
      }
      if (this.activeClose) return

      const el = document.elementFromPoint(this.mouseX, this.mouseY)
      if (!el) return

      const host = el.closest('.mermaid-zoom-host')
      if (!(host instanceof HTMLElement)) return

      event.preventDefault()
      event.stopPropagation()
      const svg = host.querySelector('svg')
      if (svg) this.openLightbox(svg)
    }

    this._handleRouteChange = () => {
      // Drop everything queued for the previous page
      this.delayedScanTimers.forEach((timer) => clearTimeout(timer))
      this.delayedScanTimers.clear()
      this.pendingScanRoots.clear()
      if (this.scanFrame) {
        cancelAnimationFrame(this.scanFrame)
        this.scanFrame = 0
      }
      // Re-scan the new page after short delays (hydration may still be in
      // progress, so staggered scans are more reliable)
      ROUTE_SCAN_DELAYS.forEach((delay) => this.scheduleScan(document.body, delay))
    }

    this._handleFullscreenChange = () => {
      // When fullscreen exits we may need to re-position — no-op for zoom
    }
  }

  // -----------------------------------------------------------------------
  // Public API (mirrors vitepress-mermaid-renderer conventions)
  // -----------------------------------------------------------------------

  /**
   * Return the shared singleton, creating and initialising it on first call.
   * @returns {MermaidZoom}
   */
  static getInstance() {
    if (!MermaidZoom.instance) {
      MermaidZoom.instance = new MermaidZoom()
    }
    return MermaidZoom.instance
  }

  /**
   * Initialise the plugin: inject CSS, attach DOM listeners, start
   * scanning for diagrams, and wire VitePress route-change hooks.
   *
   * Safe to call multiple times — subsequent calls are no-ops.
   * @returns {MermaidZoom} this (for chaining)
   */
  init() {
    if (this.initialized) return this
    if (typeof window === 'undefined' || typeof document === 'undefined') return this

    this.initialized = true

    injectStyles()
    console.info('[Mermaid Zoom] initialized')

    // Staggered startup scans
    STARTUP_SCAN_DELAYS.forEach((delay) => this.scheduleScan(document.body, delay))

    // Event listeners (capture phase so we see events before other handlers
    // might stop propagation)
    document.addEventListener('pointerover', this._handlePointerScan, true)
    document.addEventListener('focusin', this._handleActivationScan, true)
    document.addEventListener('mousemove', this._handleMousemove, true)
    window.addEventListener('keydown', this._handleKeydown, true)

    // DOM mutation observer — picks up diagrams added dynamically
    if (typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of Array.from(mutation.addedNodes)) {
            if (node instanceof Element) {
              this.queueScan(node)
            }
          }
        }
      })
      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
      })
    }

    // VitePress SPA route changes
    window.addEventListener('popstate', this._handleRouteChange)
    document.addEventListener('vitepress:routeChanged', this._handleRouteChange)

    // Fullscreen change
    document.addEventListener('fullscreenchange', this._handleFullscreenChange)

    return this
  }

  /**
   * Tear down all listeners, observers, timers, and DOM modifications.
   * The instance can be re-initialised later via {@link init}.
   */
  destroy() {
    this.observer?.disconnect()
    this.observer = null

    this.activeClose?.()
    this.activeClose = null

    this.delayedScanTimers.forEach((timer) => clearTimeout(timer))
    this.delayedScanTimers.clear()
    this.pendingScanRoots.clear()

    if (this.scanFrame) {
      cancelAnimationFrame(this.scanFrame)
      this.scanFrame = 0
    }

    document.removeEventListener('pointerover', this._handlePointerScan, true)
    document.removeEventListener('focusin', this._handleActivationScan, true)
    document.removeEventListener('mousemove', this._handleMousemove, true)
    window.removeEventListener('keydown', this._handleKeydown, true)

    window.removeEventListener('popstate', this._handleRouteChange)
    document.removeEventListener('vitepress:routeChanged', this._handleRouteChange)
    document.removeEventListener('fullscreenchange', this._handleFullscreenChange)

    this._removeAllButtons()

    this.initialized = false
  }

  // -----------------------------------------------------------------------
  // Scanning
  // -----------------------------------------------------------------------

  /**
   * Walk up from the event target to find a reasonable scan root.
   * In VitePress there is no `#write` container, so we return the target's
   * nearest relevant ancestor or the target itself.
   * @param {Event} event
   * @returns {Element}
   */
  _getEventScanRoot(event) {
    const target = event.target
    if (!(target instanceof Element)) return document.body

    // Climb up to a layout-level container, but don't go past it
    const layout = target.closest('.Layout, .VPDoc, .vp-doc, main, article')
    return layout ?? target
  }

  /**
   * Schedule a scan of `root` after `delay` ms.
   * @param {Element} root
   * @param {number} [delay]
   */
  scheduleScan(root, delay) {
    if (!delay) {
      this.queueScan(root)
      return
    }
    const timer = setTimeout(() => {
      this.delayedScanTimers.delete(timer)
      this.queueScan(root)
    }, delay)
    this.delayedScanTimers.add(timer)
  }

  /**
   * Enqueue a scan root; multiple calls within the same animation frame
   * are batched into a single `scan()` call.
   * @param {Element|null|undefined} root
   */
  queueScan(root) {
    if (!root) return

    this.pendingScanRoots.add(root)
    if (this.scanFrame) return // already scheduled

    this.scanFrame = requestAnimationFrame(() => {
      const roots = Array.from(this.pendingScanRoots)
      this.pendingScanRoots.clear()
      this.scanFrame = 0
      roots.forEach((scanRoot) => this.scan(scanRoot))
    })
  }

  /**
   * Discover Mermaid diagram elements inside `root` and bind the zoom
   * button to each unique container.
   * @param {Element} root
   */
  scan(root) {
    const candidates = new Set()

    // 1. Direct matches and descendants matching PANEL_SELECTOR
    if (root instanceof Element && root.matches?.(PANEL_SELECTOR)) {
      candidates.add(root)
    }
    root.querySelectorAll?.(PANEL_SELECTOR).forEach((candidate) => {
      candidates.add(candidate)
    })

    // 2. SVG-based discovery: find every <svg> that looks like a Mermaid
    //    diagram and locate its host container.
    const svgRoot = root instanceof SVGSVGElement ? [root] : []
    const svgCandidates = [
      ...svgRoot,
      ...Array.from(root.querySelectorAll?.('svg') ?? []),
    ]

    for (const svg of svgCandidates) {
      if (this._isMermaidSvg(svg)) {
        const host = this._findHostForSvg(svg)
        if (host) candidates.add(host)
      }
    }

    // 3. Bind the zoom button to every discovered container
    for (const candidate of candidates) {
      if (candidate instanceof HTMLElement) {
        this._bindPanel(candidate)
      }
    }
  }

  // -----------------------------------------------------------------------
  // Mermaid detection
  // -----------------------------------------------------------------------

  /**
   * Heuristic: does `svg` look like a Mermaid-rendered diagram?
   * @param {SVGSVGElement} svg
   * @returns {boolean}
   */
  _isMermaidSvg(svg) {
    // Never match our own lightbox SVGs
    if (svg.closest('.mermaid-zoom-overlay')) return false

    const id = (svg.getAttribute('id') ?? '').toLowerCase()
    const label = (svg.getAttribute('aria-roledescription') ?? '').toLowerCase()
    const parent = svg.closest(PANEL_SELECTOR)

    return Boolean(
      parent ||
        id.includes('mermaid') ||
        label.includes('mermaid') ||
        MERMAID_SVG_MARKERS.some((sel) => svg.querySelector(sel)),
    )
  }

  /**
   * Walk up from an SVG to find the best host element for the zoom button.
   * @param {SVGSVGElement} svg
   * @returns {HTMLElement|null}
   */
  _findHostForSvg(svg) {
    const knownHost = svg.closest(PANEL_SELECTOR)
    if (knownHost instanceof HTMLElement) return knownHost
    return svg.parentElement
  }

  // -----------------------------------------------------------------------
  // Panel binding
  // -----------------------------------------------------------------------

  /**
   * Attach a hover zoom button to `panel` (unless already bound).
   * @param {HTMLElement} panel
   */
  _bindPanel(panel) {
    if (panel.dataset.mermaidZoomBound === '1') return
    if (panel.closest('.mermaid-zoom-overlay')) return

    const svg = panel.querySelector('svg')
    if (!svg) return

    panel.dataset.mermaidZoomBound = '1'
    panel.classList.add('mermaid-zoom-host')

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'mermaid-zoom-btn'
    button.dataset.tooltip = 'Zoom diagram (F)'
    button.setAttribute('aria-label', 'Zoom diagram (F)')
    button.innerHTML = '<span aria-hidden="true">⤢</span>'

    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      const latestSvg = panel.querySelector('svg')
      if (latestSvg) this.openLightbox(latestSvg)
    })

    panel.appendChild(button)
  }

  /**
   * Remove all zoom buttons and data attributes from the DOM.
   */
  _removeAllButtons() {
    document.querySelectorAll('.mermaid-zoom-btn').forEach((btn) => btn.remove())
    document.querySelectorAll('[data-mermaid-zoom-bound="1"]').forEach((panel) => {
      panel.removeAttribute('data-mermaid-zoom-bound')
      panel.classList.remove('mermaid-zoom-host')
    })
  }

  // -----------------------------------------------------------------------
  // Lightbox
  // -----------------------------------------------------------------------

  /**
   * Open a zoomable / pannable lightbox showing a clone of `sourceSvg`.
   * Only one lightbox can be open at a time.
   * @param {SVGSVGElement} sourceSvg
   */
  openLightbox(sourceSvg) {
    // Close any existing lightbox first
    this.activeClose?.()

    // ---- build DOM ----
    const overlay = document.createElement('div')
    overlay.className = 'mermaid-zoom-overlay'

    const dialog = document.createElement('div')
    dialog.className = 'mermaid-zoom-dialog'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-label', 'Mermaid diagram zoom preview')

    const toolbar = document.createElement('div')
    toolbar.className = 'mermaid-zoom-toolbar'

    const hint = document.createElement('div')
    hint.className = 'mermaid-zoom-hint'
    hint.textContent = 'Scroll to zoom  ·  Drag to pan  ·  Esc to close'

    const resetBtn = document.createElement('button')
    resetBtn.type = 'button'
    resetBtn.className = 'mermaid-zoom-toolbar-btn'
    resetBtn.dataset.tooltip = 'Reset view'
    resetBtn.setAttribute('aria-label', 'Reset view')
    resetBtn.innerHTML = '<span aria-hidden="true">↺</span>'

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'mermaid-zoom-toolbar-btn'
    closeBtn.dataset.tooltip = 'Close'
    closeBtn.setAttribute('aria-label', 'Close')
    closeBtn.innerHTML = '<span aria-hidden="true">×</span>'

    const viewport = document.createElement('div')
    viewport.className = 'mermaid-zoom-viewport'

    const content = document.createElement('div')
    content.className = 'mermaid-zoom-content'

    // Clone the SVG (strip inline styles that might constrain it)
    const clonedSvg = /** @type {SVGSVGElement} */ (sourceSvg.cloneNode(true))
    clonedSvg.removeAttribute('style')
    clonedSvg.classList.add('mermaid-zoom-svg')

    // Measure the source SVG (both CSS-rendered size and attribute dimensions)
    const sourceRect = sourceSvg.getBoundingClientRect()
    const sourceWidth = readSvgLength(sourceSvg, 'width')
    const sourceHeight = readSvgLength(sourceSvg, 'height')
    const baseWidth = Math.max(sourceRect.width, sourceWidth, 1)
    const baseHeight = Math.max(sourceRect.height, sourceHeight, 1)

    // Ensure a viewBox exists so scaling works correctly
    if (!clonedSvg.getAttribute('viewBox')) {
      clonedSvg.setAttribute('viewBox', `0 0 ${baseWidth} ${baseHeight}`)
    }

    // ---- state ----
    let scale = 1
    let x = 0
    let y = 0
    let isDragging = false
    let lastX = 0
    let lastY = 0

    // ---- render ----
    const render = () => {
      clonedSvg.style.width = `${Math.max(1, baseWidth * scale)}px`
      clonedSvg.style.height = `${Math.max(1, baseHeight * scale)}px`
      content.style.left = `${x}px`
      content.style.top = `${y}px`
    }

    const resetView = () => {
      const fitScale = Math.min(
        2,
        Math.max(0.1, (viewport.clientWidth - 64) / (baseWidth + 48)),
        Math.max(0.1, (viewport.clientHeight - 64) / (baseHeight + 48)),
      )
      scale = fitScale
      x = Math.max(24, (viewport.clientWidth - (baseWidth * scale + 48)) / 2)
      y = Math.max(24, (viewport.clientHeight - (baseHeight * scale + 48)) / 2)
      render()
    }

    // ---- close ----
    const close = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      overlay.remove()
      if (this.activeClose === close) {
        this.activeClose = null
      }
    }

    // ---- drag ----
    const onPointerMove = (event) => {
      if (!isDragging) return
      x += event.clientX - lastX
      y += event.clientY - lastY
      lastX = event.clientX
      lastY = event.clientY
      render()
    }

    const onPointerUp = () => {
      isDragging = false
      viewport.classList.remove('is-dragging')
    }

    // ---- zoom (wheel) ----
    viewport.addEventListener('wheel', (event) => {
      event.preventDefault()

      const rect = viewport.getBoundingClientRect()
      const localX = event.clientX - rect.left
      const localY = event.clientY - rect.top
      const beforeX = (localX - x - 24) / scale
      const beforeY = (localY - y - 24) / scale
      const nextScale = clamp(scale * (event.deltaY < 0 ? 1.12 : 0.88), 0.1, 8)

      scale = nextScale
      x = localX - 24 - beforeX * scale
      y = localY - 24 - beforeY * scale
      render()
    }, { passive: false })

    // ---- drag start ----
    viewport.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      isDragging = true
      lastX = event.clientX
      lastY = event.clientY
      viewport.classList.add('is-dragging')
      viewport.setPointerCapture(event.pointerId)
    })

    // ---- background click to close ----
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close()
    })

    // ---- button handlers ----
    closeBtn.addEventListener('click', close)
    resetBtn.addEventListener('click', resetView)

    // ---- global drag listeners ----
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)

    // ---- assemble & attach ----
    content.appendChild(clonedSvg)
    viewport.appendChild(content)
    toolbar.append(hint, resetBtn, closeBtn)
    dialog.append(toolbar, viewport)
    overlay.appendChild(dialog)
    document.body.appendChild(overlay)

    this.activeClose = close

    // Initial fit-to-viewport
    requestAnimationFrame(resetView)
  }
}

// ---------------------------------------------------------------------------
// Factory function (mirrors createMermaidRenderer convention)
// ---------------------------------------------------------------------------

/**
 * Creates (or returns the existing) MermaidZoom singleton and initialises it.
 *
 * Use this inside a VitePress `enhanceApp` hook or theme setup:
 *
 * ```js
 * import { createMermaidZoom } from "vitepress-mermaid-zoom"
 *
 * export default {
 *   enhanceApp() {
 *     createMermaidZoom()
 *   }
 * }
 * ```
 *
 * @returns {MermaidZoom} The shared singleton instance.
 */
export function createMermaidZoom() {
  return MermaidZoom.getInstance().init()
}

export { MermaidZoom }
