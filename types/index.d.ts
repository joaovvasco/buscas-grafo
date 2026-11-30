export type Kind = 'pc' | 'web'

/** Um ponto do grafo: uma busca, ou um arquivo / página que o Claude abriu. */
export type Node = {
  /** Caminho normalizado, URL, ou `sN` para uma busca. */
  id: string
  label: string
  kind: Kind
  /** true: é a busca em si (Grep, Glob, busca na web, busca em MCP). */
  isSearch: boolean
  /** Quantas vezes o Claude consultou este ponto. */
  hits: number
  /** O ponto que levou até este; null: saiu direto da pergunta. */
  parent: string | null
  /** true: foi citado dentro do ponto `parent` (linha tracejada). */
  isRef: boolean
}

export type Turn = {
  id: number
  text: string
  time: string
  nodes: Node[]
  /** Ids na ordem em que foram consultados pela primeira vez. */
  order: string[]
}

export type View = {
  isOpen: boolean
  filter: 'all' | Kind
  isFilesOnly: boolean
}

/** Qual grafo está ampliado; null: a lista de prompts. */
export type Focus = { turnId: number; kind: Kind } | null

/** O que se vê do grafo ampliado, em unidades do desenho. */
export type Cam = {
  zoom: number
  /** Canto esquerdo e topo da janela. */
  x: number
  y: number
  /** Tamanho do desenho inteiro. */
  w: number
  h: number
}

declare module 'claude-code' {
  interface PluginState {
    'buscas-grafo': {
      turns: Shaped<Turn[]>
      views: Shaped<Record<string, View>>
      focus: Shaped<Focus>
      cam: Shaped<Cam>
    }
  }
}
