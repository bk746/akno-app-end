/* Types de la fiche client (contenu autonome, pas de store). */
export type HistKind = "phone" | "calendar" | "send" | "file" | "receipt" | "card"

export type HistItem = {
  kind: HistKind
  t: string
  d: string
}

export type LastCall = {
  when: string
  text?: string
}

export type ClientFicheModel = {
  name: string
  callback?: boolean
  urgent?: boolean
  rappelAt?: string
  statusLabel?: string
  phone?: string
  email?: string
  address?: string
  notes?: string
  lastCall?: LastCall
  history?: HistItem[]
}
