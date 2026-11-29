/* Données de démo (pas de réseau). Isabelle Roche = capture de l'ancienne app. */
import type { ClientFicheModel } from "./types"

export const DEMO_CLIENT: ClientFicheModel = {
  name: "Isabelle Roche",
  callback: true,
  urgent: true,
  phone: "0639980052",
  email: "isabelle.roche@example.com",
  address: "3 impasse du Lac, 74290 Talloires",
  notes: "",
  lastCall: {
    when: "22 nov., 06:34 · 2 min",
    text: "Disjoncteur qui saute dès que le four est allumé.",
  },
  history: [
    { kind: "phone", t: "Appel · Urgence électrique", d: "22 nov., 06:34 · 2 min" },
    { kind: "phone", t: "Appel · Question installation", d: "18 nov., 14:12 · 4 min" },
    { kind: "file", t: "Devis N° 128", d: "Envoyé · 1 240 €" },
  ],
}

/** Autres clients de démo (listes « À rappeler » / « Appels récents » de l'accueil). */
export const DEMO_CLIENTS: Record<string, Partial<ClientFicheModel>> = {
  "Isabelle Roche": DEMO_CLIENT,
  "Thomas Petit": {
    phone: "0612345678",
    email: "thomas.petit@example.com",
    address: "12 rue des Alpes, 74000 Annecy",
    history: [{ kind: "phone", t: "Appel · Devis salle de bain", d: "Aujourd'hui, 08:42 · 3 min" }],
  },
  "Claire Dubois": {
    phone: "0687654321",
    email: "claire.dubois@example.com",
    address: "8 avenue du Parmelan, 74000 Annecy",
    history: [{ kind: "phone", t: "Appel · RDV confirmé", d: "Aujourd'hui, 08:15 · 2 min" }],
  },
  "Marc Legrand": {
    phone: "0677889900",
    email: "marc.legrand@example.com",
    address: "21 chemin de la Forêt, 74940 Annecy-le-Vieux",
    history: [{ kind: "phone", t: "Appel · Question facture", d: "Hier, 16:20 · 5 min" }],
  },
  "Sarah Martin": {
    phone: "0699887766",
    email: "sarah.martin@example.com",
    address: "4 place de l'Hôtel de Ville, 74290 Veyrier-du-Lac",
    history: [{ kind: "phone", t: "Appel · Urgence fuite", d: "Hier, 11:05 · 6 min" }],
  },
  "Paul Garnier": {
    phone: "0655443322",
    email: "paul.garnier@example.com",
    address: "15 rue de la Paix, 74370 Metz-Tessy",
    history: [{ kind: "phone", t: "Appel · Renseignement", d: "Lun., 09:40 · 2 min" }],
  },
  "Léa Bonnet": {
    phone: "0611223344",
    email: "lea.bonnet@example.com",
    address: "2 rue du Lac, 74200 Thonon-les-Bains",
    history: [{ kind: "phone", t: "Appel · Demande de devis", d: "Lun., 17:10 · 4 min" }],
  },
}

export function clientFromRow(row: {
  name: string
  motif?: string
  time?: string
  recall?: boolean
  urgent?: boolean
}): ClientFicheModel {
  const known = DEMO_CLIENTS[row.name]
  const lastCall = (row.motif || row.time)
    ? { when: row.time || known?.lastCall?.when || "", text: row.motif || known?.lastCall?.text || "" }
    : known?.lastCall
  return {
    name: row.name,
    phone: known?.phone,
    email: known?.email,
    address: known?.address,
    notes: known?.notes ?? "",
    history: known?.history ?? [],
    lastCall,
    callback: row.recall ?? known?.callback ?? false,
    urgent: row.urgent ?? known?.urgent ?? false,
  }
}
