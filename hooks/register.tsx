import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Cam, Focus, Kind, Node, Turn, View } from '../types'

const PANE = 'buscas'

const RUST = '#B7410E'
const RUST_LIGHT = '#DBA086'
const BLUE = '#378ADD'
const BLUE_LIGHT = '#9BC4EE'
const AMBER = '#C98A00'
const GRAY = '#8B8A84'

const MAX_TURNS = 30
const MAX_NODES = 60

// Change the tag when a field changes: it declines what an earlier version
// stored, which outlives a reload.
const turns = atom({ plugin: 'buscas-grafo', key: 'turns' } as const, [], {
  shape: 'turns-1',
})
const views = atom({ plugin: 'buscas-grafo', key: 'views' } as const, {}, {
  shape: 'views-1',
})
const focus = atom({ plugin: 'buscas-grafo', key: 'focus' } as const, null, {
  shape: 'focus-1',
})
const cam = atom(
  { plugin: 'buscas-grafo', key: 'cam' } as const,
  { zoom: 1, x: 0, y: 0, w: 900, h: 560 },
  { shape: 'cam-1' },
)

/** What one tool call told us, before it becomes a node. */
type Hit = {
  kind: Kind
  type: 'search' | 'open'
  id: string
  label: string
  /** Ids a search turned up that are not opened yet. */
  found?: string[]
  /** Ids a search handed back as results to show at once (MCP). */
  items?: string[]
  /** Content of an opened file or page, to see what it points to. */
  text?: string
}

type Edge = [from: string, to: string, isRef: boolean]
type Graph = { nodes: Node[]; edges: Edge[]; order: string[] }
type Point = {
  id: string
  label: string
  x: number
  y: number
  r: number
  vx: number
  vy: number
  isRoot: boolean
  isSearch: boolean
}

const SEARCHY = /search|query|retriev|recall|find|lookup|rag|vault|semantic|ask/i
const WEBBY = /web|http|fetch|browse|url/i
const REF_LINE =
  /(import|from|require|include|using|extends|\[\[|\]\(|href|src=|source)/i
const FILE_RE =
  /[A-Za-z0-9_\-./\\:]+\.(?:md|markdown|txt|ts|tsx|js|jsx|py|cs|json|ya?ml|sql|rs|go|java|html|css)\b/g
const URL_RE = /https?:\/\/[^\s)"'<>]+/g

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strs = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}
const cut = (s: string, n: number): string =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s
const norm = (p: string): string => p.replace(/\\/g, '/')
const base = (p: string): string => p.split('/').filter(Boolean).pop() ?? p
const stemOf = (p: string): string => base(p).replace(/\.[^.]+$/, '')
const pad = (n: number): string => String(n).padStart(2, '0')
const isSame = (a: string, b: string): boolean =>
  a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)
const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const uniq = (list: string[]): string[] => [...new Set(list)]
const hhmm = (ms: number): string => {
  const d = new Date(ms)

  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function hitOf(e: Record<string, unknown>, ran: Record<string, unknown>): Hit | null {
  const tool = String(e.tool)
  const result = obj(ran.result)

  if (tool === 'Grep' || tool === 'Glob') {
    const pattern = str(e.pattern)
    const shown = tool === 'Grep' ? `"${cut(pattern, 20)}"` : cut(pattern, 22)

    return {
      kind: 'pc',
      type: 'search',
      id: `${tool}:${pattern}`,
      label: `${tool} ${shown}`,
      found: strs(result.filenames).map(norm),
    }
  }

  if (tool === 'Read') {
    const path = norm(str(e.file_path))
    if (!path) return null

    return {
      kind: 'pc',
      type: 'open',
      id: path,
      label: base(path),
      text: str(obj(result.file).content) || undefined,
    }
  }

  if (tool === 'WebSearch') {
    const urls: string[] = []
    const list = Array.isArray(result.results) ? result.results : []
    for (const group of list) {
      const content = obj(group).content
      if (Array.isArray(content)) {
        for (const hit of content) {
          const url = str(obj(hit).url)
          if (url) urls.push(url)
        }
      }
    }

    return {
      kind: 'web',
      type: 'search',
      id: `WebSearch:${str(e.query)}`,
      label: `busca: ${cut(str(e.query), 22)}`,
      found: urls,
    }
  }

  if (tool === 'WebFetch') {
    const url = str(e.url)
    if (!url) return null

    return {
      kind: 'web',
      type: 'open',
      id: url,
      label: cut(url.replace(/^https?:\/\/(www\.)?/, ''), 26),
      text: str(result.result) || undefined,
    }
  }

  if (tool.startsWith('mcp__')) {
    const parts = tool.split('__')
    const server = parts[1] ?? 'mcp'
    const name = parts.slice(2).join('__') || tool
    if (!SEARCHY.test(name)) return null

    const skip = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta'])
    const first =
      Object.entries(e).find(([k, v]) => !skip.has(k) && typeof v === 'string')?.[1] ?? ''
    const kind: Kind = WEBBY.test(tool) ? 'web' : 'pc'
    const text = str(ran.text)
    const found =
      kind === 'web'
        ? text.match(URL_RE) ?? []
        : (text.match(FILE_RE) ?? []).map(norm)

    return {
      kind,
      type: 'search',
      id: `${tool}:${String(first)}`,
      label: `${server}: ${cut(String(first), 20)}`,
      items: uniq(found).slice(0, 6),
    }
  }

  return null
}

function blankTurn(id: number, text: string, time: string): Turn {
  return { id, text, time, nodes: [], order: [] }
}

function graphOf(t: Turn, kind: Kind, isFilesOnly: boolean): Graph {
  const mine = t.nodes.filter(n => n.kind === kind && !(isFilesOnly && n.isSearch))
  const ids = new Set(mine.map(n => n.id))
  const byId = new Map(t.nodes.map(n => [n.id, n] as const))
  // With only files, a file found by a search hangs straight from the prompt.
  const up = (id: string | null): string | null => {
    let at = id
    while (at !== null) {
      const n = byId.get(at)
      if (!n) return null
      if (!(isFilesOnly && n.isSearch)) return at
      at = n.parent
    }

    return null
  }

  return {
    nodes: mine,
    edges: mine.map((n): Edge => [up(n.parent) ?? 'q', n.id, n.isRef]),
    order: t.order.filter(id => ids.has(id)),
  }
}

function isLinked(g: Graph, a: string, b: string): boolean {
  return g.edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
}

function layout(g: Graph, w: number, h: number, sc = 1): Point[] {
  const cx = w / 2
  const cy = h / 2
  const rs = Math.min(sc, 1.6)
  const pts: Point[] = [
    { id: 'q', label: '', x: cx, y: cy, r: 8 * rs, vx: 0, vy: 0, isRoot: true, isSearch: false },
  ]
  g.nodes.forEach((n, j) => {
    const a = j * 2.4
    pts.push({
      id: n.id,
      label: n.label,
      x: cx + Math.cos(a) * (40 + j * 12) * sc,
      y: cy + Math.sin(a) * (25 + j * 8) * sc,
      r: (n.isSearch ? 4.5 : 4 + Math.min(n.hits, 4) * 1.5) * rs,
      vx: 0,
      vy: 0,
      isRoot: false,
      isSearch: n.isSearch,
    })
  })
  const byId = new Map(pts.map(p => [p.id, p] as const))
  const ideal = (75 + Math.min(g.nodes.length, 40)) * sc
  const push = (4200 + g.nodes.length * 120) * sc * sc
  const step = 10 * sc
  const mx = 60 * rs
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

  for (let it = 0; it < 300; it += 1) {
    for (const a of pts) {
      a.vx = 0
      a.vy = 0
      for (const b of pts) {
        if (a === b) continue
        const dx = a.x - b.x
        const dy = a.y - b.y
        const d2 = dx * dx + dy * dy + 0.1
        const d = Math.sqrt(d2)
        a.vx += (dx / d) * (push / d2)
        a.vy += (dy / d) * (push / d2)
      }
      a.vx += (cx - a.x) * 0.01
      a.vy += (cy - a.y) * 0.03
    }
    for (const [from, to] of g.edges) {
      const a = byId.get(from)
      const b = byId.get(to)
      if (!a || !b) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const d = Math.sqrt(dx * dx + dy * dy) + 0.1
      const f = (d - ideal) * 0.06
      a.vx += (dx / d) * f
      a.vy += (dy / d) * f
      b.vx -= (dx / d) * f
      b.vy -= (dy / d) * f
    }
    for (const p of pts) {
      if (p.isRoot) {
        p.x = cx
        p.y = cy
        continue
      }
      p.x = clamp(p.x + clamp(p.vx, -step, step), mx, w - mx)
      p.y = clamp(p.y + clamp(p.vy, -step, step), 20 * rs, h - 28 * rs)
    }
  }

  return pts
}

function svgOf(g: Graph, color: string, light: string): string {
  const w = 520
  const h = Math.min(560, 200 + Math.max(0, g.nodes.length - 8) * 22)
  const pts = cachedLayout(g, w, h, 1)
  const byId = new Map(pts.map(p => [p.id, p] as const))
  const nth = new Map(g.order.map((id, i) => [id, i + 1] as const))
  const f = (n: number) => n.toFixed(0)
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">`

  for (const [from, to, isRef] of g.edges) {
    const a = byId.get(from)
    const b = byId.get(to)
    if (!a || !b) continue
    s += `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${GRAY}" stroke-opacity="0.7" stroke-width="1"${isRef ? ' stroke-dasharray="4 3"' : ''}/>`
  }
  for (const p of pts) {
    if (p.isRoot) {
      s += `<g><title>Pergunta</title><circle cx="${f(p.x)}" cy="${f(p.y)}" r="8" fill="none" stroke="${color}" stroke-width="2"/></g>`
      continue
    }
    const node = g.nodes.find(n => n.id === p.id)
    const tip = node && !node.isSearch ? node.id : p.label
    s += `<g><title>${esc(tip)}</title><circle cx="${f(p.x)}" cy="${f(p.y)}" r="${p.r}" fill="${p.isSearch ? light : color}"/>`
    s += `<text x="${f(p.x)}" y="${f(p.y + p.r + 13)}" text-anchor="middle" font-size="11" fill="${GRAY}">${esc(cut(p.label, 26))}</text>`
    s += `<text x="${f(p.x + p.r + 3)}" y="${f(p.y - p.r + 1)}" font-size="12" font-weight="500" fill="${color}">${nth.get(p.id) ?? ''}</text></g>`
  }

  return `${s}</svg>`
}

/** The window the enlarged graph is seen through, in drawing units and pixels. */
const VW = 640
const VH = 400

const layouts = new Map<string, Point[]>()

/** The layout is costly and the pane redraws on every drag step: keep it. */
function cachedLayout(g: Graph, w: number, h: number, sc: number): Point[] {
  const key = `${g.nodes.map(n => `${n.id}:${n.hits}`).join(',')}|${g.edges.map(e => e.join('>')).join(',')}|${w}x${h}|${sc}`
  const hit = layouts.get(key)
  if (hit) return hit
  const pts = layout(g, w, h, sc)
  if (layouts.size > 60) layouts.clear()
  layouts.set(key, pts)

  return pts
}

/** The size of the whole drawing grows with the graph. */
function canvasOf(g: Graph): { w: number; h: number; sc: number } {
  const w = Math.min(2400, Math.max(900, 560 + g.nodes.length * 60))

  return { w, h: Math.round(w * 0.62), sc: Math.min(3.4, Math.max(1.45, w / 620)) }
}

const MAX_ZOOM = 3

function clampCam(c: Cam): Cam {
  const zoom = Math.max(0.1, Math.min(MAX_ZOOM, c.zoom))
  const vw = VW / zoom
  const vh = VH / zoom
  const along = (at: number, view: number, whole: number) =>
    view >= whole ? (whole - view) / 2 : Math.max(0, Math.min(whole - view, at))

  return { ...c, zoom, x: along(c.x, vw, c.w), y: along(c.y, vh, c.h) }
}

/** The whole graph in view. */
function fitCam(g: Graph): Cam {
  const c = canvasOf(g)

  return clampCam({ zoom: Math.min(VW / c.w, VH / c.h), x: 0, y: 0, w: c.w, h: c.h })
}

/** Readable size, centred on the prompt. */
function homeCam(g: Graph): Cam {
  const c = canvasOf(g)
  const zoom = Math.max(Math.min(VW / c.w, VH / c.h), 0.9)

  return clampCam({ zoom, x: c.w / 2 - VW / zoom / 2, y: c.h / 2 - VH / zoom / 2, w: c.w, h: c.h })
}

/** A new zoom about the middle of what is in view. */
function zoomedCam(k: Cam, zoom: number): Cam {
  const cx = k.x + VW / k.zoom / 2
  const cy = k.y + VH / k.zoom / 2

  return clampCam({ ...k, zoom, x: cx - VW / zoom / 2, y: cy - VH / zoom / 2 })
}

function bigSvg(g: Graph, color: string, light: string, k: Cam): string {
  const c = canvasOf(g)
  const pts = cachedLayout(g, c.w, c.h, c.sc)
  const byId = new Map(pts.map(p => [p.id, p] as const))
  const nth = new Map(g.order.map((id, i) => [id, i + 1] as const))
  const f = (n: number) => n.toFixed(0)
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(k.x)} ${f(k.y)} ${f(VW / k.zoom)} ${f(VH / k.zoom)}" width="${VW}" height="${VH}">`

  for (const [from, to, isRef] of g.edges) {
    const a = byId.get(from)
    const b = byId.get(to)
    if (!a || !b) continue
    s += `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${GRAY}" stroke-opacity="0.7" stroke-width="1.5"${isRef ? ' stroke-dasharray="5 4"' : ''}/>`
  }
  for (const p of pts) {
    if (p.isRoot) {
      s += `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${p.r}" fill="none" stroke="${color}" stroke-width="2.5"/>`
      continue
    }
    s += `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${p.r.toFixed(1)}" fill="${p.isSearch ? light : color}"/>`
    s += `<text x="${f(p.x)}" y="${f(p.y + p.r + 17)}" text-anchor="middle" font-size="15" fill="${GRAY}">${esc(cut(p.label, 30))}</text>`
    s += `<text x="${f(p.x + p.r + 3)}" y="${f(p.y - p.r + 2)}" font-size="17" font-weight="500" fill="${color}">${nth.get(p.id) ?? ''}</text>`
  }

  return `${s}</svg>`
}

/** The whole graph in small, with the part in view outlined. */
function miniSvg(g: Graph, color: string, k: Cam): string {
  const c = canvasOf(g)
  const pts = cachedLayout(g, c.w, c.h, c.sc)
  const byId = new Map(pts.map(p => [p.id, p] as const))
  const u = c.w / 150
  const f = (n: number) => n.toFixed(0)
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${c.w} ${c.h}" width="150" height="${Math.round((150 * c.h) / c.w)}">`
  s += `<rect x="0" y="0" width="${c.w}" height="${c.h}" fill="none" stroke="${GRAY}" stroke-width="${u}"/>`

  for (const [from, to] of g.edges) {
    const a = byId.get(from)
    const b = byId.get(to)
    if (a && b) {
      s += `<line x1="${f(a.x)}" y1="${f(a.y)}" x2="${f(b.x)}" y2="${f(b.y)}" stroke="${GRAY}" stroke-width="${u * 0.6}"/>`
    }
  }
  for (const p of pts) {
    s += `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${(p.isRoot ? 2.6 : 1.7) * u}" fill="${color}"/>`
  }
  s += `<rect x="${f(k.x)}" y="${f(k.y)}" width="${f(VW / k.zoom)}" height="${f(VH / k.zoom)}" fill="${BLUE}" fill-opacity="0.15" stroke="${BLUE}" stroke-width="${u}"/>`

  return `${s}</svg>`
}

function seenIn(g: Graph, k: Cam): number {
  const c = canvasOf(g)
  const pts = cachedLayout(g, c.w, c.h, c.sc)

  return pts.filter(
    p =>
      !p.isRoot &&
      p.x >= k.x &&
      p.x <= k.x + VW / k.zoom &&
      p.y >= k.y &&
      p.y <= k.y + VH / k.zoom,
  ).length
}

const DEFAULT_VIEW: View = { isOpen: false, filter: 'all', isFilesOnly: false }

/** O botão da barra: fecha o painel que está à vista; fechado ou coberto, abre. */
async function togglePane($: EngineInterface) {
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  const isInView = pane !== undefined && pane.isShown && pane.isPlaced
  // Closed first: opening a pane that sits minimized does not expand it.
  await $.ui.close({ id: PANE })
  if (!isInView) await $.ui.open({ id: PANE, title: 'Buscas' })
}

export const register: Register = on => {
  // Not kept in the state: a reload only costs the links of the turn running.
  let at = 0
  const found = new Map<string, string>()
  const texts: { id: string; kind: Kind; text: string }[] = []

  const searchOf = (id: string): string | null => {
    for (const [seen, search] of found) {
      if (isSame(seen, id)) return search
    }

    return null
  }

  const referrer = (hit: Hit): string | null => {
    const stem = hit.kind === 'pc' ? stemOf(hit.id) : ''
    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const t = texts[i]
      if (!t || t.kind !== hit.kind || t.id === hit.id) continue
      const isMentioned =
        hit.kind === 'web'
          ? t.text.includes(hit.id) || t.text.includes(hit.id.replace(/^https?:\/\//, ''))
          : stem.length >= 3 &&
            t.text.split('\n').some(l => l.includes(stem) && REF_LINE.test(l))
      if (isMentioned) return t.id
    }

    return null
  }

  const record = (list: Turn[], hit: Hit, time: string): Turn[] => {
    const last = list[list.length - 1] ?? blankTurn(1, 'Antes de o mod carregar', time)
    if (at !== last.id) {
      at = last.id
      found.clear()
      texts.length = 0
    }
    const nodes = [...last.nodes]
    const order = [...last.order]
    const add = (n: Node) => {
      if (nodes.length >= MAX_NODES) return
      nodes.push(n)
      order.push(n.id)
    }
    const bump = (id: string) => {
      const i = nodes.findIndex(n => n.id === id)
      const n = nodes[i]
      if (n) nodes[i] = { ...n, hits: n.hits + 1 }

      return i >= 0
    }

    if (hit.type === 'search') {
      const id = `s${nodes.filter(n => n.isSearch).length + 1}`
      add({ id, label: hit.label, kind: hit.kind, isSearch: true, hits: 1, parent: null, isRef: false })
      for (const f of hit.found ?? []) found.set(f, id)
      for (const item of hit.items ?? []) {
        if (!bump(item)) {
          add({ id: item, label: cut(base(item), 26), kind: hit.kind, isSearch: false, hits: 1, parent: id, isRef: false })
        }
      }
    } else if (!bump(hit.id)) {
      const ref = referrer(hit)
      const parent = ref ?? searchOf(hit.id)
      add({ id: hit.id, label: hit.label, kind: hit.kind, isSearch: false, hits: 1, parent, isRef: ref !== null })
    }
    if (hit.type === 'open' && hit.text) {
      texts.push({ id: hit.id, kind: hit.kind, text: hit.text.slice(0, 40000) })
      if (texts.length > 12) texts.shift()
    }

    return [...list.slice(0, -1), { ...last, nodes, order }]
  }

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'buscas',
      description: 'Mostra em grafo o que o Claude buscou em cada prompt',
    })

    return next(e)
  })

  on('command.run', { command: 'buscas' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Buscas' })

    return { text: 'Painel de buscas aberto.' }
  })

  on('prompt.submit', async ($, e, next) => {
    const text = e.text.trim()
    if (!e.command && !e.isMeta && text) {
      const time = hhmm(await $.clock.now())
      await update($, turns, list =>
        [
          ...list,
          blankTurn((list[list.length - 1]?.id ?? 0) + 1, cut(text.replace(/\s+/g, ' '), 200), time),
        ].slice(-MAX_TURNS),
      )
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny !== undefined || ran.isError === true) return ran

    const hit = hitOf(
      e as unknown as Record<string, unknown>,
      ran as unknown as Record<string, unknown>,
    )
    if (hit) {
      const time = hhmm(await $.clock.now())
      await update($, turns, list => record(list, hit, time))
    }

    return ran
  }).catch(($, e, next) => next(e))

  // A button always in view, right above the prompt, opens and closes the pane.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const list = await read($, turns)
    const last = list[list.length - 1]
    const seen = last ? last.nodes.filter(n => !n.isSearch).length : 0

    return (
      <Box justifyContent="flex-end" alignItems="center" gap={1}>
        <Text dimColor>{`${seen} arquivos e páginas no último prompt`}</Text>
        <Button key="abrir-buscas" plain label="Buscas" onPress={() => togglePane($)} />
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Select } = $.ui.resolve(e)
    const Svg = e.surface === 'terminal' ? undefined : $.ui.resolve(e).Svg
    const list = await read($, turns)
    const states = await read($, views)
    const zoomOf = await read($, focus)
    const stored = await read($, cam)
    const desktop = e.surface === 'desktop' ? $.ui.resolve(e) : undefined

    if (list.length === 0) {
      return (
        <Text dimColor>
          Ainda não há buscas. Faça uma pergunta e o caminho aparece aqui.
        </Text>
      )
    }

    const setView = (id: number, isLast: boolean, patch: Partial<View>) =>
      update($, views, m => ({
        ...m,
        [id]: { ...DEFAULT_VIEW, isOpen: isLast, ...m[id], ...patch },
      }))

    const openFocus = async (t: Turn, kind: Kind, isFilesOnly: boolean) => {
      await update($, cam, () => homeCam(graphOf(t, kind, isFilesOnly)))
      await update($, focus, (): Focus => ({ turnId: t.id, kind }))
    }

    const orderStrip = (id: number, kind: Kind, g: Graph, color: string) => (
      <Box flexDirection="column">
        <Text dimColor>Ordem das consultas</Text>
        <Box flexWrap="wrap" columnGap="sm">
          {g.order.map((nodeId, i) => {
            const n = g.nodes.find(x => x.id === nodeId)
            const prev = i > 0 ? g.order[i - 1] : 'q'
            const jumped = i > 0 && prev !== undefined && !isLinked(g, prev, nodeId)

            return (
              <Box key={`o-${id}-${kind}-${nodeId}`}>
                {jumped && <Text color={AMBER}>↪ outro caminho </Text>}
                <Text color={color} bold>{i + 1} </Text>
                <Text>{n?.label ?? nodeId}</Text>
              </Box>
            )
          })}
        </Box>
      </Box>
    )

    const zoomView = (t: Turn, kind: Kind, v: View) => {
      const color = kind === 'pc' ? RUST : BLUE
      const light = kind === 'pc' ? RUST_LIGHT : BLUE_LIGHT
      const name = kind === 'pc' ? 'Computador' : 'Web'
      const g = graphOf(t, kind, v.isFilesOnly)
      const dims = canvasOf(g)
      const k = clampCam({ ...stored, w: dims.w, h: dims.h })
      const fresh = (c: Cam): Cam => ({ ...c, w: dims.w, h: dims.h })
      const pan = (dx: number, dy: number) =>
        update($, cam, c =>
          clampCam({
            ...fresh(c),
            x: c.x + (dx * VW) / c.zoom,
            y: c.y + (dy * VH) / c.zoom,
          }),
        )
      const zoomBy = (m: number) =>
        update($, cam, c => zoomedCam(fresh(c), c.zoom * m))

      return (
        <Box flexDirection="column">
          <Text>{cut(t.text, 120)}</Text>
          <Box columnGap="sm" rowGap="xs" flexWrap="wrap" alignItems="center" marginY={1}>
            <Button key="voltar" label="← Voltar" onPress={() => update($, focus, (): Focus => null)} />
            <Text color={color} bold>● {name}</Text>
            <Button key="esquerda" label="◀" onPress={() => pan(-0.25, 0)} />
            <Button key="cima" label="▲" onPress={() => pan(0, -0.25)} />
            <Button key="baixo" label="▼" onPress={() => pan(0, 0.25)} />
            <Button key="direita" label="▶" onPress={() => pan(0.25, 0)} />
            <Button key="menos" label="−" onPress={() => zoomBy(1 / 1.25)} />
            <Text>{Math.round(k.zoom * 100)}%</Text>
            <Button key="mais" label="+" onPress={() => zoomBy(1.25)} />
            <Button key="tudo" label="Ver tudo" onPress={() => update($, cam, () => fitCam(g))} />
            <Button key="centro" label="Centralizar" onPress={() => update($, cam, () => homeCam(g))} />
          </Box>
          {Svg ? (
            <Box flexDirection="column" rowGap="xs">
              <Box flexShrink={0}>
                <Svg
                  source={bigSvg(g, color, light, k)}
                  alt={`Grafo ampliado de ${name.toLowerCase()}: ${g.nodes.length} pontos`}
                />
                {desktop && (
                  <Box position="absolute" top={0} left={0} right={0} bottom={0} alignItems="stretch">
                    <desktop.Client
                      key="arrastar"
                      module="./arrastar.tsx"
                      width="100%"
                      height="100%"
                      props={{ vw: VW, vh: VH, zoom: k.zoom, x: k.x, y: k.y }}
                    />
                  </Box>
                )}
              </Box>
              <Box columnGap="md" alignItems="center">
                <Svg
                  source={miniSvg(g, color, k)}
                  alt="Minimapa: o retângulo azul é a parte que está à vista"
                />
                <Text dimColor>
                  {`${seenIn(g, k)} de ${g.nodes.length} pontos à vista. ${desktop ? 'Arraste o grafo para mover.' : 'Use as setas para mover.'}`}
                </Text>
              </Box>
            </Box>
          ) : (
            <Text dimColor>O terminal não desenha o grafo; veja a ordem abaixo.</Text>
          )}
          <Box marginTop={1}>{orderStrip(t.id, kind, g, color)}</Box>
        </Box>
      )
    }

    const section = (t: Turn, kind: Kind, v: View) => {
      const color = kind === 'pc' ? RUST : BLUE
      const light = kind === 'pc' ? RUST_LIGHT : BLUE_LIGHT
      const g = graphOf(t, kind, v.isFilesOnly)
      const count = t.nodes.filter(n => n.kind === kind && !n.isSearch).length
      const name = kind === 'pc' ? 'Computador' : 'Web'
      const fileName = kind === 'pc' ? 'Arquivo lido' : 'Página lida'

      return (
        <Box key={`sec-${t.id}-${kind}`} flexDirection="column" marginBottom={1}>
          <Box columnGap="md" alignItems="center">
            <Text color={color} bold>
              ● {name} <Text dimColor>{count} itens</Text>
            </Text>
            {Svg && g.nodes.length > 0 && (
              <Button
                key={`amp-${t.id}-${kind}`}
                label="⤢ Ampliar"
                onPress={() => openFocus(t, kind, v.isFilesOnly)}
              />
            )}
          </Box>
          {g.nodes.length === 0 ? (
            <Text dimColor>Nenhuma busca aqui nesta pergunta.</Text>
          ) : (
            <Box flexDirection="column">
              {Svg && (
                <Svg
                  source={svgOf(g, color, light)}
                  alt={`Grafo de ${name.toLowerCase()}: ${g.nodes.length} pontos`}
                  isInteractive
                />
              )}
              {orderStrip(t.id, kind, g, color)}
              <Box flexWrap="wrap" columnGap="md">
                <Text color={color}>○ Pergunta</Text>
                {!v.isFilesOnly && <Text color={light}>● Busca</Text>}
                <Text color={color}>● {fileName}</Text>
                <Text dimColor>maior = consultado mais vezes</Text>
                <Text color={color} bold>1 <Text dimColor>ordem de consulta</Text></Text>
                <Text dimColor>
                  {v.isFilesOnly ? '— aberto a partir da pergunta' : '— achado pela busca'}
                </Text>
                <Text dimColor>
                  {kind === 'pc' ? '┄ citado dentro do arquivo' : '┄ link seguido na página'}
                </Text>
                <Text color={AMBER}>↪ foi por outro caminho</Text>
              </Box>
            </Box>
          )}
        </Box>
      )
    }

    const turn = (t: Turn, isLast: boolean) => {
      const v: View = { ...DEFAULT_VIEW, isOpen: isLast, ...states[t.id] }
      const pc = t.nodes.filter(n => n.kind === 'pc' && !n.isSearch).length
      const web = t.nodes.filter(n => n.kind === 'web' && !n.isSearch).length

      return (
        <Box key={`turn-${t.id}`} flexDirection="column" marginBottom={1}>
          <Button
            key={`row-${t.id}`}
            plain
            onPress={() => setView(t.id, isLast, { isOpen: !v.isOpen })}
          >
            {v.isOpen ? '▾ ' : '▸ '}
            {cut(t.text, 56)}{' '}
            {v.filter !== 'web' && <Text color={RUST}>{pc} PC </Text>}
            {v.filter !== 'pc' && <Text color={BLUE}>{web} Web </Text>}
            <Text dimColor>{t.time}</Text>
          </Button>
          {v.isOpen && (
            <Box flexDirection="column" paddingLeft={2}>
              <Box columnGap="md" alignItems="center" marginBottom={1}>
                <Button
                  key={`files-${t.id}`}
                  label={`${v.isFilesOnly ? '☑' : '☐'} Somente arquivos`}
                  onPress={() => setView(t.id, isLast, { isFilesOnly: !v.isFilesOnly })}
                />
                <Select
                  key={`filter-${t.id}`}
                  label="Mostrar:"
                  value={v.filter}
                  options={[
                    { value: 'all', label: 'Tudo' },
                    { value: 'pc', label: 'Computador' },
                    { value: 'web', label: 'Web' },
                  ]}
                  onSelect={value =>
                    setView(t.id, isLast, {
                      filter: value === 'pc' || value === 'web' ? value : 'all',
                    })
                  }
                />
              </Box>
              {v.filter !== 'web' && section(t, 'pc', v)}
              {v.filter !== 'pc' && section(t, 'web', v)}
            </Box>
          )}
        </Box>
      )
    }

    const zoomTurn = zoomOf ? list.find(t => t.id === zoomOf.turnId) : undefined
    if (zoomOf && zoomTurn) {
      const isLast = zoomTurn.id === list[list.length - 1]?.id

      return zoomView(zoomTurn, zoomOf.kind, {
        ...DEFAULT_VIEW,
        isOpen: isLast,
        ...states[zoomTurn.id],
      })
    }

    return (
      <Box flexDirection="column">
        {list
          .map((t, i) => turn(t, i === list.length - 1))
          .reverse()}
      </Box>
    )
  })

  // The hand: the surface module posts where the drawing was dragged to.
  on('ui.message', { element: 'arrastar' }, async ($, e, next) => {
    const d = obj(e.data)
    const x = Number(d.x)
    const y = Number(d.y)
    if (Number.isFinite(x) && Number.isFinite(y)) {
      await update($, cam, c => clampCam({ ...c, x, y }))
    }

    return next(e)
  })
}
