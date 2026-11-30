import type { ClientModule } from 'claude-code'

type Props = {
  /** The window the graph is seen through, in drawing units. */
  vw: number
  vh: number
  zoom: number
  /** Where the window sits now. */
  x: number
  y: number
}

/** Where the button went down, and where the window was then. */
let hold: { fx: number; fy: number; x: number; y: number } | null = null

/**
 * The hand: a transparent area laid over the enlarged graph. A drag moves the
 * window the other way; the posts carry where it is, never how far it moved,
 * since a later post in the same frame replaces an undelivered one.
 */
const Arrastar: ClientModule<Props> = (props, surface) => {
  const { Box } = surface.elements

  surface.onPointer(e => {
    const fx = e.fine?.x ?? e.x + 0.5
    const fy = e.fine?.y ?? e.y + 0.5

    if (e.type === 'down' && e.button === 'left') {
      hold = { fx, fy, x: props.x, y: props.y }

      return
    }
    if ((e.type === 'move' || e.type === 'up') && hold) {
      const cols = Math.max(1, surface.columns)
      const rows = Math.max(1, surface.rows)
      surface.post({
        x: hold.x - (fx - hold.fx) * (props.vw / props.zoom / cols),
        y: hold.y - (fy - hold.fy) * (props.vh / props.zoom / rows),
      })
      if (e.type === 'up') hold = null
    }
  })

  return <Box width="100%" height="100%" />
}

export default Arrastar
