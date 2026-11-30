import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'buscas-grafo',
  component: 'Pane',
  requestId: 'buscas',
  props: {
    title: 'Buscas',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('a trilha liga busca, arquivo e arquivo citado', async ($, on) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('command.register', () => ({ value: { command: 'buscas' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', (_, e) => {
    if (e.tool === 'Grep') {
      return {
        result: { filenames: ['/p/src/total.ts'], numFiles: 1 },
      } as never
    }
    if (e.tool === 'Read' && e.file_path.endsWith('total.ts')) {
      return {
        result: {
          type: 'text',
          file: { filePath: e.file_path, content: "import { item } from './itens'\n" },
        },
      } as never
    }

    return { result: { type: 'text', file: { content: '' } } } as never
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.tool.call({ tool: 'Grep', pattern: 'arredondar' })
  await $.tool.call({ tool: 'Read', file_path: '/p/src/total.ts' })
  await $.tool.call({ tool: 'Read', file_path: '/p/src/itens.ts' })
  await $.tool.call({ tool: 'Read', file_path: '/p/src/moeda.ts' })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    // The turn of the latest prompt starts open.
    expect((await ui.find({ key: 'row-1' }))?.text).toMatch(/3 PC/)
    // itens.ts is cited in total.ts, but moeda.ts is not: a second path.
    expect(await ui.findAll({ type: 'Text', text: /↪ outro caminho/ })).toHaveLength(1)
    expect(await ui.find({ type: 'Text', text: /● Busca/ })).toBeDefined()

    await ui.press({ key: 'files-1' })
    expect(await ui.find({ type: 'Text', text: /● Busca/ })).toBeUndefined()

    await ui.select({ key: 'filter-1', value: 'web' })
    expect(await ui.find({ type: 'Text', text: /Nenhuma busca/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /● Computador/ })).toBeUndefined()

    // The choices are the turn's own and outlive the mount: put them back.
    await ui.select({ key: 'filter-1', value: 'all' })
    await ui.press({ key: 'files-1' })
    await ui.unmount()
  }
})

/** The window the enlarged graph is seen through, read off the drawn SVG. */
async function windowOf(ui: { drawn: () => Promise<unknown> }) {
  const m = JSON.stringify(await ui.drawn()).match(/viewBox=\\"(-?\d+) (-?\d+) (\d+) (\d+)\\"/)

  return { x: Number(m?.[1]), y: Number(m?.[2]), w: Number(m?.[3]), h: Number(m?.[4]) }
}

test('ampliar abre o grafo grande, move, dá zoom e volta', async ($, on) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('tool.call', () => ({ result: { type: 'text', file: { content: '' } } }) as never)

  await $.tool.call({ tool: 'Read', file_path: '/p/src/a.ts' })
  await $.tool.call({ tool: 'Read', file_path: '/p/src/b.ts' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'amp-1-pc' })

  // The enlarged view has its controls and the hand over the drawing.
  expect(await ui.find({ key: 'voltar' })).toBeDefined()
  expect(await ui.findAll({ type: 'Svg' })).toHaveLength(2)
  expect(await ui.find({ key: 'arrastar' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /de 2 pontos à vista/ })).toBeDefined()

  const before = await windowOf(ui)
  await ui.press({ key: 'mais' })
  const zoomed = await windowOf(ui)
  expect(zoomed.w).toBeLessThan(before.w)

  await ui.press({ key: 'direita' })
  expect((await windowOf(ui)).x).toBeGreaterThan(zoomed.x)

  await ui.press({ key: 'voltar' })
  expect(await ui.find({ key: 'row-1' })).toBeDefined()
  await ui.unmount()
})

test('arrastar com o mouse move a janela do grafo', async ($, on) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('tool.call', () => ({ result: { type: 'text', file: { content: '' } } }) as never)

  for (const f of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']) {
    await $.tool.call({ tool: 'Read', file_path: `/p/src/${f}.ts` })
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'amp-1-pc' })
  await ui.resize({ columns: 80, rows: 25 })
  const start = await windowOf(ui)

  await ui.pointer({ type: 'down', x: 40, y: 12, button: 'left' })
  await ui.pointer({ type: 'move', x: 30, y: 8, button: 'left' })
  await ui.pointer({ type: 'up', x: 30, y: 8, button: 'left' })

  // Dragging left and up shows what lies right and below.
  const end = await windowOf(ui)
  expect(end.x).toBeGreaterThan(start.x)
  expect(end.y).toBeGreaterThan(start.y)
  await ui.unmount()
})

test('no terminal não há botão de ampliar', async ($, on) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('tool.call', () => ({ result: { type: 'text', file: { content: '' } } }) as never)
  await $.tool.call({ tool: 'Read', file_path: '/p/src/a.ts' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'amp-1-pc' })).toBeUndefined()
  await ui.unmount()
})

test('o botão da barra abre o painel', async ($, on) => {
  let opened = 0
  on('ui.panes', () => ({ value: [] }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.open', () => {
    opened += 1

    return { value: { isPlaced: true } }
  })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({
      plugin: 'buscas-grafo',
      component: 'AbovePrompt',
      requestId: 'band',
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 5,
        bodyColumns: 60,
        scroll: { offset: 0, bodyRows: 5 },
        view: {},
      },
      surface,
    })
    await ui.press({ key: 'abrir-buscas' })
    await ui.unmount()
  }

  expect(opened).toBe(2)
})

test('o desktop desenha o grafo e o terminal só a lista', async ($, on) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('tool.call', () => ({ result: { type: 'text', file: { content: '' } } }) as never)

  await $.tool.call({ tool: 'Read', file_path: '/p/a.md' })

  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desktop.find({ type: 'Svg' })).toBeDefined()
  await desktop.unmount()

  const terminal = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await terminal.find({ type: 'Text', text: /Ordem das consultas/ })).toBeDefined()
  await terminal.unmount()
})
