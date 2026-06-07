# vitepress-mermaid-zoom

A VitePress plugin that adds a hover zoom button to every rendered Mermaid
diagram and opens a zoomable / pannable lightbox preview.

Ported from the [Typora mermaid-zoom community plugin][typora-zoom] and
adapted to VitePress's DOM structure, CSS variables, and SPA navigation
lifecycle.

[typora-zoom]: https://github.com/typora-community-plugin/mermaid-zoom

## Features

- **Hover button** — a ⤢ button appears on the top-right corner when you
  hover over any Mermaid diagram
- **Lightbox preview** — click the button or press the `F` key to open a
  full-screen zoomable dialog
- **Wheel zoom** — scroll to zoom in/out (0.1×–8×), centered on the
  cursor position
- **Drag to pan** — grab and drag to move around large diagrams
- **Reset view** — ↺ button fits the diagram to the viewport
- **Keyboard shortcuts** — `F` to open, `Esc` to close
- **Grid background** — dotted grid makes zoom level obvious
- **Light / dark theme** — uses VitePress CSS variables
  (`var(--vp-c-*)`) so it follows the active theme automatically
- **SPA-aware** — re-scans the page after every client-side navigation

## Installation

```bash
npm install vitepress-mermaid-zoom
```

> **Peer dependencies:** `vitepress ^1.6.0` and `mermaid >=10.0.0`.
> You also need a way to render Mermaid diagrams into SVG on the page —
> see [Usage](#usage) below.

## Usage

### 1. Ensure Mermaid diagrams are rendered

This plugin **only adds zoom controls** — it does not render diagrams.
You must already have Mermaid SVGs on the page.  The simplest setup with
VitePress:

**.vitepress/config.mts**

```ts
// No special config needed — VitePress renders ```mermaid blocks
// as .language-mermaid containers by default.
```

**.vitepress/theme/index.ts**

```ts
import { h, nextTick } from "vue"
import DefaultTheme from "vitepress/theme"
import mermaid from "mermaid"
import { createMermaidZoom } from "vitepress-mermaid-zoom"

let mermaidReady = false

async function render() {
  if (typeof window === "undefined") return
  if (!mermaidReady) {
    mermaid.initialize({ startOnLoad: false })
    mermaidReady = true
  }
  // Convert .language-mermaid blocks → clean mermaid divs → render SVG
  document.querySelectorAll(".language-mermaid").forEach((el) => {
    const code = el.querySelector("pre code")
    if (!code) return
    const div = document.createElement("div")
    div.className = "mermaid"
    div.textContent = code.textContent ?? ""
    el.replaceWith(div)
  })
  await mermaid.run({ querySelector: ".mermaid" })
  createMermaidZoom()
}

export default {
  extends: DefaultTheme,
  Layout: () => {
    nextTick(() => render())
    document.addEventListener("vitepress:routeChanged", () => nextTick(render))
    return h(DefaultTheme.Layout)
  },
}
```

### 2. Standalone usage (if you already render mermaid another way)

```ts
import { createMermaidZoom } from "vitepress-mermaid-zoom"

// Call once — the singleton scans the page, attaches hover buttons,
// and listens for navigation events.
createMermaidZoom()
```

## API

```ts
import { createMermaidZoom, MermaidZoom } from "vitepress-mermaid-zoom"

// Factory function — creates (or returns existing) singleton and
// initialises it.  Safe to call multiple times.
const zoom: MermaidZoom = createMermaidZoom()

// The class is also exported directly
MermaidZoom.getInstance()  // get singleton (does NOT auto-init)
MermaidZoom.getInstance().init()   // same as createMermaidZoom()
MermaidZoom.getInstance().destroy() // remove all listeners & DOM changes
```

## How it works

1. Scans the DOM for mermaid SVG containers (`.mermaid-wrapper`,
   `.language-mermaid`, `.mermaid-container`, etc.)
2. Adds `position: relative` to each host and appends a small ⤢ button
3. When you click the button (or press `F` while hovering), it clones
   the SVG into a full-screen dialog with zoom and pan controls
4. On VitePress SPA navigation (`vitepress:routeChanged`), it re-scans
   the new page automatically

## License

MIT
