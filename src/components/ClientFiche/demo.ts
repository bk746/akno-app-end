import type { ClientFicheModel } from "./types"

/** Fallback minimal quand aucune donnée n’est disponible (plus de fiches démo). */
export function emptyClientFiche(name = "Client"): ClientFicheModel {
  return {
    name,
    callback: false,
    urgent: false,
    phone: "",
    email: "",
    address: "",
    notes: "",
    history: [],
  }
}

export function clientFromRow(row: {
  name: string
  motif?: string
  time?: string
  recall?: boolean
  urgent?: boolean
}): ClientFicheModel {
  const lastCall =
    row.motif || row.time
      ? { when: row.time || "", text: row.motif || "" }
      : undefined
  return {
    ...emptyClientFiche(row.name),
    lastCall,
    callback: row.recall ?? false,
    urgent: row.urgent ?? false,
  }
}