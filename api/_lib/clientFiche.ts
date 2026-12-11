/* AD-62 · Fiche client créée / complétée automatiquement quand la réceptionniste prend un rendez-vous par téléphone.
   Table client_fiches (clé primaire artisan_id + cle, cle = nom normalisé, comme ficheKey côté app). */
import type { SupabaseClient } from "@supabase/supabase-js"
import { looksLikeEmail } from "./mail.js"
import { toE164 } from "./sms.js"

const GENERIC_NAME = /^(client|appel inconnu|inconnu|l['\u2019]entreprise)$/i

/** Même normalisation que ficheKey (src/store/devis.ts). */
export function ficheKeyOf(n: string): string {
  return (n || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/^(m\.|mme|mr|monsieur|madame)\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
}

type FicheRow = { cle: string; nom: string; telephone: string | null; email: string | null; adresse: string | null; ville: string | null }

export type FicheInput = {
  nom?: string | null
  prenom?: string | null
  nomFamille?: string | null
  telephone?: string | null
  email?: string | null
  adresse?: string | null
  ville?: string | null
}

/** Rattache le client à une fiche existante (téléphone, e-mail ou nom) ou en crée une (origine « appel »).
 *  Ne remplace jamais une donnée déjà saisie par l'artisan : complète seulement les champs vides. Non bloquant. */
export async function ensureClientFiche(sb: SupabaseClient, artisanId: string, input: FicheInput): Promise<"created" | "updated" | "exists" | "skipped"> {
  const nom = String(input.nom || "").replace(/\s+/g, " ").trim().slice(0, 160)
  if (!nom || GENERIC_NAME.test(nom)) return "skipped"
  const cle = ficheKeyOf(nom)
  if (!cle) return "skipped"
  const phone = toE164(input.telephone)
  const email = String(input.email || "").trim().toLowerCase()
  const mail = looksLikeEmail(email) ? email : ""
  const adresse = String(input.adresse || "").trim() || null
  const ville = String(input.ville || "").trim().slice(0, 120) || null

  const { data, error } = await sb
    .from("client_fiches")
    .select("cle, nom, telephone, email, adresse, ville")
    .eq("artisan_id", artisanId)
    .limit(1000)
  if (error) throw new Error(error.message)
  const rows = (data || []) as FicheRow[]
  const found =
    (phone ? rows.find(r => toE164(r.telephone) === phone) : undefined) ||
    (mail ? rows.find(r => (r.email || "").trim().toLowerCase() === mail) : undefined) ||
    rows.find(r => r.cle === cle)

  const fill = (row: FicheRow) => {
    const patch: Record<string, unknown> = {}
    if (!row.telephone && input.telephone) patch.telephone = String(input.telephone).trim()
    if (!row.email && mail) patch.email = mail
    if (!row.adresse && adresse) patch.adresse = adresse
    if (!row.ville && ville) patch.ville = ville
    return patch
  }

  if (found) {
    const patch = fill(found)
    if (!Object.keys(patch).length) return "exists"
    const { error: uErr } = await sb
      .from("client_fiches")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("artisan_id", artisanId)
      .eq("cle", found.cle)
    if (uErr) throw new Error(uErr.message)
    return "updated"
  }

  const prenom = String(input.prenom || "").trim().slice(0, 80) || null
  const nomFamille = String(input.nomFamille || "").trim().slice(0, 80) || null
  const { error: iErr } = await sb.from("client_fiches").insert({
    artisan_id: artisanId,
    cle,
    nom,
    prenom,
    nom_famille: nomFamille,
    telephone: input.telephone ? String(input.telephone).trim() : null,
    email: mail || null,
    adresse,
    ville,
    origine: "appel",
  })
  if (iErr) throw new Error(iErr.message)
  return "created"
}
