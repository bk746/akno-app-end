import { normStatut, withStatut } from "./_lib/devisStatut.js"
import { adminClient, stopDevisReminders } from "./_lib/mail.js"
import { notifyArtisan } from "./_lib/push.js"
import { clientIp, header, sha256Hex, type Headers } from "./_lib/http.js"
import { publicRate } from "./_lib/limits.js"
import { devisHash, logEvent } from "./_lib/signature.js"
import { afterSign, avoirsTtcOf, checkoutForFacture, connectAccount, connectEnabled, dueOf, payUrl } from "./_lib/chain.js"
import { factureCurrency, fxEmissionFromLignes } from "./_lib/currency.js"

type Json = Record<string, unknown>
type ApiResult = { status: number; body: Json }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function tokenOf(url?: string, body?: unknown) {
  try {
    const q = new URL(url || "", "http://local.invalid").searchParams.get("token")
    if (q) return q.trim()
  } catch { /* ignore */ }
  if (body && typeof body === "object" && body && "token" in body) return String((body as { token?: string }).token || "").trim()
  return ""
}

/** update61 : mentions de l'entreprise nécessaires à l'affichage complet du devis (pas d'IBAN). */
const ARTISAN_PUBLIC = ["entreprise_nom", "nom_entreprise", "prenom", "entreprise_forme", "entreprise_capital", "entreprise_adresse", "entreprise_cp_ville", "entreprise_telephone", "entreprise_email", "entreprise_siret", "entreprise_tva", "entreprise_rcs_rm", "entreprise_ape", "entreprise_mediateur", "entreprise_ei", "tva_non_applicable", "tarifs", "devis_validite_jours", "devis_conditions", "assurance_nom", "assurance_numero", "assurance_zone", "assurance_adresse", "devis_couleur", "devis_pied", "logo_path"]
function publicArtisan(a: Record<string, unknown> | null) {
  const out: Record<string, unknown> = {}
  for (const k of ARTISAN_PUBLIC) if (a && a[k] !== undefined && k !== "logo_path") out[k] = k === "tarifs" ? { devisGratuit: (a.tarifs as { devisGratuit?: boolean } | null)?.devisGratuit } : a[k]
  return out
}

/** Lignes envoyées au client : l'historique interne de l'artisan (meta.akno.history) n'en sort pas. */
function clientLignes(raw: unknown) {
  if (!Array.isArray(raw)) return raw
  return raw.map(x => {
    const m = x && typeof x === "object" && (x as { k?: string }).k === "meta" ? (x as { m?: Record<string, unknown> }).m : null
    const akno = m && typeof m.akno === "object" && m.akno ? (m.akno as Record<string, unknown>) : null
    if (!akno || !("history" in akno)) return x
    const { history: _h, ...rest } = akno
    return { ...(x as object), m: { ...m, akno: rest } }
  })
}

function publicBody(devis: Record<string, unknown>, company: string) {
  return {
    ok: true,
    numero: devis.numero,
    objet: devis.objet,
    client_nom: devis.client_nom,
    lignes: clientLignes(devis.lignes),
    total_ht: devis.total_ht,
    total_ttc: devis.total_ttc,
    tva_taux: devis.tva_taux,
    statut: normStatut(devis.statut),
    decided_at: devis.repondu_le,
    company,
    // update61 : affichage complet + preuve de signature
    client_adresse: devis.client_adresse ?? null,
    created_at: devis.created_at ?? null,
    envoye_le: devis.envoye_le ?? null,
    signed: devis.signe_le ? { nom: devis.accepte_nom, at: devis.signe_le, png: devis.signature_png ?? null, hash: devis.document_hash ?? null, certif_tva: devis.certifie_tva_reduite ?? null } : null,
  }
}

function param(url: string | undefined, name: string) {
  try { return new URL(url || "", "http://local.invalid").searchParams.get(name) || "" } catch { return "" }
}

const DOC_LABEL: Record<string, string> = { urssaf: "Attestation de vigilance Urssaf", kbis: "Extrait Kbis", decennale: "Attestation d'assurance décennale", rc_pro: "Attestation RC Pro", rge: "Certificat RGE", qualibat: "Qualification Qualibat", fiscale: "Attestation de régularité fiscale", autre: "Document" }

/** update46 : dossier de conformité partagé par lien (lecture seule, liens signés 1 h). */
async function handleDossier(token: string): Promise<ApiResult> {
  if (!UUID.test(token)) return { status: 400, body: { error: "Lien invalide." } }
  let sb
  try { sb = adminClient() } catch { return { status: 503, body: { error: "Service momentanément indisponible. Réessayez dans quelques minutes." } } }
  const { data: artisan } = await sb.from("artisans").select("id, entreprise_nom, nom_entreprise, entreprise_siret, entreprise_adresse, entreprise_cp_ville").eq("dossier_token", token).maybeSingle()
  if (!artisan) return { status: 404, body: { error: "Ce dossier n'est plus partagé." } }
  const { data: docs } = await sb.from("documents_conformite").select("id, type, libelle, file_path, date_emission, date_expiration").eq("artisan_id", artisan.id).order("type")
  const today = new Date().toISOString().slice(0, 10)
  const out = []
  for (const d of docs || []) {
    let url = ""
    if (d.file_path) {
      const { data } = await sb.storage.from("conformite").createSignedUrl(String(d.file_path), 3600)
      url = data?.signedUrl || ""
    }
    out.push({ type: d.type, libelle: d.libelle || DOC_LABEL[d.type] || "Document", date_emission: d.date_emission, date_expiration: d.date_expiration, valide: !d.date_expiration || d.date_expiration >= today, url })
  }
  return { status: 200, body: { ok: true, company: artisan.entreprise_nom || artisan.nom_entreprise || "", siret: artisan.entreprise_siret || "", adresse: [artisan.entreprise_adresse, artisan.entreprise_cp_ville].filter(Boolean).join(", "), documents: out } }
}

export async function handleDevisPublic(method?: string, url?: string, body?: unknown, headers?: Headers): Promise<ApiResult> {
  const dossier = param(url, "dossier")
  if (dossier) {
    if (!await publicRate(`dossier:${await sha256Hex(clientIp(headers))}`, 60)) return { status: 429, body: { error: "Trop de demandes. Réessayez dans une minute." } }
    return handleDossier(dossier.trim())
  }
  const factureTok = param(url, "facture") || (body && typeof body === "object" ? String((body as { facture?: string }).facture || "") : "")
  if (factureTok) {
    if (!await publicRate(`payer:${await sha256Hex(clientIp(headers))}`, 60)) return { status: 429, body: { error: "Trop de demandes. Réessayez dans une minute." } }
    return handleFacturePublic(method, factureTok.trim(), body, headers)
  }
  const token = tokenOf(url, body)
  if (!UUID.test(token)) return { status: 400, body: { error: "Lien invalide." } }
  let sb
  try { sb = adminClient() }
  catch { return { status: 503, body: { error: "Service momentanément indisponible. Réessayez dans quelques minutes." } } }

  // update61 : select("*") pour rester compatible avant/après la migration 20261121_10 (colonnes de signature)
  const { data: devis, error } = await sb.from("devis").select("*").eq("token", token).maybeSingle()
  if (error || !devis) return { status: 404, body: { error: "Ce devis est introuvable ou le lien a expiré." } }
  devis.statut = normStatut(devis.statut)
  if (devis.token_expire_le && new Date(devis.token_expire_le).getTime() < Date.now() && devis.statut !== "val" && devis.statut !== "ref") {
    return { status: 410, body: { error: "Ce lien a expiré. Contactez votre artisan pour recevoir un devis à jour." } }
  }
  const { data: artisan } = await sb.from("artisans").select("*").eq("id", devis.artisan_id).maybeSingle()
  const company = artisan?.entreprise_nom || artisan?.nom_entreprise || "Votre artisan"
  const summary = publicBody(devis, company)
  const docHash = await devisHash(devis)
  const ip = clientIp(headers), ua = header(headers, "user-agent")

  const verb = (method || "GET").toUpperCase()
  if (verb === "GET") {
    // AD-91 · journal d'ouverture, logo signé et preuves lus en parallèle (avant : à la suite, page client lente)
    const journal = (async () => {
      // Journal : ouverture du devis (au plus une entrée par heure et par adresse IP)
      try {
        const since = new Date(Date.now() - 3600e3).toISOString()
        const { data: recent } = await sb.from("signature_events").select("id").eq("devis_id", devis.id).eq("event", "ouverture").eq("ip", ip.slice(0, 64) || "").gte("at", since).limit(1)
        if (!recent?.length) await logEvent(sb, { artisan_id: devis.artisan_id, devis_id: devis.id, event: "ouverture", ip, ua, document_hash: docHash })
      } catch { /* journal facultatif avant migration */ }
    })()
    const opened = (async () => {
      // update71 : l'artisan voit « Ouvert » (colonne facultative, migration 20261122_14)
      try { if (!devis.ouvert_le && devis.statut === "env") await sb.from("devis").update({ ouvert_le: new Date().toISOString() }).eq("id", devis.id).is("ouvert_le", null) } catch { /* colonne facultative */ }
    })()
    const logo = (async () => {
      if (!artisan?.logo_path) return ""
      try { const { data } = await sb.storage.from("logos").createSignedUrl(String(artisan.logo_path), 3600); return data?.signedUrl || "" } catch { return "" /* logo facultatif */ }
    })()
    const proofs = (async (): Promise<unknown[]> => {
      if (!devis.signe_le) return []
      try { const { data } = await sb.from("signature_events").select("event, at, ip, ua, event_hash, prev_hash, document_hash").eq("devis_id", devis.id).order("id"); return data || [] } catch { return [] }
    })()
    const [, , logo_url, events] = await Promise.all([journal, opened, logo, proofs])
    return { status: 200, body: { ...summary, document_hash: docHash, artisan: publicArtisan(artisan), logo_url, events } }
  }

  if (verb !== "POST") return { status: 405, body: { error: "Méthode non autorisée." } }
  if (!await publicRate(`devis:${await sha256Hex(ip)}`, 30)) return { status: 429, body: { error: "Trop de tentatives. Réessayez plus tard." } }
  const action = body && typeof body === "object" ? String((body as { action?: string }).action || "") : ""
  if (action === "sign") return handleSign(sb, devis, body as Record<string, unknown>, { ip, ua, docHash, summary })
  if (action !== "accept" && action !== "refuse") return { status: 400, body: { error: "Action invalide." } }
  if (devis.statut === "val" || devis.statut === "ref") {
    return { status: 409, body: { error: "Une réponse a déjà été enregistrée.", ...summary } }
  }

  const now = new Date().toISOString()
  const statut = action === "accept" ? "val" : "ref"
  // Preuve de l'acceptation (update44) : nom saisi « Bon pour accord », adresse IP et navigateur
  const nom = body && typeof body === "object" ? String((body as { nom?: string }).nom || "").trim().slice(0, 120) : ""
  if (action === "accept" && nom.length < 2) return { status: 400, body: { error: "Indiquez vos nom et prénom pour valider le « Bon pour accord »." } }
  const proof = action === "accept" ? { accepte_nom: nom, accepte_ip: ip.slice(0, 64) || null, accepte_ua: ua.slice(0, 300) || null } : {}
  const { error: uErr } = await withStatut(statut, st => sb.from("devis").update({ statut: st, repondu_le: now, ...proof }).eq("id", devis.id).not("statut", "in", "(val,ref,accepte,refuse)"))
  if (uErr) return { status: 500, body: { error: "Impossible d'enregistrer votre réponse." } }
  await logEvent(sb, { artisan_id: devis.artisan_id, devis_id: devis.id, event: action === "accept" ? "consentement" : "refus", ip, ua, signataire: nom || undefined, document_hash: docHash, at: now })
  await stopDevisReminders(sb, devis.id, { markResponded: true })
  if (action === "accept") { try { await afterSign(sb, devis) } catch { /* chaîne facultative */ } }
  await notifyArtisan(devis.artisan_id, {
    title: action === "accept" ? "Devis accepté" : "Devis refusé",
    body: `${devis.numero} · ${devis.client_nom || "Client"}`,
    url: "/devis",
    tag: `devis-${devis.id}`,
    kind: "devis",
  }, 1)
  return { status: 200, body: { ...summary, statut, decided_at: now } }
}

/** update61 · Signature électronique : nom + case « Bon pour accord » + signature tracée.
    Le contenu vu par le client (empreinte) doit être identique au devis en base, sinon refus (409). */
async function handleSign(sb: ReturnType<typeof adminClient>, devis: Record<string, any>, body: Record<string, unknown>, c: { ip: string; ua: string; docHash: string; summary: Record<string, unknown> }): Promise<ApiResult> {
  if (devis.statut === "val" || devis.statut === "ref" || devis.signe_le) return { status: 409, body: { error: "Une réponse a déjà été enregistrée.", ...c.summary } }
  const nom = String(body.nom || "").trim().replace(/\s+/g, " ").slice(0, 120)
  if (nom.length < 3 || !/\p{L}{2,}/u.test(nom)) return { status: 400, body: { error: "Indiquez vos nom et prénom." } }
  if (body.consent !== true) return { status: 400, body: { error: "Cochez « Bon pour accord » pour signer." } }
  const png = String(body.signature || "")
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png) || png.length < 600 || png.length > 200_000) return { status: 400, body: { error: "Tracez votre signature dans le cadre." } }
  if (String(body.doc_hash || "") !== c.docHash) return { status: 409, body: { error: "Le devis a été modifié depuis son ouverture. Rechargez la page pour signer la dernière version." } }
  const reduced = Array.isArray(devis.lignes) && devis.lignes.some((x: { k?: string; tv?: number }) => x && x.k !== "sec" && (Number(x.tv) === 10 || Number(x.tv) === 5.5))
  if (reduced && body.certif_tva !== true) return { status: 400, body: { error: "Cochez la certification relative au taux réduit de TVA." } }
  const now = new Date().toISOString()
  const proof = { accepte_nom: nom, accepte_ip: c.ip.slice(0, 64) || null, accepte_ua: c.ua.slice(0, 300) || null }
  const sig = { signature_png: png, signe_le: now, document_hash: c.docHash, certifie_tva_reduite: reduced ? true : null }
  let { error, data: updated } = await withStatut("val", st => sb.from("devis").update({ statut: st, repondu_le: now, ...proof, ...sig }).eq("id", devis.id).not("statut", "in", "(val,ref,accepte,refuse)").select("id"))
  let full = !error
  if (error) { // avant migration 20261121_10 : acceptation simple (nom, IP, navigateur)
    ({ error, data: updated } = await withStatut("val", st => sb.from("devis").update({ statut: st, repondu_le: now, ...proof }).eq("id", devis.id).not("statut", "in", "(val,ref,accepte,refuse)").select("id")))
    full = false
  }
  if (error) return { status: 500, body: { error: "Impossible d'enregistrer votre signature." } }
  /* Aucune ligne modifiée : une autre réponse a été enregistrée entre-temps (double clic, autre appareil). Rien d'autre n'est fait. */
  if (!updated || updated.length === 0) return { status: 409, body: { error: "Une réponse a déjà été enregistrée.", ...c.summary } }
  await logEvent(sb, { artisan_id: devis.artisan_id, devis_id: devis.id, event: "consentement", ip: c.ip, ua: c.ua, signataire: nom, document_hash: c.docHash, at: now, data: { texte: "Devis reçu avant l'exécution des travaux, bon pour accord", certif_tva: reduced ? true : null } })
  await logEvent(sb, { artisan_id: devis.artisan_id, devis_id: devis.id, event: "signature", ip: c.ip, ua: c.ua, signataire: nom, document_hash: c.docHash, at: now, data: { signature_sha256: await sha256Hex(png) } })
  await stopDevisReminders(sb, devis.id, { markResponded: true })
  // update71 : la signature déclenche la suite (facture d'acompte prête + chantier sur la carte), sans jamais bloquer la signature
  let chain: { acompte: string | null; chantier: string | null } = { acompte: null, chantier: null }
  try { chain = await afterSign(sb, devis) } catch { /* facultatif */ }
  const next = [chain.acompte ? "acompte prêt à envoyer" : "", chain.chantier ? "chantier créé" : ""].filter(Boolean).join(" · ")
  await notifyArtisan(devis.artisan_id, { title: "Devis signé", body: `${devis.numero} · ${nom}${next ? ` — ${next}` : ""}`, url: "/devis", tag: `devis-${devis.id}`, kind: "devis" }, 1)
  const { data: events } = await sb.from("signature_events").select("event, at, ip, ua, event_hash, prev_hash, document_hash").eq("devis_id", devis.id).order("id")
  return { status: 200, body: { ...c.summary, statut: "val", decided_at: now, document_hash: c.docHash, signed: { nom, at: now, png, hash: c.docHash, certif_tva: reduced || null }, proof: full ? "signature" : "simple", events: events || [] } }
}

/** update71 · Page publique de paiement d'une facture émise (/payer/:token) : montant, virement (IBAN + référence)
    et, si l'artisan a activé Stripe Connect, paiement en ligne CB / prélèvement SEPA sur SON compte. */
async function handleFacturePublic(method: string | undefined, token: string, body: unknown, headers?: Headers): Promise<ApiResult> {
  if (!UUID.test(token)) return { status: 400, body: { error: "Lien invalide." } }
  let sb
  try { sb = adminClient() } catch { return { status: 503, body: { error: "Service momentanément indisponible. Réessayez dans quelques minutes." } } }
  const { data: f } = await sb.from("factures").select("*").eq("token", token).maybeSingle()
  if (!f || !f.numero || f.type === "avoir" || f.statut === "annulee") return { status: 404, body: { error: "Cette facture est introuvable." } }
  const verb = (method || "GET").toUpperCase()
  if (verb === "POST") {
    const action = body && typeof body === "object" ? String((body as { action?: string }).action || "") : ""
    if (action !== "pay") return { status: 400, body: { error: "Action invalide." } }
    return checkoutForFacture(sb, f, payUrl(token) || `https://${header(headers, "host")}/payer/${token}`)
  }
  const { data: a } = await sb.from("artisans").select("*").eq("id", f.artisan_id).maybeSingle()
  const avoirsTtc = await avoirsTtcOf(sb, String(f.id))
  const due = await dueOf(sb, f)
  let online = false
  if (connectEnabled()) { const acc = await connectAccount(sb, String(f.artisan_id)); online = !!acc.id && acc.charges }
  /* AD-110 · Monnaie de la facture (meta retirée des lignes ci-dessous), sinon celle du devis d'origine. */
  const currency = await factureCurrency(sb, f)
  const fxTva = fxEmissionFromLignes(f.lignes)
  return { status: 200, body: {
    ok: true, numero: f.numero, type: f.type, objet: f.objet, client_nom: f.client_nom,
    /* Lignes affichées au client : sans la ligne technique « meta » (brouillon de l'app). */
    lignes: Array.isArray(f.lignes) ? f.lignes.filter((x: { k?: string } | null) => x && x.k !== "meta") : [],
    total_ht: f.total_ht, total_tva: f.total_tva, total_ttc: f.total_ttc, acompte_deduit: f.acompte_deduit || 0,
    reste: due, avoirs: avoirsTtc, retenue_garantie_pct: Number(f.retenue_garantie_pct) || 0, autoliquidation: !!f.autoliquidation, date_emission: f.date_emission, date_echeance: f.date_echeance, payee: f.statut === "payee", payee_le: f.payee_le || null,
    company: a?.entreprise_nom || a?.nom_entreprise || "Votre artisan", siret: a?.entreprise_siret || "",
    iban: a?.iban || "", bic: a?.bic || "", reference: f.numero, online, currency,
    /* AD-110 · Hors euro : TVA en euros figée à l'émission. */
    ...(currency !== "EUR" && fxTva ? { fx_tva: { rate: fxTva.rate, date: fxTva.date, tva_eur: fxTva.tvaEur } } : {}),
  } }
}

type Res = { status: (n: number) => Res; json: (b: unknown) => void; setHeader: (k: string, v: string) => void; end: () => void }

export default async function handler(req: { method?: string; url?: string; headers: Record<string, string | string[] | undefined>; body?: unknown }, res: Res) {
  res.setHeader("Cache-Control", "no-store")
  res.setHeader("Access-Control-Allow-Origin", "*")
  if (req.method === "OPTIONS") { res.status(204).end(); return }
  let body = req.body
  if (typeof body === "string") { try { body = JSON.parse(body) } catch { body = {} } }
  const { status, body: payload } = await handleDevisPublic(req.method, req.url, body, req.headers)
  res.status(status).json(payload)
}
