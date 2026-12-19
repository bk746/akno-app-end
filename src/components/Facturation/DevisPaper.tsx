import { useEffect, useRef, useState } from "react";
import {
  CO,
  MENTIONS,
  contactLine,
  devisGratuitLabel,
  e2 as e2Doc,
  fxTvaMention,
  legalLine,
  legalName,
  pct,
  qty,
  totals,
  AUTO_LIQUIDATION_DOC_MENTION,
  docHeaderCap,
  docNumberLabel,
  docSiteAddress,
  docSituationTitle,
  type DDoc,
} from "../../lib/devisDoc";
import type { DocPhoto } from "./ApercuDoc";
import { resolveOnSiteSignForDDoc } from "../../store/devis";
import { formatSiren } from "../../lib/clientPro";
import { factureNatureLabel, travauxPlanningItems } from "../../lib/conformite";
import { fmtDateTime } from "../../lib/intlCache";

function docPhotos(d: DDoc): DocPhoto[] {
  const raw = d.photos;
  return Array.isArray(raw) ? raw.filter((p) => p.dataUrl) : [];
}

const PAPER_CSS = `
.devis-paper-outer {
  width: 100%;
  overflow: hidden;
  border-radius: 6px;
  box-shadow: 0 10px 40px rgba(0,0,0,.12);
}
.devis-paper-inner {
  transform-origin: top left;
  background: #fff;
  color: #16161a;
  width: 794px;
  min-height: 1123px;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.devis-paper-band { height: 6px; }
.devis-paper-body { padding: 38px 60px 36px; }
.devis-paper-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; }
.devis-paper-head-left { display: flex; min-width: 0; gap: 16px; }
.devis-paper-logo { height: 74px; width: 74px; flex-shrink: 0; border-radius: 8px; object-fit: contain; }
.devis-paper-co-name { font-size: 19px; font-weight: 600; letter-spacing: -0.01em; }
.devis-paper-mut { color: #6c6c74; }
.devis-paper-legal-hint { margin-top: 4px; max-width: 430px; font-size: 10.5px; }
.devis-paper-head-right { flex-shrink: 0; text-align: right; }
.devis-paper-cap { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.1em; }
.devis-paper-num { margin-top: 4px; font-size: 28px; font-weight: 600; letter-spacing: -0.02em; }
.devis-paper-meta { margin-top: 20px; display: flex; flex-wrap: wrap; gap: 8px 32px; border-radius: 8px; background: #f7f7f9; padding: 10px 16px; font-size: 12px; }
.devis-paper-grid2 { margin-top: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
.devis-paper-box { border-radius: 8px; border: 1px solid #e4e4e9; padding: 16px; }
.devis-paper-client-name { margin-top: 6px; font-size: 15px; font-weight: 600; }
.devis-paper-site { margin-top: 6px; font-weight: 600; }
.devis-paper-objet-wrap { margin-top: 24px; }
.devis-paper-objet { margin-top: 4px; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; }
.devis-paper-table { margin-top: 16px; width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 12.5px; }
.devis-paper-table thead tr { background: #f7f7f9; font-size: 11px; font-weight: 600; color: #6c6c74; }
.devis-paper-table th, .devis-paper-table td { padding: 8px 10px; border-bottom: 1px solid #ececf0; vertical-align: top; }
.devis-paper-table th:first-child, .devis-paper-table td:first-child { text-align: left; }
.devis-paper-table th:nth-child(3), .devis-paper-table td:nth-child(3) { text-align: center; }
.devis-paper-table th:nth-child(n+2):not(:nth-child(3)), .devis-paper-table td:nth-child(n+2):not(:nth-child(3)) { text-align: right; }
.devis-paper-table .col-qty { width: 52px; }
.devis-paper-table .col-u { width: 62px; }
.devis-paper-table .col-pu { width: 96px; }
.devis-paper-table .col-tva { width: 56px; }
.devis-paper-table .col-tot { width: 104px; }
.devis-paper-table--fx .col-pu { width: 116px; }
.devis-paper-table--fx .col-tot { width: 124px; }
.devis-paper-sec td { padding-top: 16px; padding-bottom: 8px; font-size: 13px; font-weight: 600; border-bottom: 1px solid #ececf0; }
.devis-paper-line-desc { margin-top: 2px; white-space: pre-line; font-size: 11px; line-height: 1.4; color: #6c6c74; }
.devis-paper-totals-wrap { margin-top: 24px; display: grid; grid-template-columns: minmax(0,1fr) 320px; align-items: start; gap: 32px; font-size: 12px; }
.devis-paper-totals { font-variant-numeric: tabular-nums; }
.devis-paper-tot-row { display: flex; justify-content: space-between; border-bottom: 1px solid #ececf0; padding-bottom: 6px; margin-bottom: 6px; }
.devis-paper-ttc { display: flex; justify-content: space-between; border-radius: 6px; padding: 10px 14px; font-size: 16px; font-weight: 600; color: #fff; }
.devis-paper-net { display: flex; justify-content: space-between; border-radius: 6px; padding: 10px 14px; margin-top: 6px; font-size: 16px; font-weight: 700; border: 1px solid #e4e4e9; }
.devis-paper-auto-mention { margin-top: 6px; font-size: 10.5px; line-height: 1.35; color: #6c6c74; text-align: right; }
.devis-paper-acompte { display: flex; justify-content: space-between; padding-top: 4px; font-weight: 600; }
.devis-paper-origin-line { margin-top: 8px; font-size: 12px; }
.devis-paper-situation-title { margin-top: 4px; font-size: 15px; font-weight: 600; }
.devis-paper-sign-wrap { margin-top: 32px; display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; font-size: 12px; }
.devis-paper-sign-box { min-height: 112px; width: 326px; border-radius: 8px; border: 1px solid #d0d0d6; padding: 14px; font-size: 11px; }
.devis-paper-sign-title { font-size: 13px; font-weight: 600; }
.devis-paper-sig-img { margin-top: 4px; height: 48px; object-fit: contain; object-position: left; }
.devis-paper-mentions { margin-top: 32px; border-top: 1px solid #e4e4e9; padding-top: 12px; }
.devis-paper-mentions-title { font-size: 9.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #6c6c74; }
.devis-paper-mentions-cols { margin-top: 6px; columns: 2; gap: 24px; font-size: 9.5px; line-height: 1.4; color: #6c6c74; }
.devis-paper-mentions-cols p { margin: 0 0 6px; break-inside: avoid-column; }
.devis-paper-footer { margin-top: 24px; display: flex; justify-content: space-between; gap: 16px; border-top: 1px solid #e4e4e9; padding-top: 10px; font-size: 10px; color: #6c6c74; }
.devis-paper-tabular { font-variant-numeric: tabular-nums; }
.devis-paper-photos-note { margin: 14px 0 0; font-size: 10.5px; color: #6c6c74; }
.devis-paper-annex { margin-top: 36px; break-before: page; page-break-before: always; padding-top: 20px; border-top: 1px solid #e4e4e9; }
.devis-paper-annex-title { font-size: 17px; font-weight: 700; color: #16161a; }
.devis-paper-annex-grid { margin-top: 16px; display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px 16px; }
.devis-paper-annex-item { margin: 0; break-inside: avoid; page-break-inside: avoid; }
.devis-paper-annex-img { display: block; width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; background: #f7f7f9; }
.devis-paper-annex-cap { margin-top: 6px; font-size: 10.5px; line-height: 1.35; color: #6c6c74; }
.devis-paper-mentions-cols > p { break-inside: avoid; page-break-inside: avoid; -webkit-column-break-inside: avoid; }
.devis-paper-photos { margin-top: 28px; }
.devis-paper-photos-title { font-size: 10.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.08em; color: #6c6c74; }
.devis-paper-photos-grid { margin-top: 12px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
.devis-paper-photo-img { display: block; width: 100%; height: auto; border-radius: 6px; object-fit: cover; background: #f7f7f9; }
.devis-paper-photo-cap { margin-top: 6px; font-size: 10px; line-height: 1.35; color: #6c6c74; }
`;

export type DevisPaperProps = {
  d: DDoc;
  sig?: { nom: string; at: string; png?: string | null };
  /** Vue client (page publique) : pas de rappel « Complétez … dans Réglages ». */
  forClient?: boolean;
};

export function DevisPaper({ d, sig, forClient }: DevisPaperProps) {
  /* AD-110 · Montants dans la monnaie du document (euro par défaut). */
  const e2 = (n: number) => e2Doc(n, d.currency);
  const TEAL = /^#[0-9a-f]{6}$/i.test(CO.accent) ? CO.accent : "#0E8F8F";
  const wrap = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.45);
  const [h, setH] = useState(1123);
  const [, setCoVisual] = useState(0);

  useEffect(() => {
    const f = () => setCoVisual((x) => x + 1);
    addEventListener("akno-logo", f);
    addEventListener("akno-co-sync", f);
    return () => {
      removeEventListener("akno-logo", f);
      removeEventListener("akno-co-sync", f);
    };
  }, []);

  const [cl1, cl2] = contactLine();

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      if (wrap.current) setK(wrap.current.clientWidth / 794);
      if (inner.current) setH(inner.current.offsetHeight);
    });
    if (wrap.current) ro.observe(wrap.current);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
  }, []);

  const t = totals(d);
  const kind = d.docKind ?? "devis";
  const headerCap = docHeaderCap(d);
  const numberLabel = docNumberLabel(d);
  const situationTitle = docSituationTitle(d);
  const isSituation = kind === "situation" && d.situation;
  const cond =
    MENTIONS(d).find(([head]) => head === "Conditions de paiement")?.[1] || "";
  const ms = MENTIONS(d).filter(([head]) => head !== "Conditions de paiement");
  const legal = legalLine();
  const photos = docPhotos(d);
  const siteAddress = docSiteAddress(d);
  const objetText = (d.objet || "").trim();
  const hasObjet = objetText.length > 0 && objetText !== "—" && objetText !== "-";
  /* Devis : début prévu et durée estimée · Factures : nature de l'opération (réforme facturation électronique). */
  const planning = kind === "devis" ? travauxPlanningItems(d.travaux) : [];
  const natureText = kind !== "devis" ? factureNatureLabel(d.nature) : "";
  const onsite = !sig ? resolveOnSiteSignForDDoc(d) : null;
  const sigResolved =
    sig ??
    (onsite
      ? { nom: onsite.nom, at: onsite.at, png: onsite.png }
      : undefined);
  const sigElectronic = Boolean(sig);

  return (
    <>
      <style>{PAPER_CSS}</style>
      <div
        ref={wrap}
        className="devis-paper-outer"
        style={{ height: h * k }}
      >
        <div
          ref={inner}
          className="devis-paper-inner"
          data-devis-paper
          style={{ transform: `scale(${k})` }}
        >
          <div className="devis-paper-band" style={{ background: TEAL }} />
          <div className="devis-paper-body">
            <div className="devis-paper-head">
              <div className="devis-paper-head-left">
                {CO.logo ? (
                  <img src={CO.logo} alt="" className="devis-paper-logo" />
                ) : null}
                <div style={{ minWidth: 0 }}>
                  <div className="devis-paper-co-name">
                    {legalName() || "Votre entreprise"}
                  </div>
                  {(CO.form || CO.owner) && (
                    <div className="devis-paper-mut">
                      {[CO.form, CO.owner].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  {cl1 && <div className="devis-paper-mut">{cl1}</div>}
                  {cl2 && <div className="devis-paper-mut">{cl2}</div>}
                  {legal || !forClient ? (
                    <div className={`devis-paper-legal-hint devis-paper-mut`}>
                      {legal ||
                        "Complétez SIRET, TVA et assurance dans Réglages → Entreprise"}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="devis-paper-head-right">
                <div className="devis-paper-cap" style={{ color: TEAL }}>
                  {headerCap}
                </div>
                <div className="devis-paper-num">N° {numberLabel}</div>
              </div>
            </div>

            <div className="devis-paper-meta">
              <span>
                <span className="devis-paper-mut">{headerCap} n°</span>{" "}
                <b>{numberLabel}</b>
              </span>
              <span>
                <span className="devis-paper-mut">Émis le</span> <b>{d.date}</b>
              </span>
              {kind === "devis" ? (
                <span>
                  <span className="devis-paper-mut">Valable jusqu&apos;au</span>{" "}
                  <b>
                    {d.valid} ({d.validite} jours)
                  </b>
                </span>
              ) : (
                <span>
                  <span className="devis-paper-mut">Échéance</span>{" "}
                  <b>{d.valid}</b>
                </span>
              )}
            </div>
            {d.avoir ? (
              <p className="devis-paper-origin-line">
                <span className="devis-paper-mut">Facture d&apos;origine : </span>
                <b>{d.avoir.sourceFactureNumber}</b>
              </p>
            ) : null}

            <div className="devis-paper-grid2">
              <div className="devis-paper-box">
                <div className="devis-paper-cap" style={{ color: TEAL }}>
                  Client
                </div>
                <div className="devis-paper-client-name">{d.client.name}</div>
                {d.client.addr && (
                  <div className="devis-paper-mut">{d.client.addr}</div>
                )}
                {d.client.siren && (
                  <div className="devis-paper-mut">
                    SIREN {formatSiren(d.client.siren)}
                  </div>
                )}
                {d.client.phone && (
                  <div className="devis-paper-mut">Tél. {d.client.phone}</div>
                )}
                {d.client.email && (
                  <div className="devis-paper-mut">{d.client.email}</div>
                )}
              </div>
              {siteAddress ? (
                <div className="devis-paper-box">
                  <div className="devis-paper-cap" style={{ color: TEAL }}>
                    Adresse du chantier
                  </div>
                  <div className="devis-paper-site">{siteAddress}</div>
                </div>
              ) : null}
            </div>

            {hasObjet || situationTitle ? (
            <div className="devis-paper-objet-wrap">
              {hasObjet ? (
                <>
                  <div className="devis-paper-cap" style={{ color: TEAL }}>
                    Objet des travaux
                  </div>
                  <div className="devis-paper-objet">{d.objet}</div>
                </>
              ) : null}
              {situationTitle ? (
                <p className="devis-paper-situation-title">{situationTitle}</p>
              ) : null}
            </div>
            ) : null}
            {planning.length > 0 || natureText ? (
              <p className="devis-paper-origin-line">
                {planning.map(([label, value], i) => (
                  <span key={label}>
                    {i > 0 ? " · " : ""}
                    <span className="devis-paper-mut">{label} : </span>
                    <b>{value}</b>
                  </span>
                ))}
                {natureText ? (
                  <span>
                    <span className="devis-paper-mut">Nature de l&apos;opération : </span>
                    <b>{natureText}</b>
                  </span>
                ) : null}
              </p>
            ) : null}

            <table className={`devis-paper-table${d.currency ? " devis-paper-table--fx" : ""}`}>
              <colgroup>
                <col />
                {!isSituation ? (
                  <>
                    <col className="col-qty" />
                    <col className="col-u" />
                    <col className="col-pu" />
                    <col className="col-tva" />
                  </>
                ) : (
                  <col className="col-tva" />
                )}
                <col className="col-tot" />
              </colgroup>
              <thead>
                <tr>
                  {(isSituation
                    ? ["Désignation", "% cumulé", "Montant HT"]
                    : [
                        "Désignation",
                        "Qté",
                        "Unité",
                        "PU HT",
                        "TVA",
                        "Total HT",
                      ]
                  ).map((x) => (
                    <th key={x}>{x}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {isSituation && d.situation
                  ? d.situation.lines.map((line, i) => (
                      <tr key={i}>
                        <td>{line.designation}</td>
                        <td className="devis-paper-tabular">
                          {pct(line.cumulativePercent)}
                        </td>
                        <td
                          className="devis-paper-tabular"
                          style={{ fontWeight: 600 }}
                        >
                          {e2(line.lineHt)}
                        </td>
                      </tr>
                    ))
                  : null}
                {!isSituation
                  ? d.lines.map((x, i) =>
                  x.k === "sec" ? (
                    <tr key={i} className="devis-paper-sec">
                      <td colSpan={6} style={{ color: TEAL }}>
                        {x.l}
                      </td>
                    </tr>
                  ) : x.k === "rem" ? (
                    <tr key={i}>
                      <td className="devis-paper-mut" style={{ fontStyle: "italic" }}>
                        {x.l}
                      </td>
                      <td />
                      <td />
                      <td />
                      <td className="devis-paper-tabular">{pct(x.tv)}</td>
                      <td className="devis-paper-tabular" style={{ fontWeight: 500 }}>
                        {e2(x.q * x.pu)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={i}>
                      <td>
                        {x.l}
                        {x.d ? (
                          <div className="devis-paper-line-desc">{x.d}</div>
                        ) : null}
                      </td>
                      <td className="devis-paper-tabular">{qty(x.q)}</td>
                      <td>{x.u}</td>
                      <td className="devis-paper-tabular">{e2(x.pu)}</td>
                      <td className="devis-paper-tabular">{pct(x.tv)}</td>
                      <td
                        className="devis-paper-tabular"
                        style={{ fontWeight: 600 }}
                      >
                        {e2(x.q * x.pu)}
                      </td>
                    </tr>
                  ),
                    )
                  : null}
              </tbody>
            </table>

            {photos.length > 0 ? (
              <p className="devis-paper-photos-note">
                Photos jointes en annexe ({photos.length})
              </p>
            ) : null}

            <div className="devis-paper-totals-wrap">
              <div>
                <div className="devis-paper-cap" style={{ color: TEAL }}>
                  Conditions de paiement
                </div>
                <div style={{ marginTop: 4 }}>{cond}</div>
                {d.notes ? (
                  <>
                    <div
                      className="devis-paper-cap"
                      style={{ color: TEAL, marginTop: 16 }}
                    >
                      Remarques
                    </div>
                    <div style={{ marginTop: 4, whiteSpace: "pre-line" }}>
                      {d.notes}
                    </div>
                  </>
                ) : null}
              </div>
              <div className="devis-paper-totals">
                {t.remise > 0.004 && (
                  <>
                    <div className="devis-paper-tot-row devis-paper-mut">
                      <span>Total HT avant remise</span>
                      <span>{e2(t.brut)}</span>
                    </div>
                    <div className="devis-paper-tot-row devis-paper-mut">
                      <span>Remise</span>
                      <span>- {e2(t.remise)}</span>
                    </div>
                  </>
                )}
                {isSituation && t.situation ? (
                  <>
                    <div className="devis-paper-tot-row devis-paper-mut">
                      <span>Cumul HT</span>
                      <span>{e2(t.situation.cumulativeHt)}</span>
                    </div>
                    <div className="devis-paper-tot-row devis-paper-mut">
                      <span>Déjà facturé</span>
                      <span>{e2(t.situation.alreadyInvoicedHt)}</span>
                    </div>
                    <div className="devis-paper-tot-row devis-paper-mut">
                      <span>Montant de la situation HT</span>
                      <span>{e2(t.situation.situationHt)}</span>
                    </div>
                  </>
                ) : (
                  <div className="devis-paper-tot-row devis-paper-mut">
                    <span>Total HT</span>
                    <span>{e2(t.ht)}</span>
                  </div>
                )}
                {!CO.tvaNA &&
                  (t.billingActive && t.showAutoliquidation
                    ? [
                        <div
                          key="tva0"
                          className="devis-paper-tot-row devis-paper-mut"
                        >
                          <span>TVA</span>
                          <span>{e2(0)}</span>
                        </div>,
                      ]
                    : (t.billingActive ? t.displayRates : t.rates).map((r) => (
                        <div
                          key={r.r}
                          className="devis-paper-tot-row devis-paper-mut"
                        >
                          <span>
                            TVA {pct(r.r)} sur {e2(r.base)}
                          </span>
                          <span>{e2(r.tva)}</span>
                        </div>
                      )))}
                {d.fxTva && Math.abs(d.fxTva.tvaEur) > 0.004 ? (
                  <div className="devis-paper-tot-row devis-paper-mut">
                    <span>TVA en euros</span>
                    <span>{e2Doc(d.fxTva.tvaEur)}</span>
                  </div>
                ) : null}
                <div
                  className="devis-paper-ttc"
                  style={{ background: TEAL }}
                >
                  <span>Total TTC</span>
                  <span>{e2(t.ttc)}</span>
                </div>
                {t.billingActive && t.showAutoliquidation ? (
                  <p className="devis-paper-auto-mention">
                    {AUTO_LIQUIDATION_DOC_MENTION}
                  </p>
                ) : null}
                {d.fxTva && Math.abs(d.fxTva.tvaEur) > 0.004 ? (
                  <p className="devis-paper-auto-mention">{fxTvaMention(d)}</p>
                ) : null}
                {t.billingActive && t.showRetenue ? (
                  <div className="devis-paper-tot-row devis-paper-mut">
                    <span>
                      Retenue de garantie ({t.retenueRatePercent} %)
                    </span>
                    <span>{e2(-t.retenueAmount)}</span>
                  </div>
                ) : null}
                {t.billingActive && t.showRetenue ? (
                  <div className="devis-paper-net">
                    <span>Net à payer</span>
                    <span>{e2(t.netAPayer)}</span>
                  </div>
                ) : null}
                {d.acompte > 0 && (
                  <div className="devis-paper-acompte">
                    <span>
                      Acompte à la signature (
                      {String(d.acompte).replace(".", ",")} %)
                    </span>
                    <span>{e2(t.acompte)}</span>
                  </div>
                )}
              </div>
            </div>

            {kind === "devis" ? (
            <div className="devis-paper-sign-wrap">
              <div>
                <div
                  className="devis-paper-sign-title"
                  style={{ color: TEAL }}
                >
                  {devisGratuitLabel()}
                </div>
                <div className={`devis-paper-mut`} style={{ maxWidth: 300 }}>
                  Le client reconnaît avoir pris connaissance du présent devis
                  et en accepte les conditions.
                </div>
              </div>
              <div className="devis-paper-sign-box">
                <div className="devis-paper-sign-title">Bon pour accord</div>
                {sigResolved ? (
                  <>
                    <div style={{ marginTop: 4, fontWeight: 600 }}>
                      {sigElectronic
                        ? `Signé électroniquement par ${sigResolved.nom}`
                        : `Signé par ${sigResolved.nom}`}
                    </div>
                    <div className="devis-paper-mut">
                      le{" "}
                      {fmtDateTime(new Date(sigResolved.at), "fr-FR", {
                        timeZone: "Europe/Paris",
                      })}
                    </div>
                    {sigResolved.png ? (
                      <img
                        src={sigResolved.png}
                        alt="Signature du client"
                        className="devis-paper-sig-img"
                      />
                    ) : null}
                  </>
                ) : (
                  <>
                    <div className="devis-paper-mut" style={{ marginTop: 6 }}>
                      Date : ____ / ____ / ________
                    </div>
                    <div className="devis-paper-mut" style={{ marginTop: 32 }}>
                      Signature précédée de la mention « Devis reçu avant
                      l&apos;exécution des travaux, bon pour accord »
                    </div>
                  </>
                )}
              </div>
            </div>
            ) : null}

            {ms.length > 0 && (
              <div className="devis-paper-mentions">
                <div className="devis-paper-mentions-title">
                  Mentions légales
                </div>
                <div className="devis-paper-mentions-cols">
                  {ms.map(([a, b]) => (
                    <p key={a}>
                      <b style={{ fontWeight: 600 }}>{a}</b>
                      <br />
                      {b}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {photos.length > 0 ? (
              <div className="devis-paper-annex">
                <div className="devis-paper-annex-title">Annexe : photos</div>
                <div className="devis-paper-annex-grid">
                  {photos.map((ph, i) => (
                    <figure key={ph.id} className="devis-paper-annex-item">
                      <img
                        decoding="async"
                        src={ph.dataUrl}
                        alt={ph.caption.trim() || `Photo ${i + 1}`}
                        className="devis-paper-annex-img"
                      />
                      <figcaption className="devis-paper-annex-cap">
                        {ph.caption.trim() || `Photo ${i + 1}`}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="devis-paper-footer">
              <span>
                {CO.pied ||
                  [legalName(), CO.siret && `SIRET ${CO.siret}`, CO.rm]
                    .filter(Boolean)
                    .join(" · ")}
              </span>
              <span style={{ flexShrink: 0 }}>{headerCap} n° {numberLabel}</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default DevisPaper;