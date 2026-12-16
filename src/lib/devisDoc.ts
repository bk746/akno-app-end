import type { DevisDetail, DevisClientSnapshot } from "../store/devis";
import {
  AUTO_LIQUIDATION_LEGAL_MENTION,
  clampRetenueRatePercent,
  computeRetenueGarantieAmount,
  formatClientSnapshotAddress,
  type DocumentBillingOptions,
  type DevisDocPhotoStored,
} from "../store/devis";
import type { FactureDetail } from "../store/factures";
import { computeFacture, type FLine } from "../../api/_lib/factureCalc";
import { cleanSiren, isValidSiren } from "./clientPro";
import { acompteTotalsFor, r2, remiseLinesFor } from "./docCalc";
import { docCurrencySymbol, normalizeDocCurrency, type DocCurrency } from "./currency";
import {
  DECHETS_MENTION_TITLE,
  cleanTravauxInfo,
  dechetsMentionText,
  type DevisTravauxInfo,
  type FactureNature,
} from "./conformite";

/* Données d'entreprise : remplies depuis le profil artisan (table artisans) au chargement.
   update44 : plus aucune donnée de démonstration ; seules les mentions renseignées s'impriment. */
/* Couleur du modèle de document : CO vit en mémoire et repart du turquoise par défaut à chaque
   chargement de l'app, puis la ligne artisans arrive du serveur ~2 s plus tard. On garde la dernière
   couleur connue en local pour que l'aperçu s'affiche dès le départ avec le thème choisi. */
const DOC_ACCENT_CACHE_KEY = "akno.devis.couleur.v1";
const DEFAULT_DOC_ACCENT = "#0E8F8F";

function readCachedDocAccent(): string {
  try {
    if (typeof localStorage === "undefined") return DEFAULT_DOC_ACCENT;
    const v = localStorage.getItem(DOC_ACCENT_CACHE_KEY) || "";
    return /^#[0-9a-f]{6}$/i.test(v) ? v : DEFAULT_DOC_ACCENT;
  } catch {
    return DEFAULT_DOC_ACCENT;
  }
}

function cacheDocAccent(v: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (/^#[0-9a-f]{6}$/i.test(v)) localStorage.setItem(DOC_ACCENT_CACHE_KEY, v);
  } catch {
    /* stockage indisponible */
  }
}

export const CO = {
  name: "",
  owner: "",
  form: "",
  capital: "",
  addr: "",
  city: "",
  phone: "",
  email: "",
  siret: "",
  tva: "",
  rm: "",
  ape: "",
  mediateur: "",
  ei: false,
  tvaNA: false,
  devisGratuit: true as boolean | undefined,
  iban: "",
  delai: 30,
  validite: 30,
  conditions: "",
  taux: null as number | null,
  logo: "" as string,
  logoPath: "",
  ins: { by: "", pol: "", zone: "", addr: "" },
  bic: "",
  tvaDebits: false,
  accent: readCachedDocAccent(),
  pied: "",
};

/** Couleur d'accent des documents (Réglages → Entreprise), « #RRGGBB » → [r, g, b]. */
export const accentRgb = (): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(CO.accent || "");
  const h = m ? m[1] : "0E8F8F";
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
};

export const sirenOf = (siret?: string) => {
  const d = String(siret || "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(0, 9) : "";
};

/* Met à jour CO depuis une ligne `artisans` (complète) OU depuis un objet partiel :
   une clé absente laisse la valeur actuelle de CO (sinon un appel partiel remettait
   l'accent en turquoise, la TVA, le médiateur, etc. à leur valeur par défaut). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function setCO(a: Record<string, any>) {
  const has = (...keys: string[]) => keys.some((k) => k in a);
  const set = (patch: Partial<typeof CO>, ...keys: string[]) => {
    if (has(...keys)) Object.assign(CO, patch);
  };
  const tarifs =
    a.tarifs && typeof a.tarifs === "object"
      ? (a.tarifs as { devisGratuit?: boolean })
      : {};
  set({ name: a.entreprise_nom || a.nom_entreprise || "" }, "entreprise_nom", "nom_entreprise");
  set({ owner: a.prenom || "" }, "prenom");
  set({ form: a.entreprise_forme || "" }, "entreprise_forme");
  set({ capital: a.entreprise_capital || "" }, "entreprise_capital");
  set({ addr: a.entreprise_adresse || "" }, "entreprise_adresse");
  set({ city: a.entreprise_cp_ville || "" }, "entreprise_cp_ville");
  set({ phone: a.entreprise_telephone || a.telephone || "" }, "entreprise_telephone", "telephone");
  set({ email: a.entreprise_email || a.email || "" }, "entreprise_email", "email");
  set({ siret: a.entreprise_siret || "" }, "entreprise_siret");
  set({ tva: a.entreprise_tva || "" }, "entreprise_tva");
  set({ rm: a.entreprise_rcs_rm || "" }, "entreprise_rcs_rm");
  set({ ape: a.entreprise_ape || "" }, "entreprise_ape");
  set({ mediateur: a.entreprise_mediateur || "" }, "entreprise_mediateur");
  set({ ei: !!a.entreprise_ei }, "entreprise_ei");
  set({ tvaNA: !!a.tva_non_applicable }, "tva_non_applicable");
  set(
    {
      devisGratuit:
        typeof tarifs.devisGratuit === "boolean" ? tarifs.devisGratuit : undefined,
    },
    "tarifs",
  );
  set({ iban: a.iban || "" }, "iban");
  set({ delai: Number(a.delai_paiement_jours) || 30 }, "delai_paiement_jours");
  set(
    {
      validite:
        Number(a.devis_validite_jours) > 0 ? Number(a.devis_validite_jours) : 30,
    },
    "devis_validite_jours",
  );
  set(
    {
      conditions:
        typeof a.devis_conditions === "string" ? a.devis_conditions.trim() : "",
    },
    "devis_conditions",
  );
  set(
    {
      taux: (() => {
        const v = (tarifs as { tauxHoraire?: unknown }).tauxHoraire;
        const n =
          v == null || v === "" ? NaN : Number(String(v).replace(",", "."));
        return Number.isFinite(n) && n > 0 ? n : null;
      })(),
    },
    "tarifs",
  );
  set({ bic: a.bic || "" }, "bic");
  set({ tvaDebits: !!a.tva_sur_debits }, "tva_sur_debits");
  set(
    {
      accent: /^#[0-9a-f]{6}$/i.test(String(a.devis_couleur || ""))
        ? String(a.devis_couleur)
        : "#0E8F8F",
    },
    "devis_couleur",
  );
  if ("devis_couleur" in a) cacheDocAccent(CO.accent);
  set({ pied: typeof a.devis_pied === "string" ? a.devis_pied.trim() : "" }, "devis_pied");
  if ("assurance_nom" in a) CO.ins.by = a.assurance_nom || "";
  if ("assurance_numero" in a) CO.ins.pol = a.assurance_numero || "";
  if ("assurance_zone" in a) CO.ins.zone = a.assurance_zone || "";
  if ("assurance_adresse" in a) CO.ins.addr = a.assurance_adresse || "";
  if ("logo_path" in a) {
    const path = a.logo_path || "";
    if (path !== CO.logoPath) {
      CO.logoPath = path;
      CO.logo = "";
    }
  }
}

const ACOMPTE_RE = /acompte\s+de\s+\d{1,3}(?:[.,]\d+)?\s*%/i;

/**
 * Conditions de paiement avec l'acompte RÉEL : « Acompte de 30 % » (texte des réglages) devient
 * « Acompte de 40 % » si le document demande 40 %, et la phrase disparaît si aucun acompte n'est demandé.
 */
export function conditionsAvecAcompte(text: string, pct: number): string {
  const src = (text || "").trim();
  if (!src || !ACOMPTE_RE.test(src)) return src;
  if (pct > 0) {
    return src.replace(ACOMPTE_RE, (m) => {
      const label = `${m[0] === "a" ? "a" : "A"}compte de ${String(pct).replace(".", ",")} %`;
      return label;
    });
  }
  let out = src
    .replace(/(^|[.;]\s*)acompte\s+de\s+[\d.,]+\s*%[^,.;]*(?:[,;]\s*|\.\s*|$)/i, "$1")
    .trim();
  out = out.replace(/^solde\b/i, "Paiement");
  return out ? out.charAt(0).toUpperCase() + out.slice(1) : "";
}

export const legalName = () =>
  CO.name
    ? CO.ei && !/\bEI\b/.test(CO.name)
      ? `${CO.name} EI`
      : CO.name
    : "";

export const legalLine = () =>
  [
    CO.form && CO.capital
      ? `${CO.form} au capital de ${CO.capital}`
      : CO.form,
    CO.siret && `SIRET ${CO.siret}`,
    CO.tvaNA
      ? "TVA non applicable, art. 293 B du CGI"
      : CO.tva && `TVA intracom. ${CO.tva}`,
    CO.rm,
    CO.ape && `APE ${CO.ape}`,
  ]
    .filter(Boolean)
    .join(" · ");

export const contactLine = () => [
  CO.addr && CO.city
    ? `${CO.addr}, ${CO.city}`
    : CO.addr || CO.city,
  [CO.phone, CO.email].filter(Boolean).join(" · "),
];

export function missingLegal(kind: "devis" | "facture" = "devis") {
  const m: string[] = [];
  if (!CO.name) m.push("raison sociale");
  if (!CO.addr || !CO.city) m.push("adresse");
  if (!CO.siret) m.push("SIRET");
  if (!CO.tvaNA && !CO.tva) m.push("n° de TVA (ou « TVA non applicable »)");
  if (!CO.ins.by || !CO.ins.pol) m.push("assurance décennale / RC pro");
  else if (!CO.ins.zone) m.push("couverture géographique de l'assurance");
  if (!CO.mediateur) m.push("médiateur de la consommation");
  if (kind === "facture" && !CO.iban) m.push("IBAN (paiement par virement)");
  return m;
}

export type DLine = {
  l: string;
  q: number;
  u: string;
  pu: number;
  tv: number;
  k?: string;
  d?: string;
};

export type DDocKind = "devis" | "facture" | "situation" | "avoir";

export type DDocBillingMeta = {
  retenueGarantieEnabled: boolean;
  retenueGarantieRatePercent: number;
  autoliquidationTva: boolean;
};

export type DDocSituationMeta = {
  situationNumber: number;
  lines: {
    designation: string;
    lineHt: number;
    cumulativePercent: number;
  }[];
  cumulativeHt: number;
  alreadyInvoicedHt: number;
  situationHt: number;
  situationTva: number;
  situationTtc: number;
};

export type DDocAvoirMeta = {
  sourceFactureNumber: string;
};

export type DDocPhoto = {
  id: string;
  dataUrl: string;
  caption: string;
  w: number;
  h: number;
};

export type DDoc = {
  num: number;
  date: string;
  valid: string;
  validite: number;
  client: {
    name: string;
    addr?: string;
    phone?: string;
    email?: string;
    /** SIREN d'un client professionnel (9 chiffres, sans espaces). */
    siren?: string;
  };
  photos?: DDocPhoto[];
  site: string;
  objet: string;
  lines: DLine[];
  acompte: number;
  conditions: string;
  notes?: string;
  docKind?: DDocKind;
  /** Numéro complet affiché (F-2026-001, A-2026-001, …). */
  docNumber?: string;
  billing?: DDocBillingMeta;
  situation?: DDocSituationMeta;
  avoir?: DDocAvoirMeta;
  /** Devis : début prévu, durée estimée et gestion des déchets de chantier (loi AGEC). */
  travaux?: DevisTravauxInfo;
  /** Factures et avoirs : nature de l'opération. */
  nature?: FactureNature;
  /** AD-110 · Monnaie du document (absente = euro). */
  currency?: DocCurrency;
  /** AD-110 · Facture ou avoir hors euro : TVA en euros figée à l'émission (taux et date du taux). */
  fxTva?: { rate: number; date: string; tvaEur: number };
};

/** AD-110 · Mention de la TVA en euros (facture hors euro) : « Taux de change du 15/12/2026 : 1 € = 0,93058 CHF ». */
export const fxTvaMention = (d: DDoc) => {
  if (!d.fxTva || !d.currency) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d.fxTva.date);
  const date = m ? `${m[3]}/${m[2]}/${m[1]}` : d.fxTva.date;
  const rate = d.fxTva.rate.toLocaleString("fr-FR", { maximumFractionDigits: 5 }).replace(/[\u202f\u00a0]/g, " ");
  return `Taux de change du ${date} : 1 € = ${rate} ${docCurrencySymbol(d.currency)}`;
};

export const docNumberLabel = (d: DDoc) =>
  (d.docNumber && String(d.docNumber).trim()) || String(d.num);

export function ddocClientFromSnapshot(
  snapshot: DevisClientSnapshot | undefined,
  fallbackName: string,
): DDoc["client"] {
  if (!snapshot) {
    return { name: fallbackName };
  }
  const addr = formatClientSnapshotAddress(snapshot);
  return {
    name: snapshot.name || fallbackName,
    addr: addr || undefined,
    phone: snapshot.phone?.trim() || undefined,
    email: snapshot.email?.trim() || undefined,
    siren: snapshot.pro && isValidSiren(snapshot.siren) ? cleanSiren(snapshot.siren) : undefined,
  };
}

function storedPhotosToDDocPhotos(
  photos?: readonly DevisDocPhotoStored[],
): DDocPhoto[] | undefined {
  if (!photos?.length) return undefined;
  return photos.map((p) => ({
    id: p.id,
    dataUrl: p.dataUrl,
    caption: p.caption,
    w: p.w,
    h: p.h,
  }));
}

export const docHeaderCap = (d: DDoc) => {
  const k = d.docKind ?? "devis";
  if (k === "avoir") return "Avoir";
  if (k === "situation") return "Facture";
  if (k === "facture") return "Facture";
  return "Devis";
};

export const docSituationTitle = (d: DDoc) =>
  d.situation
    ? `Facture de situation n°${d.situation.situationNumber}`
    : undefined;

export const e2 = (n: number, currency?: string | null) => {
  const sign = n < 0 ? "−" : "";
  const abs = Math.abs(n)
    .toLocaleString("fr-FR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    .replace(/[\u202f\u00a0]/g, " ");
  const c = normalizeDocCurrency(currency);
  return `${sign}${abs} ${c === "EUR" ? "€" : docCurrencySymbol(c)}`;
};

export const pct = (n: number) => String(n).replace(".", ",") + " %";

export const qty = (n: number) =>
  (Number(n) || 0)
    .toLocaleString("fr-FR", { maximumFractionDigits: 2 })
    .replace(/[\u202f\u00a0]/g, " ");

const fr = (d: Date) =>
  d.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

type SrcLine = {
  l: string;
  q: number;
  pu: number;
  u?: string;
  tv?: number;
  k?: string;
  d?: string;
  m?: {
    site?: string;
    acompte?: number;
    validite?: number;
    conditions?: string;
    notes?: string;
  };
};

const DEFAULT_COND =
  "Acompte de 30 % à la signature, solde à réception de facture en fin de travaux.";

const normAddr = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase("fr");

/** Adresse du chantier lié au document (liste locale des chantiers), si elle est connue. */
function linkedChantierAddress(name: string): string {
  if (!name || typeof localStorage === "undefined") return "";
  try {
    const raw = localStorage.getItem("akno-chantiers");
    const list = raw ? (JSON.parse(raw) as { title?: string; adresse?: string; address?: string }[]) : [];
    const c = Array.isArray(list) ? list.find((x) => x && normAddr(String(x.title || "")) === normAddr(name)) : undefined;
    return (c?.adresse || c?.address || "").trim();
  } catch {
    return "";
  }
}

/**
 * Adresse affichée dans « Adresse du chantier » : adresse du chantier lié, sinon adresse du client.
 * Jamais le nom du chantier ou du client seul, jamais un texte de remplacement : chaîne vide = bloc masqué.
 */
export function docSiteAddress(d: DDoc): string {
  const site = (d.site || "").trim();
  const clientName = (d.client?.name || "").trim();
  const clientAddr = (d.client?.addr || "").trim();
  const placeholder = /^(—|-|adresse (du chantier )?à préciser)$/i;
  if (!site || placeholder.test(site)) return clientAddr;
  if (clientName && normAddr(site) === normAddr(clientName)) return clientAddr;
  // « Nom du chantier — adresse » : l'adresse après le tiret, sinon celle du chantier lié.
  const dash = site.indexOf(" — ");
  if (dash > 0 && site.slice(dash + 3).trim()) return site.slice(dash + 3).trim();
  const linked = linkedChantierAddress(site);
  if (linked) return linked;
  // Un nom de chantier sans adresse connue : on ne l'affiche pas comme adresse.
  const looksLikeAddress = /\d/.test(site) || /,/.test(site);
  return looksLikeAddress ? site : clientAddr;
}

export function buildDoc(
  dv: {
    num: number;
    objet: string;
    amount: number;
    client: string;
    lines?: SrcLine[];
    addr?: string;
    email?: string;
    phone?: string;
    at?: string;
  },
  cl:
    | { name: string; addr?: string; phone?: string; email?: string }
    | undefined,
  tvDef: number,
  today: string,
): DDoc {
  const all = dv.lines?.length ? dv.lines : [{ l: dv.objet, q: 1, pu: dv.amount }];
  const meta = all.find((x) => x && x.k === "meta")?.m || {};
  const src = all.filter((x) => x && x.k !== "meta");
  const validite =
    Number(meta.validite) > 0 ? Number(meta.validite) : CO.validite || 30;
  const d0 = new Date(today + "T12:00:00");
  const d1 = new Date(d0);
  d1.setDate(d1.getDate() + validite);
  const conditions = (meta.conditions || CO.conditions || DEFAULT_COND).trim();
  const acompte =
    meta.acompte != null && Number.isFinite(Number(meta.acompte))
      ? Number(meta.acompte)
      : (() => {
          const m = conditions.match(/acompte\s+de\s+(\d{1,3}(?:[.,]\d+)?)\s*%/i);
          return m ? Number(m[1].replace(",", ".")) : 30;
        })();
  const client = {
    name: dv.client || cl?.name || "",
    addr: dv.addr || cl?.addr,
    phone: dv.phone || cl?.phone,
    email: dv.email || cl?.email,
  };
  return {
    num: dv.num,
    date: fr(d0),
    valid: fr(d1),
    validite,
    client,
    site: meta.site || client.addr || "Adresse du chantier à préciser",
    objet: dv.objet,
    conditions,
    notes: meta.notes,
    lines: src.map((x) =>
      x.k === "sec"
        ? { l: x.l, q: 0, pu: 0, u: "", tv: 0, k: "sec" }
        : {
            l: x.l,
            q: Number(x.q) || 0,
            pu: Number(x.pu) || 0,
            u:
              x.u ??
              (/main d|heure|pose/i.test(x.l) && x.q % 1
                ? "h"
                : /main d/i.test(x.l)
                  ? "h"
                  : "u"),
            tv: CO.tvaNA ? 0 : (x.tv ?? tvDef),
            ...(x.k ? { k: x.k } : {}),
            ...(x.d ? { d: x.d } : {}),
          },
    ),
    acompte,
  };
}

function resolveDocBilling(d: DDoc): DDocBillingMeta | undefined {
  if (d.billing) return d.billing;
  return undefined;
}

export function billingFromOptions(
  opts: DocumentBillingOptions | undefined,
): DDocBillingMeta | undefined {
  if (!opts) return undefined;
  if (!opts.retenueGarantieEnabled && !opts.autoliquidationTva) return undefined;
  return {
    retenueGarantieEnabled: opts.retenueGarantieEnabled,
    retenueGarantieRatePercent: clampRetenueRatePercent(
      opts.retenueGarantieRatePercent,
    ),
    autoliquidationTva: opts.autoliquidationTva,
  };
}

export function totals(d: DDoc) {
  const situation = d.situation;
  const useSituation = (d.docKind === "situation" || situation) && situation;

  const lines = d.lines.filter((x) => x.k !== "sec");
  const billingPre = resolveDocBilling(d);
  const zeroTva = CO.tvaNA || billingPre?.autoliquidationTva === true;
  /* Mêmes arrondis que le serveur (computeFacture, EN 16931) : ligne au centime, TVA par taux au centime. */
  const calc = computeFacture(
    lines.map((x) => ({ l: "x", q: x.q, pu: x.pu, tv: x.tv })) as FLine[],
    { zeroTva },
  );
  const ht = useSituation ? situation.situationHt : calc.ht;
  const rates = useSituation
    ? []
    : calc.rates.filter((x) => (!CO.tvaNA || x.r > 0) && Math.abs(x.base) > 0.004);
  const brut = useSituation
    ? situation.situationHt
    : r2(lines.filter((x) => x.k !== "rem").reduce((a, x) => a + r2(x.q * x.pu), 0));
  const remise = useSituation
    ? 0
    : r2(-lines.filter((x) => x.k === "rem").reduce((a, x) => a + r2(x.q * x.pu), 0));
  const tva = useSituation ? situation.situationTva : calc.tva;
  const ttc = useSituation ? situation.situationTtc : calc.ttc;

  const billing = resolveDocBilling(d);
  const showAutoliquidation = billing?.autoliquidationTva === true;
  const displayRates = showAutoliquidation ? [] : rates;
  const displayTva = showAutoliquidation ? 0 : tva;
  const retenueRate = billing?.retenueGarantieEnabled
    ? clampRetenueRatePercent(billing.retenueGarantieRatePercent)
    : 0;
  const retenueAmount = billing?.retenueGarantieEnabled
    ? computeRetenueGarantieAmount(ttc, retenueRate)
    : 0;
  const acompte =
    d.acompte > 0 && !useSituation ? acompteTotalsFor(calc.rates, d.acompte, zeroTva).ttc : 0;
  const netAPayer =
    Math.round((ttc - retenueAmount - (d.docKind === "devis" ? acompte : 0)) * 100) /
    100;

  return {
    ht,
    brut,
    remise,
    rates,
    tva,
    ttc,
    acompte,
    situation: useSituation ? situation : undefined,
    billingActive: Boolean(billing),
    showAutoliquidation,
    showRetenue: billing?.retenueGarantieEnabled === true,
    retenueRatePercent: retenueRate,
    retenueAmount,
    displayRates,
    displayTva,
    netAPayer,
  };
}

export const AUTO_LIQUIDATION_DOC_MENTION = AUTO_LIQUIDATION_LEGAL_MENTION;

export const devisGratuitLabel = () =>
  CO.devisGratuit === false ? "Devis payant" : "Devis gratuit";

/** Mentions obligatoires d'une facture / situation / avoir (art. L441-9 C. com., 242 nonies A CGI). */
const FACTURE_MENTIONS = (d: DDoc): [string, string][] => {
  const out: [string, string][] = [];
  const kind = d.docKind ?? "facture";
  if (CO.ins.by || CO.ins.pol)
    out.push([
      "Assurance professionnelle (décennale / RC pro)",
      [CO.ins.by, CO.ins.addr, CO.ins.pol && `Police ${CO.ins.pol}`, CO.ins.zone && `Couverture géographique : ${CO.ins.zone}`]
        .filter(Boolean)
        .join(" · ") + ".",
    ]);
  if (kind === "avoir") {
    out.push([
      "Conditions de paiement",
      d.avoir?.sourceFactureNumber
        ? `Avoir à déduire de la facture ${d.avoir.sourceFactureNumber}.`
        : "Avoir à déduire de votre prochain règlement.",
    ]);
  } else {
    const due = d.valid && d.valid !== "—" ? `Date d'échéance : ${d.valid}.` : "Paiement à réception.";
    out.push([
      "Conditions de paiement",
      `${due} Règlement par virement${CO.iban ? ` (IBAN ${CO.iban}${CO.bic ? `, BIC ${CO.bic}` : ""})` : ""} ou chèque. Pas d'escompte pour paiement anticipé.`,
    ]);
    out.push([
      "Pénalités de retard",
      "En cas de retard de paiement, pénalités au taux de 3 fois le taux d'intérêt légal, exigibles sans rappel, et, pour les professionnels, indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce). Pour un particulier : intérêts au taux légal après mise en demeure.",
    ]);
  }
  if (CO.tvaNA) out.push(["TVA", "TVA non applicable, art. 293 B du CGI."]);
  /* Mention obligatoire quand l'artisan a opté pour la TVA sur les débits (art. 242 nonies A, I-13° de l'annexe II au CGI). */
  else if (CO.tvaDebits) out.push(["TVA", "Option pour le paiement de la taxe d'après les débits."]);
  const red = !CO.tvaNA
    ? [
        ...new Set(
          d.lines
            .filter((x) => x.k !== "sec" && (x.tv === 10 || x.tv === 5.5))
            .map((x) => x.tv),
        ),
      ]
    : [];
  if (red.length)
    out.push([
      "Certification du client (TVA à taux réduit)",
      tvaReduiteFacture(red.includes(5.5)),
    ]);
  if (CO.mediateur)
    out.push([
      "Médiation de la consommation",
      `En cas de litige, le client particulier peut recourir gratuitement au médiateur : ${CO.mediateur} (art. L612-1 du Code de la consommation).`,
    ]);
  return out;
};

export const MENTIONS = (d: DDoc) => {
  if ((d.docKind ?? "devis") !== "devis") return FACTURE_MENTIONS(d);
  const out: [string, string][] = [];
  if (CO.ins.by || CO.ins.pol)
    out.push([
      "Assurance professionnelle (décennale / RC pro)",
      [CO.ins.by, CO.ins.addr, CO.ins.pol && `Police ${CO.ins.pol}`, CO.ins.zone && `Couverture géographique : ${CO.ins.zone}`]
        .filter(Boolean)
        .join(" · ") + ".",
    ]);
  const condRaw = conditionsAvecAcompte(d.conditions, d.acompte);
  const cond = !condRaw ? "" : /[.!]$/.test(condRaw) ? condRaw : `${condRaw}.`;
  const acompteText =
    d.acompte > 0 && !/acompte/i.test(cond)
      ? ` Acompte de ${String(d.acompte).replace(".", ",")} % à la signature.`
      : "";
  out.push([
    "Conditions de paiement",
    `${cond}${acompteText} ${/virement|ch[eè]que|esp[eè]ces|carte/i.test(cond) ? "" : "Règlement par virement ou chèque. "}${/escompte/i.test(cond) ? "" : "Pas d'escompte pour paiement anticipé."}`.replace(/\s+/g, " ").trim(),
  ]);
  out.push([
    "Pénalités de retard",
    "Entre professionnels : pénalités au taux de 3 fois le taux d'intérêt légal, exigibles sans rappel, et indemnité forfaitaire pour frais de recouvrement de 40 € (art. L441-10 et D441-5 du Code de commerce). Pour un particulier : intérêts au taux légal après mise en demeure.",
  ]);
  out.push([
    "Validité",
    `Devis valable ${d.validite} jours, jusqu'au ${d.valid}. ${devisGratuitLabel()}. Les prix sont fermes pour la durée de validité.`,
  ]);
  out.push([
    "Droit de rétractation",
    "Si le client est un particulier et que le devis est signé à distance ou hors établissement, il dispose d'un délai de 14 jours pour se rétracter (art. L221-18 du Code de la consommation). Les travaux ne commencent avant la fin de ce délai qu'à sa demande expresse.",
  ]);
  if (CO.tvaNA) out.push(["TVA", "TVA non applicable, art. 293 B du CGI."]);
  const red = !CO.tvaNA
    ? [
        ...new Set(
          d.lines
            .filter((x) => x.k !== "sec" && (x.tv === 10 || x.tv === 5.5))
            .map((x) => x.tv),
        ),
      ]
    : [];
  if (red.length)
    out.push([
      "Certification du client (TVA à taux réduit)",
      tvaReduiteDevis(red.includes(5.5)),
    ]);
  if (CO.mediateur)
    out.push([
      "Médiation de la consommation",
      `En cas de litige, le client particulier peut recourir gratuitement au médiateur : ${CO.mediateur} (art. L612-1 du Code de la consommation).`,
    ]);
  const dechets = dechetsMentionText(d.travaux?.dechets);
  if (dechets) out.push([DECHETS_MENTION_TITLE, dechets]);
  return out;
};

export const tvaReduiteDevis = (energie: boolean) =>
  `En signant ce devis, le client certifie, en qualité de preneur de la prestation, que les travaux réalisés concernent des locaux à usage d'habitation achevés depuis plus de deux ans, qu'ils n'auront pas pour effet, sur une période de deux ans au plus, de concourir à la production d'un immeuble neuf au sens du 2° du 2 du I de l'article 257 du CGI, ni d'entraîner une augmentation de la surface de plancher des locaux existants supérieure à 10 %${energie ? " et, pour les postes à 5,5 %, qu'ils ont la nature de travaux de rénovation énergétique (art. 278-0 bis A du CGI)" : ""} (art. 279-0 bis du CGI).`;

export const tvaReduiteFacture = (energie: boolean) =>
  `Par le règlement de la présente facture, le client certifie, en qualité de preneur de la prestation, que les travaux réalisés concernent des locaux à usage d'habitation achevés depuis plus de deux ans, qu'ils n'ont pas eu pour effet, sur une période de deux ans au plus, de concourir à la production d'un immeuble neuf au sens du 2° du 2 du I de l'article 257 du CGI, ni d'entraîner une augmentation de la surface de plancher des locaux existants supérieure à 10 %${energie ? " et, pour les postes à 5,5 %, qu'ils ont la nature de travaux de rénovation énergétique" : ""}.`;

/** Convertit un devis démo (store) vers le modèle document PDF / aperçu. */
export function devisDetailToDDoc(d: DevisDetail): DDoc {
  const numMatch = d.number.match(/(\d+)\s*$/);
  const num = numMatch ? Number.parseInt(numMatch[1]!, 10) : 0;
  const form = d.draftForm;
  const billing = billingFromOptions(form?.billingOptions);
  const autoliq = billing?.autoliquidationTva === true;
  const defaultTv =
    autoliq
      ? 0
      : d.totalHt > 0.004
        ? Math.round((d.tva / d.totalHt) * 1000) / 10
        : 20;
  const conditions =
    form?.mentions?.paymentConditions?.trim() || CO.conditions || DEFAULT_COND;
  const acompte =
    form?.acomptePercent ??
    (() => {
      const m = conditions.match(/acompte\s+de\s+(\d{1,3}(?:[.,]\d+)?)\s*%/i);
      return m ? Number(m[1].replace(",", ".")) : 30;
    })();

  const editorLines = form?.editorLines;
  const baseLines: DLine[] = editorLines?.length
    ? editorLines.map((line) => ({
        l: line.designation,
        q: line.quantity,
        pu: line.unitPriceHt,
        u: line.unite || "u",
        tv: autoliq ? 0 : line.tvaRate,
      }))
    : d.lines.map((line) => ({
        l: line.designation,
        q: line.quantity,
        pu: line.unitPriceHt,
        u: "u",
        tv: defaultTv,
      }));
  /* Remise globale du devis : lignes « rem » par taux, comme en base et côté serveur. */
  const lines: DLine[] = [
    ...baseLines,
    ...remiseLinesFor(baseLines, form?.remise),
  ];

  const photos = storedPhotosToDDocPhotos(form?.docPhotos);
  const travaux = cleanTravauxInfo(form?.travaux);

  return {
    num,
    docNumber: d.number,
    docKind: "devis",
    date: d.issuedAt,
    valid: d.validUntil,
    validite: form?.validityDays ?? (CO.validite || 30),
    client: ddocClientFromSnapshot(d.client, d.clientName),
    site: d.chantierName ?? "Adresse du chantier à préciser",
    objet: form?.subject ?? d.subject,
    conditions,
    notes: form?.mentions?.clientNote?.trim() || undefined,
    lines,
    acompte,
    billing,
    ...(travaux ? { travaux } : {}),
    ...(photos?.length ? { photos } : {}),
    ...(form?.currency && normalizeDocCurrency(form.currency) !== "EUR"
      ? { currency: normalizeDocCurrency(form.currency) }
      : {}),
  };
}

/** Convertit une facture (store) vers le modèle document PDF / aperçu. */
export function factureDetailToDDoc(f: FactureDetail): DDoc {
  const numMatch = f.number.match(/(\d+)\s*$/);
  const num = numMatch ? Number.parseInt(numMatch[1]!, 10) : 0;
  const billing = billingFromOptions(f.billingOptions);
  const autoliq = billing?.autoliquidationTva === true;
  const fallbackTv = f.fallbackTvaRate ?? 20;
  const clientBlock = ddocClientFromSnapshot(f.client, f.clientName);
  const form = f.draftForm;
  const photos = storedPhotosToDDocPhotos(form?.docPhotos);
  const site = f.adresseChantier?.trim() || f.chantierName || "—";
  const notes = form?.mentions?.clientNote?.trim() || undefined;
  const conditions =
    form?.mentions?.paymentConditions?.trim() || CO.conditions || DEFAULT_COND;
  const nature = f.nature ?? form?.nature ?? "services";
  const cur =
    f.currency && f.currency !== "EUR"
      ? {
          currency: f.currency,
          ...(f.fxEmission && f.fxEmission.currency === f.currency
            ? { fxTva: { rate: f.fxEmission.rate, date: f.fxEmission.date, tvaEur: f.fxEmission.tvaEur } }
            : {}),
        }
      : {};

  /* Lignes avec leur vrai taux et leur unité, sections comprises, puis la remise globale par taux. */
  const sectionTitles = new Map((form?.sections ?? []).map((s) => [s.id, s.title?.trim() ?? ""]));
  const editor = form?.editorLines;
  const baseLines: DLine[] = [];
  if (editor?.length) {
    let lastSection: string | null = null;
    for (const line of editor) {
      const title = sectionTitles.get(line.sectionId) ?? "";
      if (line.sectionId !== lastSection) {
        lastSection = line.sectionId;
        if (title) baseLines.push({ l: title, q: 0, pu: 0, u: "", tv: 0, k: "sec" });
      }
      baseLines.push({
        l: line.designation,
        q: line.quantity,
        pu: line.unitPriceHt,
        u: line.unite || "u",
        tv: autoliq ? 0 : line.tvaRate,
      });
    }
  } else {
    for (const line of f.lines) {
      baseLines.push({
        l: line.designation,
        q: line.quantity,
        pu: line.unitPriceHt,
        u: line.unite || "u",
        tv: autoliq ? 0 : (line.tvaRate ?? fallbackTv),
      });
    }
  }
  const calcLines = baseLines.filter((x) => x.k !== "sec");
  const lines: DLine[] = [...baseLines, ...remiseLinesFor(calcLines, form?.remise)];

  if (f.factureType === "avoir") {
    return {
      num,
      docNumber: f.number,
      docKind: "avoir",
      date: f.issuedAt,
      valid: f.dueAt,
      validite: 0,
      client: clientBlock,
      site,
      objet: form?.subject?.trim() || "Avoir",
      conditions,
      notes: notes ?? (f.avoir?.motif ? `Motif : ${f.avoir.motif}` : undefined),
      lines,
      acompte: 0,
      avoir: { sourceFactureNumber: f.avoir?.sourceFactureNumber || "—" },
      billing,
      nature,
      ...cur,
      ...(photos?.length ? { photos } : {}),
    };
  }

  if (f.factureType === "situation" && f.situation) {
    const sit = f.situation;
    return {
      num,
      docNumber: f.number,
      docKind: "situation",
      date: f.issuedAt,
      valid: f.dueAt,
      validite: 0,
      client: clientBlock,
      site,
      objet: f.typeLabel,
      conditions,
      notes,
      lines: sit.lines.map((line) => ({
        l: line.designation,
        q: 1,
        pu: line.lineHt,
        u: "u",
        tv: autoliq ? 0 : line.tvaRate,
        d: `Avancement cumulé ${line.cumulativePercent} %`,
      })),
      acompte: 0,
      situation: {
        situationNumber: sit.situationNumber,
        lines: sit.lines.map((line) => ({
          designation: line.designation,
          lineHt: line.lineHt,
          cumulativePercent: line.cumulativePercent,
        })),
        cumulativeHt: sit.cumulativeHt,
        alreadyInvoicedHt: sit.alreadyInvoicedHt,
        situationHt: sit.situationHt,
        situationTva: sit.situationTva,
        situationTtc: sit.situationTtc,
      },
      billing,
      nature,
      ...cur,
      ...(photos?.length ? { photos } : {}),
    };
  }

  return {
    num,
    docNumber: f.number,
    docKind: "facture",
    date: f.issuedAt,
    valid: f.dueAt,
    validite: 0,
    client: clientBlock,
    site,
    objet: form?.subject?.trim() || f.lines[0]?.designation || f.typeLabel,
    conditions,
    notes,
    lines,
    acompte: 0,
    billing,
    nature,
    ...cur,
    ...(photos?.length ? { photos } : {}),
  };
}
