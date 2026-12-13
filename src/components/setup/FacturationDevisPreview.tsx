import { useEffect, useRef, useState } from "react";
import { formatSiretDisplay } from "../../onboarding/siretUtils";
import "./FacturationDevisPreview.css";
import { fmtDate } from "../../lib/intlCache";

const PAGE_W = 595;
const PAGE_H = 842;
const DEFAULT_TVA = 20;

export type FacturationDevisPreviewProps = {
  accent: string;
  logo: string | null;
  entrepriseNom: string;
  forme: string | null;
  capital: string;
  adresse: string;
  codePostal: string;
  ville: string;
  telephone: string;
  email: string;
  siret: string;
  ape: string;
  rcsRm: string;
  tvaFranchise: boolean;
  tvaIntra: string;
  validiteJours: number;
  delaiPaiement: number;
  acomptePct: number;
  iban: string;
  assuranceNom: string;
  assuranceNumero: string;
  assuranceZone: string;
  mediateur: string;
  conditions: string;
};

function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  if (words.length === 0) return "";
  const letters = words.slice(0, 2).map((word) => word.match(/[\p{L}\p{N}]/u)![0]);
  return letters.join("").toUpperCase();
}

/** Texte blanc ou noir selon la luminance de la couleur choisie. */
function onColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? "#1c1c1e" : "#fff";
}

function frDate(d: Date): string {
  return fmtDate(d, "fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Paris",
  });
}

function formatIban(raw: string): string {
  return raw.replace(/\s/g, "").replace(/(.{4})/g, "$1 ").trim();
}

export function FacturationDevisPreview(props: FacturationDevisPreviewProps) {
  const {
    accent,
    logo,
    entrepriseNom,
    forme,
    capital,
    adresse,
    codePostal,
    ville,
    telephone,
    email,
    siret,
    ape,
    rcsRm,
    tvaFranchise,
    tvaIntra,
    validiteJours,
    delaiPaiement,
    acomptePct,
    iban,
    assuranceNom,
    assuranceNumero,
    assuranceZone,
    mediateur,
    conditions,
  } = props;

  const wrapRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);

  useEffect(() => {
    const node = wrapRef.current;
    if (!node) return;
    const update = () => setScale(node.clientWidth / PAGE_W);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  const today = new Date();
  const until = new Date(today.getTime() + validiteJours * 86_400_000);
  const ink = onColor(accent);
  const initials = initialsOf(entrepriseNom);
  const cpVille = [codePostal.trim(), ville.trim()].filter(Boolean).join(" ");
  const contact = [telephone.trim(), email.trim()].filter(Boolean).join(" · ");
  const zone = assuranceZone.trim();
  const assurance = [
    assuranceNom.trim(),
    assuranceNumero.trim() ? `n° ${assuranceNumero.trim()}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const assuranceLine = assurance
    ? `${assurance}${zone ? ` (${zone})` : ""}`
    : zone
      ? `(${zone})`
      : "";
  const siretText = formatSiretDisplay(siret).trim();
  const footParts = [
    siretText && `SIRET ${siretText}`,
    ape.trim() && `APE ${ape.trim()}`,
    rcsRm.trim(),
    !tvaFranchise && tvaIntra.trim() ? `TVA intracom. ${tvaIntra.trim()}` : "",
    forme && forme !== "EI" && capital.trim() ? `Capital ${capital.trim()}` : "",
  ].filter(Boolean);

  const style = {
    ["--dvp-accent" as string]: accent,
    ["--dvp-ink" as string]: ink,
    width: PAGE_W,
    height: PAGE_H,
    transform: `scale(${scale})`,
  };

  return (
    <div
      ref={wrapRef}
      className="dvp-wrap"
      style={{ height: PAGE_H * scale }}
      role="img"
      aria-label="Aperçu d'un devis vierge"
    >
      <div className="dvp-page" style={style}>
        <div className="dvp-head">
          <div className="dvp-head-left">
            {logo ? (
              <img className="dvp-logo" src={logo} alt="" />
            ) : (
              <div className="dvp-logo dvp-logo--initials">{initials}</div>
            )}
            <div className="dvp-co">
              <div className="dvp-co-name dvp-ellipsis">
                {entrepriseNom.trim() || "Ton entreprise"}
                {forme ? ` · ${forme}` : ""}
              </div>
              <div className="dvp-mut dvp-ellipsis">{adresse.trim() || "Adresse"}</div>
              <div className="dvp-mut dvp-ellipsis">{cpVille || "Code postal et ville"}</div>
              <div className="dvp-mut dvp-ellipsis">{contact || "Téléphone · e-mail"}</div>
            </div>
          </div>
          <div className="dvp-head-right">
            <div className="dvp-title">DEVIS</div>
            <div className="dvp-meta-line dvp-meta-line--num">N° D-{today.getFullYear()}-001</div>
            <div className="dvp-meta-line dvp-mut">Date : {frDate(today)}</div>
            <div className="dvp-meta-line dvp-mut">Valable jusqu&apos;au {frDate(until)}</div>
          </div>
        </div>

        <div className="dvp-client">
          <div className="dvp-box">
            <div className="dvp-cap">Client</div>
            <div className="dvp-bar" style={{ width: "78%" }} />
            <div className="dvp-bar" style={{ width: "62%" }} />
            <div className="dvp-bar" style={{ width: "46%" }} />
          </div>
        </div>

        <table className="dvp-table">
          <colgroup>
            <col />
            <col style={{ width: 36 }} />
            <col style={{ width: 70 }} />
            <col style={{ width: 44 }} />
            <col style={{ width: 76 }} />
          </colgroup>
          <thead>
            <tr>
              <th>Désignation</th>
              <th>Qté</th>
              <th>P.U. HT</th>
              <th>TVA</th>
              <th>Total HT</th>
            </tr>
          </thead>
          <tbody>
            {[0, 1, 2, 3].map((row) => (
              <tr key={row}>
                <td />
                <td />
                <td />
                <td />
                <td />
              </tr>
            ))}
          </tbody>
        </table>

        <div className="dvp-totals">
          <div className="dvp-tot-row">
            <span>Total HT</span>
            <span>— €</span>
          </div>
          {tvaFranchise ? (
            <div className="dvp-tot-note">TVA non applicable, art. 293 B du CGI</div>
          ) : (
            <div className="dvp-tot-row">
              <span>TVA {DEFAULT_TVA} %</span>
              <span>— €</span>
            </div>
          )}
          <div className="dvp-tot-row dvp-tot-ttc">
            <span>Total TTC</span>
            <span>— €</span>
          </div>
        </div>

        <div className="dvp-spacer" />

        <div className="dvp-small">
          <p className="dvp-ellipsis">
            <b>Conditions :</b> paiement à {delaiPaiement} jours
            {acomptePct > 0 ? `, acompte de ${acomptePct} % à la commande` : ", sans acompte"}.
          </p>
          {iban.trim() ? (
            <p className="dvp-ellipsis">
              <b>IBAN :</b> {formatIban(iban)}
            </p>
          ) : null}
          <p className="dvp-ellipsis">
            <b>Assurance décennale :</b> {assuranceLine || "—"}
          </p>
          <p className="dvp-ellipsis">
            <b>Médiateur :</b> {mediateur.trim() || "—"}
          </p>
          {conditions.trim() ? <p className="dvp-clamp">{conditions.trim()}</p> : null}
        </div>

        <div className="dvp-sign">
          <div className="dvp-sign-title">Bon pour accord, date et signature</div>
          <div className="dvp-sign-hint">
            « Devis reçu avant l&apos;exécution des travaux, bon pour accord »
          </div>
        </div>

        <div className="dvp-foot dvp-clamp">
          {footParts.length > 0 ? footParts.join(" · ") : "SIRET · APE · RCS ou RM · TVA"}
        </div>
      </div>
    </div>
  );
}
