import { jsPDF } from "jspdf"
import autoTable from "jspdf-autotable"
import { formatSiren } from "./clientPro"
import {
  AUTO_LIQUIDATION_DOC_MENTION,
  CO,
  MENTIONS,
  accentRgb,
  contactLine,
  devisGratuitLabel,
  docHeaderCap,
  docNumberLabel,
  docSituationTitle,
  docSiteAddress,
  e2 as e2Doc,
  fxTvaMention,
  legalLine,
  legalName,
  pct,
  qty,
  totals,
  type DDoc,
} from "./devisDoc"
import type { DocPhoto } from "../components/Facturation/ApercuDoc"
import { resolveOnSiteSignForDDoc } from "../store/devis"
import { factureNatureLabel, travauxPlanningItems } from "./conformite"

function docPhotos(d: DDoc): DocPhoto[] {
  const raw = d.photos
  return Array.isArray(raw) ? raw.filter((p) => p.dataUrl) : []
}

/** update61 · Preuve de signature électronique (journal de la page publique de signature). */
export type SignProof = { png?: string | null; nom: string; at: string; ip?: string | null; ua?: string | null; hash: string; certifTva?: boolean | null; events?: { event: string; at: string; ip?: string | null; ua?: string | null; event_hash: string; prev_hash?: string | null; document_hash?: string | null }[] }
const frDT = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + " (heure de Paris)"
const EV: Record<string, string> = { envoi: "Devis envoyé", ouverture: "Devis consulté", consentement: "Consentement « Bon pour accord » coché", signature: "Signature électronique apposée", refus: "Devis refusé" }

/* update73 · gabarit de devis épuré (même structure que l'aperçu DevisPaper et la page publique de signature) :
   en-tête entreprise · ligne n° / date / validité · blocs Client et Chantier · objet · tableau des lignes (sections) ·
   totaux (HT, TVA par taux, TTC, acompte) + conditions · zone de signature · mentions légales discrètes · pied paginé.
   Une seule couleur d'accent, hauteurs calculées (aucun débordement), sauts de page propres sur plusieurs pages. */
export const conditionsText = (d: DDoc) => (MENTIONS(d).find(([h]) => h === "Conditions de paiement") || ["", ""])[1]
/** Les polices standard du PDF (WinAnsi) n'ont pas le signe moins typographique « − » ni l'espace fine :
    sans ce remplacement, « −360,00 € » s'affiche « "360,00 € » sur les avoirs et déductions d'acompte. */
const pdfSafe = (s: string) =>
  String(s ?? "")
    .replace(/\u2212/g, "-")
    .replace(/[\u202f\u2009\u200a]/g, " ")
    .replace(/\u2192/g, "->")
    .replace(/[\u2264]/g, "<=")
    .replace(/[\u2265]/g, ">=")

/** Montant pour le PDF : « -360,00 € » (signe compatible avec la police du PDF). */
const e2For = (currency?: string) => (n: number) => pdfSafe(e2Doc(n, currency))

export function makePdf(d: DDoc, sig?: SignProof): jsPDF {
  /* AD-110 · Montants dans la monnaie du document (euro par défaut). */
  const e2 = e2For(d.currency)
  const onsite = !sig ? resolveOnSiteSignForDDoc(d) : null
  const sigInk: SignProof | undefined =
    sig ??
    (onsite
      ? { nom: onsite.nom, at: onsite.at, png: onsite.png, hash: "" }
      : undefined)
  const t = totals(d)
  const kind = d.docKind ?? "devis"
  const headerCap = docHeaderCap(d)
  const numberLabel = docNumberLabel(d)
  const situationTitle = docSituationTitle(d)
  const isSituation = kind === "situation" && d.situation
  const pdf = new jsPDF({ unit: "mm", format: "a4" }), W = 210, M = 16, CW = W - 2 * M, BOT = 278
  const ACC: [number, number, number] = accentRgb(), INK: [number, number, number] = [22, 22, 26], MUT: [number, number, number] = [108, 108, 116], LINE: [number, number, number] = [228, 228, 233], SOFT: [number, number, number] = [247, 247, 249]
  const font = (sz: number, b = false, c: number[] = INK) => { pdf.setFont("helvetica", b ? "bold" : "normal"); pdf.setFontSize(sz); pdf.setTextColor(...(c as [number, number, number])) }
  const lh = (sz: number) => sz * .3528 * 1.38 // hauteur de ligne en mm
  const wrap = (s: string, w: number, sz: number, b = false) => { font(sz, b); return pdf.splitTextToSize(pdfSafe(s || ""), w) as string[] }
  const txt = (s: string | string[], x: number, y: number, o: { sz?: number; b?: boolean; c?: number[]; al?: "right" | "left" | "center"; w?: number } = {}) => { const sz = o.sz || 9; const lines = (typeof s === "string" ? (o.w ? wrap(s, o.w, sz, o.b) : [s]) : s).map(pdfSafe); font(sz, o.b, o.c || INK); pdf.text(lines, x, y, { align: o.al || "left", lineHeightFactor: 1.38 }); return lines.length * lh(sz) }
  let y = 0
  const newPage = () => { pdf.addPage(); pdf.setFillColor(...ACC); pdf.rect(0, 0, W, 1.6, "F"); y = 18 }
  const ensure = (h: number) => { if (y + h > BOT) newPage() }
  const cap = (s: string, x: number, yy: number) => txt(s.toUpperCase(), x, yy, { sz: 7, b: true, c: ACC })

  // 1. en-tête : entreprise (logo, nom, forme, coordonnées, mentions d'identification) · « Devis » + numéro
  pdf.setFillColor(...ACC); pdf.rect(0, 0, W, 1.6, "F")
  let lx = M
  if (CO.logo) { try { const fmt = /^data:image\/png/i.test(CO.logo) ? "PNG" : "JPEG"; pdf.addImage(CO.logo, fmt, M, 13, 20, 20, undefined, "FAST"); lx = M + 25 } catch { lx = M } }
  const [cl1, cl2] = contactLine(), lw = 112 - (lx - M)
  let hy = 17.5
  hy += txt(legalName() || "Votre entreprise", lx, hy, { sz: 13, b: true, w: lw }) - lh(13) + 5.2
  for (const s of [[CO.form, CO.owner].filter(Boolean).join(" · "), cl1, cl2].filter(Boolean) as string[]) hy += txt(s, lx, hy, { sz: 8.3, c: MUT, w: lw })
  const legal = legalLine(); if (legal) hy += 1 + txt(legal, lx, hy + 1, { sz: 7, c: MUT, w: lw })
  txt(headerCap.toUpperCase(), W - M, 18.5, { sz: 9, b: true, c: ACC, al: "right" })
  txt(`N° ${numberLabel}`, W - M, 27, { sz: 18, b: true, al: "right" })
  y = Math.max(hy, 34) + 3

  // 2. une seule ligne : numéro · date · validité
  pdf.setFillColor(...SOFT); pdf.roundedRect(M, y, CW, 9, 1.6, 1.6, "F")
  const meta: [string, string][] =
    kind === "devis"
      ? [[`${headerCap} n°`, numberLabel], ["Émis le", d.date], ["Valable jusqu'au", `${d.valid} (${d.validite} jours)`]]
      : [[`${headerCap} n°`, numberLabel], ["Émis le", d.date], ["Échéance", d.valid]]
  let mx = M + 4; meta.forEach(([a, b]) => { txt(a, mx, y + 5.8, { sz: 7.6, c: MUT }); font(7.6); const aw = pdf.getTextWidth(a) + 1.8; txt(b, mx + aw, y + 5.8, { sz: 8.4, b: true }); font(8.4, true); mx += aw + pdf.getTextWidth(b) + 9 })
  y += 13
  if (d.avoir) {
    txt(`Facture d'origine : ${d.avoir.sourceFactureNumber}`, M, y + 2, { sz: 8.4, b: true })
    y += 6
  }

  // 3. blocs Client / Chantier (hauteur = contenu le plus long)
  const bw = (CW - 6) / 2
  const cliL = [d.client.addr, d.client.siren && `SIREN ${formatSiren(d.client.siren)}`, d.client.phone && `Tél. ${d.client.phone}`, d.client.email].filter(Boolean) as string[]
  const siteAddr = docSiteAddress(d)
  const cName = wrap(d.client.name || "Client", bw - 10, 10.5, true), cRest = cliL.flatMap(s => wrap(s, bw - 10, 8.5)), site = siteAddr ? wrap(siteAddr, bw - 10, 9.2, true) : []
  const bh = Math.max(9 + cName.length * lh(10.5) + cRest.length * lh(8.5), 9 + site.length * lh(9.2)) + 2
  ensure(bh)
  ;(siteAddr ? [M, M + bw + 6] : [M]).forEach(x => { pdf.setDrawColor(...LINE); pdf.setLineWidth(.25); pdf.roundedRect(x, y, bw, bh, 2, 2, "S") })
  cap("Client", M + 5, y + 6); let cy = y + 11.2; cy += txt(cName, M + 5, cy, { sz: 10.5, b: true }); txt(cRest, M + 5, cy, { sz: 8.5, c: MUT })
  if (siteAddr) { cap("Adresse du chantier", M + bw + 11, y + 6); txt(site, M + bw + 11, y + 11.2, { sz: 9.2, b: true }) }
  y += bh + 7

  // 4. objet des travaux
  const objetRaw = (d.objet || "").trim()
  const hasObjet = objetRaw.length > 0 && objetRaw !== "—" && objetRaw !== "-"
  if (hasObjet) {
    const obj = wrap(objetRaw, CW, 12, true); ensure(8 + obj.length * lh(12))
    cap(kind === "devis" ? "Objet des travaux" : "Objet", M, y); y += 5.2; y += txt(obj, M, y, { sz: 12, b: true }) + 1
  }
  if (situationTitle) {
    txt(situationTitle, M, y, { sz: 10, b: true })
    y += 5
  }
  // 4 bis. devis : début prévu / durée estimée · factures : nature de l'opération
  const infoLine = [
    ...(kind === "devis" ? travauxPlanningItems(d.travaux).map(([a, b]) => `${a} : ${b}`) : []),
    kind !== "devis" ? `Nature de l'opération : ${factureNatureLabel(d.nature)}` : "",
  ].filter(Boolean).join("   ·   ")
  if (infoLine) {
    const il = wrap(infoLine, CW, 8.6); ensure(4 + il.length * lh(8.6))
    y += txt(il, M, y + 1, { sz: 8.6 }) + 3
  }

  // 5. lignes (sections, description en dessous du libellé, en-tête répété à chaque page)
  if (isSituation && d.situation) {
    autoTable(pdf, { theme: "plain", startY: y, margin: { left: M, right: M, top: 18, bottom: 300 - BOT }, showHead: "everyPage", rowPageBreak: "avoid",
      head: [["Désignation", "% cumulé", "Montant HT"]],
      body: d.situation.lines.map((line) => [line.designation, pct(line.cumulativePercent), e2(line.lineHt)]),
      styles: { font: "helvetica", fontSize: 8.8, textColor: INK, valign: "top", overflow: "linebreak", cellPadding: { top: 2.8, bottom: 2.8, left: 2.5, right: 2.5 }, lineColor: LINE, lineWidth: { bottom: .2 } as any },
      headStyles: { fillColor: SOFT, textColor: MUT, fontStyle: "bold", fontSize: 7.4, cellPadding: { top: 2.6, bottom: 2.6, left: 2.5, right: 2.5 } },
      columnStyles: { 0: { cellWidth: "auto" }, 1: { halign: "right", cellWidth: 22 }, 2: { halign: "right", cellWidth: 32, fontStyle: "bold" } },
    } as any)
  } else {
    autoTable(pdf, { theme: "plain", startY: y, margin: { left: M, right: M, top: 18, bottom: 300 - BOT }, showHead: "everyPage", rowPageBreak: "avoid",
      head: [["Désignation", "Qté", "Unité", "PU HT", "TVA", "Total HT"]],
      body: d.lines.map(x => x.k === "sec"
        ? [{ content: x.l, colSpan: 6, styles: { fontStyle: "bold", fontSize: 9.2, textColor: ACC, cellPadding: { top: 5, bottom: 2.2, left: 2.5, right: 2.5 } } }] as any
        : x.k === "rem" ? [{ content: x.l, styles: { fontStyle: "italic" } }, "", "", "", pct(x.tv), e2(x.q * x.pu)] as any
        : [{ content: x.d ? `${x.l}\n${x.d}` : x.l, _desc: !!x.d } as any, qty(x.q), x.u, e2(x.pu), pct(x.tv), e2(x.q * x.pu)]),
      styles: { font: "helvetica", fontSize: 8.8, textColor: INK, valign: "top", overflow: "linebreak", cellPadding: { top: 2.8, bottom: 2.8, left: 2.5, right: 2.5 }, lineColor: LINE, lineWidth: { bottom: .2 } as any },
      headStyles: { fillColor: SOFT, textColor: MUT, fontStyle: "bold", fontSize: 7.4, cellPadding: { top: 2.6, bottom: 2.6, left: 2.5, right: 2.5 } },
      columnStyles: { 0: { cellWidth: "auto" }, 1: { halign: "right", cellWidth: 14 }, 2: { halign: "center", cellWidth: 15 }, 3: { halign: "right", cellWidth: 25 }, 4: { halign: "right", cellWidth: 15 }, 5: { halign: "right", cellWidth: 27, fontStyle: "bold" } },
      didParseCell: (h: any) => { if (h.section === "head" && h.column.index > 0) h.cell.styles.halign = h.column.index === 2 ? "center" : "right" },
      willDrawCell: (h: any) => { if (h.section === "body" && h.column.index === 0 && h.cell.raw?._desc) { const [first] = String(h.cell.raw.content).split("\n"); h.cell.__first = first } },
      didDrawCell: (h: any) => {
        if (h.section !== "body" || h.column.index !== 0 || !h.cell.__first) return
        const c = h.cell, pad = 2.5, x = c.x + pad, w = c.width - 2 * pad
        pdf.setFillColor(255, 255, 255); pdf.rect(c.x + .1, c.y + .1, c.width - .2, c.height - .4, "F")
        let yy = c.y + 2.8 + lh(8.8) * .72
        const l1 = wrap(c.__first, w, 8.8); txt(l1, x, yy, { sz: 8.8 }); yy += l1.length * lh(8.8) + .4
        const desc = String(c.raw.content).split("\n").slice(1).join("\n"); txt(wrap(desc, w, 7.8), x, yy, { sz: 7.8, c: MUT })
      },
    } as any)
  }
  y = (pdf as any).lastAutoTable.finalY + 5

  const pdfPhotos = docPhotos(d)
  if (pdfPhotos.length) {
    // Photos en annexe (fin de document) : dans le corps, une seule ligne discrète.
    ensure(8)
    txt(`Photos jointes en annexe (${pdfPhotos.length})`, M, y + 2, { sz: 8, c: MUT })
    y += 7
  }

  // 6. totaux (à droite) + conditions de paiement (à gauche), gardés ensemble
  const rateRows = t.billingActive && t.showAutoliquidation
    ? ([["TVA", e2(0)]] as [string, string][])
    : (t.billingActive ? t.displayRates : t.rates).map((r) => [`TVA ${pct(r.r)} sur ${e2(r.base)}`, e2(r.tva)] as [string, string])
  /* AD-110 · Facture hors euro : montant de la TVA en euros (taux figé à l'émission), discret, sous les lignes de TVA. */
  const fxMention = d.fxTva ? pdfSafe(fxTvaMention(d)) : ""
  const fxTvaRow: [string, string] | null = d.fxTva && Math.abs(d.fxTva.tvaEur) > 0.004 ? ["TVA en euros", e2For()(d.fxTva.tvaEur)] : null
  const situationHtRows: [string, string][] =
    isSituation && t.situation
      ? [
          ["Cumul HT", e2(t.situation.cumulativeHt)],
          ["Déjà facturé", e2(t.situation.alreadyInvoicedHt)],
          ["Montant de la situation HT", e2(t.situation.situationHt)],
        ]
      : [["Total HT", e2(t.ht)]]
  const rows: [string, string, number?][] = [
    ...(t.remise > 0.004 ? [["Total HT avant remise", e2(t.brut)], ["Remise", `- ${e2(t.remise)}`]] as [string, string][] : []),
    ...situationHtRows,
    ...(CO.tvaNA ? [] : rateRows),
    ...(fxTvaRow ? [fxTvaRow] : []),
    ["Total TTC", e2(t.ttc), 1],
    ...(t.billingActive && t.showRetenue
      ? [[`Retenue de garantie (${String(t.retenueRatePercent).replace(".", ",")} %)`, e2(-t.retenueAmount), 2] as [string, string, number]]
      : []),
    ...(t.billingActive && t.showRetenue
      ? [["Net à payer", e2(t.netAPayer), 3] as [string, string, number]]
      : []),
    ...(d.acompte > 0 ? [[`Acompte à la signature (${String(d.acompte).replace(".", ",")} %)`, e2(t.acompte), 2]] as [string, string, number][] : []),
  ]
  const TW = 82, tx = W - M - TW, condW = CW - TW - 10, cond = wrap(conditionsText(d), condW, 8), notes = d.notes ? wrap(d.notes, condW, 8) : []
  const autoMentionH = (t.billingActive && t.showAutoliquidation ? lh(7) * wrap(AUTO_LIQUIDATION_DOC_MENTION, TW - 8, 7).length + 2 : 0) + (fxTvaRow ? lh(7) * wrap(fxMention, TW - 8, 7).length + 2 : 0)
  const totH = rows.reduce((h, r) => h + (r[2] === 1 ? 11 : r[2] === 3 ? 10 : 6), 0) + 2 + autoMentionH, leftH = 6 + cond.length * lh(8) + (notes.length ? 8 + notes.length * lh(8) : 0)
  ensure(Math.max(totH, leftH) + 2)
  let ty = y + 1
  rows.forEach(([a, b, k]) => {
    if (k === 1) { pdf.setFillColor(...ACC); pdf.roundedRect(tx, ty - .5, TW, 9.5, 1.6, 1.6, "F"); txt(a, tx + 4, ty + 5.7, { sz: 10.5, b: true, c: [255, 255, 255] }); txt(b, W - M - 4, ty + 5.7, { sz: 10.5, b: true, c: [255, 255, 255], al: "right" }); ty += 11; return }
    if (k === 3) {
      pdf.setDrawColor(...LINE); pdf.setLineWidth(.3); pdf.roundedRect(tx, ty - .5, TW, 9.5, 1.6, 1.6, "S")
      txt(a, tx + 4, ty + 5.7, { sz: 10.2, b: true }); txt(b, W - M - 4, ty + 5.7, { sz: 10.2, b: true, al: "right" }); ty += 11
      return
    }
    txt(a, tx + 4, ty + 4, { sz: 8.4, c: k === 2 ? INK : MUT, b: k === 2 }); txt(b, W - M - 4, ty + 4, { sz: 8.6, b: k === 2, al: "right" })
    if (k !== 2) { pdf.setDrawColor(...LINE); pdf.setLineWidth(.2); pdf.line(tx + 4, ty + 6, W - M - 4, ty + 6) }
    ty += 6
  })
  if (t.billingActive && t.showAutoliquidation) {
    ty += 1
    txt(wrap(AUTO_LIQUIDATION_DOC_MENTION, TW - 8, 7), tx + 4, ty + 2, { sz: 7, c: MUT, w: TW - 8 })
    ty += lh(7) * wrap(AUTO_LIQUIDATION_DOC_MENTION, TW - 8, 7).length + 2
  }
  if (fxTvaRow) {
    ty += 1
    txt(wrap(fxMention, TW - 8, 7), tx + 4, ty + 2, { sz: 7, c: MUT, w: TW - 8 })
    ty += lh(7) * wrap(fxMention, TW - 8, 7).length + 2
  }
  let ly = y + 4; cap("Conditions de paiement", M, ly); ly += 4.6; ly += txt(cond, M, ly, { sz: 8, c: INK })
  if (notes.length) { ly += 3; cap("Remarques", M, ly); ly += 4.6; ly += txt(notes, M, ly, { sz: 8 }) }
  y = Math.max(ty, ly) + 4

  // 7. signature (bloc gardé entier, devis uniquement)
  if (kind === "devis") {
    ensure(34)
    const sx = W - M - 86
    txt(devisGratuitLabel(), M, y + 5, { sz: 9, b: true, c: ACC })
    txt("Le client reconnaît avoir pris connaissance du présent devis et en accepte les conditions.", M, y + 10, { sz: 8, c: MUT, w: sx - M - 8 })
    pdf.setDrawColor(200, 200, 206); pdf.setLineWidth(.3); pdf.roundedRect(sx, y, 86, 30, 2, 2, "S")
    txt("Bon pour accord", sx + 5, y + 6.5, { sz: 9.5, b: true })
    if (sigInk) {
      const who = sig && sig.hash
        ? `Signé électroniquement par ${sigInk.nom}`
        : `Signé par ${sigInk.nom}`
      txt(who, sx + 5, y + 12, { sz: 8, b: true, w: 76 })
      txt(`le ${frDT(sigInk.at)}`, sx + 5, y + 16.2, { sz: 7, c: MUT, w: 76 })
      if (sigInk.png) { try { pdf.addImage(sigInk.png, "PNG", sx + 48, y + 3, 34, 12, undefined, "FAST") } catch { /* image facultative */ } }
    } else {
      txt("Date :  ____ / ____ / ________", sx + 5, y + 13, { sz: 8, c: MUT })
      txt("Signature précédée de la mention « Devis reçu avant l'exécution des travaux, bon pour accord »", sx + 5, y + 23.5, { sz: 6.6, c: MUT, w: 76 })
    }
    y += 36
  }

  // 8. mentions légales : conservées, mais discrètes (petites, grises, sur deux colonnes, à la fin).
  //    Chaque paragraphe (titre + texte) reste entier dans une seule colonne.
  const ms = MENTIONS(d).filter(([h]) => h !== "Conditions de paiement")
  if (ms.length) {
    const SZ = 6.3, colW = (CW - 8) / 2, L = lh(SZ) * .96
    const paras = ms.map(([h, s0]) => ({ h, lines: wrap(s0, colW, SZ) as string[], gap: 1.8 }))
    const paraH = (p: { lines: string[] }) => L + p.lines.length * L
    const total = paras.reduce((a2, p) => a2 + paraH(p) + p.gap, 0)
    pdf.setDrawColor(...LINE); pdf.setLineWidth(.2); pdf.line(M, y, W - M, y); y += 5
    txt("MENTIONS LÉGALES", M, y, { sz: 6.4, b: true, c: MUT }); y += 4
    // Point de coupure entre colonnes : après un paragraphe entier, au plus près de la moitié.
    let acc = 0, best = paras.length, bestDiff = Infinity
    for (let k = 0; k < paras.length; k++) {
      acc += paraH(paras[k]) + paras[k].gap
      const diff = Math.abs(acc - total / 2)
      if (diff < bestDiff) { bestDiff = diff; best = k + 1 }
    }
    const drawPara = (p: { h: string; lines: string[] }, x: number, yy: number) => {
      txt(p.h, x, yy, { sz: SZ, b: true, c: MUT }); yy += L
      txt(p.lines, x, yy, { sz: SZ, c: MUT }); yy += p.lines.length * L
      return yy
    }
    const tallest = Math.max(
      paras.slice(0, best).reduce((a2, p) => a2 + paraH(p) + p.gap, 0),
      paras.slice(best).reduce((a2, p) => a2 + paraH(p) + p.gap, 0),
    )
    ensure(14 + tallest)
    const y0 = y
    let yl = y0
    for (const p of paras.slice(0, best)) { yl = drawPara(p, M, yl) + p.gap }
    let yr = y0
    for (const p of paras.slice(best)) { yr = drawPara(p, M + colW + 8, yr) + p.gap }
    y = Math.max(yl, yr)
  }

  if (pdfPhotos.length) photoAnnex(pdf, d, pdfPhotos, { W, M, CW, BOT, ACC, MUT, txt, lh })
  if (sig) certificate(pdf, d, sig, (s, x, yy, o) => Math.round(txt(s, x, yy, o) / lh(o?.sz || 9)), { W, M, ACC, MUT })
  const n = pdf.getNumberOfPages()
  for (let i = 1; i <= n; i++) { pdf.setPage(i); pdf.setDrawColor(...LINE); pdf.setLineWidth(.2); pdf.line(M, 285, W - M, 285); txt(CO.pied || [legalName(), CO.siret && `SIRET ${CO.siret}`, CO.rm].filter(Boolean).join(" · "), M, 289, { sz: 6.5, c: MUT, w: CW - 26 }); txt(`${headerCap} n° ${numberLabel} · page ${i} / ${n}`, W - M, 289, { sz: 6.5, c: MUT, al: "right" }) }
  return pdf
}
export const downloadPdf = (d: DDoc, sig?: SignProof) => {
  const cap = docHeaderCap(d)
  const num = docNumberLabel(d).replace(/\s+/g, "")
  makePdf(d, sig).save(`${cap}-${num}${sig ? "-signe" : ""}.pdf`)
}

/** Annexe photos : nouvelle page, grille 2 colonnes, cadrage 4:3 « cover », coins légèrement arrondis, légende sous chaque photo. */
function photoAnnex(
  pdf: jsPDF,
  d: DDoc,
  photos: DocPhoto[],
  k: { W: number; M: number; CW: number; BOT: number; ACC: [number, number, number]; MUT: [number, number, number]; txt: Txt; lh: (sz: number) => number },
) {
  const { W, M, CW, BOT, ACC, MUT, txt, lh } = k
  const gap = 8, colW = (CW - gap) / 2, imgH = (colW * 3) / 4, capSz = 8
  pdf.addPage(); pdf.setFillColor(...ACC); pdf.rect(0, 0, W, 1.6, "F")
  txt("Annexe : photos", M, 22, { sz: 16, b: true })
  txt(`${docHeaderCap(d)} n° ${docNumberLabel(d)} · ${photos.length} photo${photos.length > 1 ? "s" : ""}`, M, 29, { sz: 9.5, c: MUT })
  let y = 38
  for (let i = 0; i < photos.length; i += 2) {
    const row = photos.slice(i, i + 2)
    const caps = row.map((ph, j) => pdf.splitTextToSize(pdfSafe(ph.caption.trim() || `Photo ${i + j + 1}`), colW) as string[])
    const capH = Math.max(...caps.map((c) => c.length)) * lh(capSz)
    if (y + imgH + capH + 4 > BOT) {
      pdf.addPage(); pdf.setFillColor(...ACC); pdf.rect(0, 0, W, 1.6, "F"); y = 18
    }
    row.forEach((ph, col) => {
      const x = M + col * (colW + gap)
      const ar = ph.w > 0 && ph.h > 0 ? ph.w / ph.h : 4 / 3
      const boxAr = colW / imgH
      let dw = colW, dh = imgH
      if (ar > boxAr) dw = imgH * ar
      else dh = colW / ar
      const dx = x - (dw - colW) / 2, dy = y - (dh - imgH) / 2
      try {
        pdf.saveGraphicsState()
        pdf.roundedRect(x, y, colW, imgH, 2, 2, null)
        pdf.clip()
        pdf.discardPath()
        const fmt = /^data:image\/png/i.test(ph.dataUrl) ? "PNG" : "JPEG"
        pdf.addImage(ph.dataUrl, fmt, dx, dy, dw, dh, undefined, "FAST")
        pdf.restoreGraphicsState()
      } catch { try { pdf.restoreGraphicsState() } catch { /* */ } }
      (caps[col] ?? []).forEach((l, li) => txt(l, x, y + imgH + 4 + li * lh(capSz), { sz: capSz, c: MUT }))
    })
    y += imgH + capH + 10
  }
}

type Txt = (s: string, x: number, y: number, o?: { sz?: number; b?: boolean; c?: number[]; al?: "right" | "left" | "center"; w?: number }) => number
/** Page « Certificat de signature électronique » : identité déclarée, horodatage, IP, navigateur, empreinte SHA-256, journal chaîné. */
function certificate(pdf: jsPDF, d: DDoc, sig: SignProof, txt: Txt, k: { W: number; M: number; ACC: [number, number, number]; MUT: [number, number, number] }) {
  const { W, M, ACC, MUT } = k
  pdf.addPage(); pdf.setFillColor(...ACC); pdf.rect(0, 0, W, 2.2, "F")
  txt("Certificat de signature électronique", M, 22, { sz: 16, b: true })
  txt(`Devis n° ${d.num} — ${legalName() || "Entreprise"} · client : ${d.client.name}`, M, 29, { sz: 9.5, c: MUT })
  let y = 40
  const row = (a: string, b: string) => { txt(a, M, y, { sz: 8, b: true, c: ACC }); const n = txt(b, M + 52, y, { sz: 8.5, w: W - 2 * M - 52 }); y += Math.max(6, n * 4.2 + 1.8) }
  row("Signataire (nom déclaré)", sig.nom)
  row("Date et heure", frDT(sig.at))
  const sev = [...(sig.events || [])].reverse().find(e => e.event === "signature")
  row("Adresse IP", sig.ip || sev?.ip || "—")
  row("Navigateur", (sig.ua || sev?.ua || "—").slice(0, 240))
  row("Empreinte du devis", `SHA-256 ${sig.hash}`)
  row("Procédé", "Signature électronique simple au sens du règlement (UE) n° 910/2014 « eIDAS » (art. 3 et 25) : signature tracée à l'écran, nom saisi, case « Bon pour accord » cochée, horodatage serveur et journal de preuve chaîné (art. 1366 et 1367 du Code civil).")
  if (sig.certifTva) row("Taux réduit de TVA", "Le client a certifié les conditions du taux réduit (mention reproduite sur le devis).")
  if (sig.png) { txt("Signature", M, y + 2, { sz: 8, b: true, c: ACC }); try { pdf.addImage(sig.png, "PNG", M + 52, y - 3, 60, 20, undefined, "FAST") } catch { /* */ } y += 24 }
  y += 4; txt("Journal de preuve (chaque entrée inclut l'empreinte de la précédente)", M, y, { sz: 9, b: true }); y += 6
  for (const e of sig.events || []) {
    if (y > 268) { pdf.addPage(); y = 20 }
    txt(`${frDT(e.at)} · ${EV[e.event] || e.event}${e.ip ? ` · IP ${e.ip}` : ""}`, M, y, { sz: 8 })
    txt(`empreinte ${e.event_hash}`, M, y + 3.8, { sz: 6.5, c: MUT }); y += 9
  }
  y += 4; txt("Pour vérifier l'intégrité : recalculer l'empreinte SHA-256 du contenu du devis (numéro, client, lignes, totaux) et la comparer à celle ci-dessus. Le document et son journal sont conservés par l'artisan pendant au moins 10 ans.", M, y, { sz: 7.5, c: MUT, w: W - 2 * M })
}
