import { peekNextDocumentNumber } from "../../lib/numerotation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DevisPaper } from "./DevisPaper";
import {
  CO,
  billingFromOptions,
  ddocClientFromSnapshot,
  factureDetailToDDoc,
  setCO,
  type DDoc,
  type DLine,
} from "../../lib/devisDoc";
import { loadMakePdf } from "../../lib/loadDevisPdf";
import { remiseLinesFor } from "../../lib/docCalc";
import {
  ensureDocumentCoFromArtisans,
  readFacturationSettingsFromStorage,
} from "../../store/facturationSettings";
import { UNIT_LABEL, type ArticleUnite } from "../../store/prix";
import type { DevisClientSnapshot, DocumentBillingOptions } from "../../store/devis";
import { getFactureDetail } from "../../store/factures";
import { PushPage } from "../StablePushPage";
import { Share } from "lucide-react";
import { cleanTravauxInfo, type DevisTravauxInfo, type FactureNature } from "../../lib/conformite";
import { fmtDate } from "../../lib/intlCache";
import { normalizeDocCurrency } from "../../lib/currency";

export type ApercuDocType = "devis" | "facture";

export type DocPhoto = {
  id: string;
  dataUrl: string;
  caption: string;
  w: number;
  h: number;
};

export type ApercuPaymentForm = {
  delayId: "reception" | "15" | "30" | "45" | "45fm" | "60";
  means: {
    virement: boolean;
    cheque: boolean;
    especes: boolean;
    carte: boolean;
  };
  earlyDiscount: boolean;
};

export type ApercuLineSection = { id: string; title: string };

export type ApercuLine = {
  id: string;
  sectionId: string;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tva: number;
  unite: ArticleUnite;
};

export type ApercuTotals = {
  totalHtBrut: number;
  remiseAmount: number;
  totalHtNet: number;
  tvaByRate: Partial<Record<"20" | "10" | "5.5", number>>;
  totalTtc: number;
  acompteAmount: number;
  netAPayer: number;
};

export type ApercuDocProps = {
  type: ApercuDocType;
  clientName: string;
  clientSnapshot?: DevisClientSnapshot | null;
  chantierName: string | null;
  chantierAddress: string | null;
  subject: string;
  validityDays: number;
  dueIso: string;
  factureKindLabel: string;
  sections: ApercuLineSection[];
  lines: ApercuLine[];
  remise: { mode: "percent" | "euro"; value: number };
  acomptePercent: number;
  totals: ApercuTotals;
  paymentForm: ApercuPaymentForm;
  secondaryMentions: string;
  clientNote: string;
  showBonPourAccord: boolean;
  photos: DocPhoto[];
  /** Autoliquidation / retenue de garantie : mêmes totaux et mentions que le PDF envoyé. */
  billing?: DocumentBillingOptions;
  /** Devis : début prévu, durée estimée et déchets de chantier (loi AGEC). */
  travaux?: DevisTravauxInfo;
  /** Facture : nature de l'opération. */
  nature?: FactureNature;
  /** AD-110 · Monnaie du document (absente = euro). */
  currency?: string;
  onRegisterShare?: (share: (() => void) | null) => void;
};

const DEFAULT_SECTION_ID = "sec-default";

const DELAY_PHRASE: Record<ApercuPaymentForm["delayId"], string> = {
  reception: "Paiement à réception.",
  "15": "Paiement à 15 jours.",
  "30": "Paiement à 30 jours.",
  "45": "Paiement à 45 jours.",
  "45fm": "Paiement à 45 jours fin de mois.",
  "60": "Paiement à 60 jours.",
};

function frDate(d: Date): string {
  return fmtDate(d, "fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function syncCompanyFromSettings() {
  const s = readFacturationSettingsFromStorage();
  const e = s.entreprise;
  /* Champs « entreprise » uniquement : la couleur du modèle, l'assurance, la TVA, le CP / ville… restent
     ceux de la ligne artisans (voir ensureDocumentCoFromArtisans). */
  setCO({
    entreprise_nom: e.raisonSociale,
    entreprise_forme: e.formeJuridique,
    entreprise_capital: e.capital,
    entreprise_adresse: e.adresse,
    entreprise_telephone: e.telephone,
    entreprise_email: e.email,
    entreprise_siret: e.siret,
    entreprise_tva: e.tvaIntra,
    entreprise_rcs_rm: e.rcsRm,
    iban: e.iban,
    bic: e.bic,
  });
  if (e.logoDataUrl) {
    CO.logo = e.logoDataUrl;
    CO.logoPath = "facturation-settings";
  }
}

function formatFullDocNumber(type: ApercuDocType): string {
  const s = readFacturationSettingsFromStorage();
  const bag = type === "devis" ? s.devis : s.factures;
  const prefix = bag.prefix.trim();
  const next = bag.nextNumber.trim();
  // AD-51 · plus de numéro de démo : devis = prochain numéro du compte, facture = attribué à l'émission.
  if (!next) return type === "devis" ? peekNextDocumentNumber("devis") : "Provisoire";
  if (next && (next.includes("-") || /^\D*\d{4}/.test(next))) return next;
  if (!prefix) return next;
  if (!next) return prefix;
  if (prefix.endsWith("-")) return `${prefix}${next}`;
  return `${prefix}-${next}`;
}

function docNumForPaper(type: ApercuDocType): DDoc["num"] {
  return formatFullDocNumber(type) as unknown as DDoc["num"];
}

/** Champs bruts transmis à DevisPaper (sans phrases complètes en double). */
function buildMinimalPaymentConditions(
  form: ApercuPaymentForm,
  acomptePercent: number,
  type: ApercuDocType,
): string {
  const delay = DELAY_PHRASE[form.delayId] ?? DELAY_PHRASE["30"];

  const means = [
    form.means.virement && "virement",
    form.means.cheque && "chèque",
    form.means.especes && "espèces",
    form.means.carte && "carte bancaire",
  ].filter(Boolean) as string[];
  // « Paiement à 30 jours. » + « par virement ou chèque. » → « Paiement à 30 jours par virement ou chèque. »
  const meansText =
    means.length > 1 ? `${means.slice(0, -1).join(", ")} ou ${means[means.length - 1]}` : means[0] ?? "";
  const chunks: string[] = [
    meansText ? `${delay.replace(/\.\s*$/, "")} par ${meansText}.` : delay,
  ];

  if (form.earlyDiscount) {
    chunks.push("Escompte pour paiement anticipé selon accord.");
  }

  let cond = chunks.join(" ").trim();
  if (type === "devis" && acomptePercent <= 0 && !/acompte/i.test(cond)) {
    cond = `${cond} Pas d'acompte demandé.`.trim();
  }
  return cond;
}

export function buildDDocFromProps(props: ApercuDocProps): DDoc {
  const today = new Date();
  const issued = frDate(today);

  let validUntil: string;
  let validite: number;
  if (props.type === "devis") {
    validite = props.validityDays;
    const end = new Date(today);
    end.setDate(end.getDate() + validite);
    validUntil = frDate(end);
  } else {
    validite = 0;
    validUntil = frDate(new Date(`${props.dueIso}T12:00:00`));
  }

  const hasChantier = Boolean(
    props.chantierName?.trim() || props.chantierAddress?.trim(),
  );
  const site = hasChantier
    ? props.chantierName && props.chantierAddress
      ? `${props.chantierName} — ${props.chantierAddress}`
      : (props.chantierAddress ?? props.chantierName ?? "").trim()
    : props.clientName.trim();

  const conditions = buildMinimalPaymentConditions(
    props.paymentForm,
    props.acomptePercent,
    props.type,
  );
  CO.conditions = conditions;

  const sectionList = props.sections.filter(
    (s) => s.id === DEFAULT_SECTION_ID || s.title.trim().length > 0,
  );
  const ordered =
    sectionList.length > 0
      ? sectionList
      : [{ id: DEFAULT_SECTION_ID, title: "" as const }];

  const dLines: DLine[] = [];

  for (const section of ordered) {
    const secLines = props.lines.filter((l) => l.sectionId === section.id);
    if (secLines.length === 0) continue;
    if (section.title.trim()) {
      dLines.push({
        l: section.title.trim(),
        q: 0,
        pu: 0,
        u: "",
        tv: 0,
        k: "sec",
      });
    }
    for (const line of secLines) {
      dLines.push({
        l: line.designation,
        q: line.quantity,
        pu: line.unitPriceHt,
        u: UNIT_LABEL[line.unite],
        tv: line.tva,
      });
    }
  }

  /* Remise globale : une ligne par taux de TVA (jamais le % de remise comme taux), comme en base et dans le PDF. */
  for (const rem of remiseLinesFor(
    props.lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tva })),
    props.remise,
  )) {
    dLines.push({ ...rem });
  }

  const notesParts = [
    props.secondaryMentions.trim(),
    props.clientNote.trim(),
    props.type === "facture" && props.factureKindLabel
      ? `Type de facture : ${props.factureKindLabel}`
      : "",
    props.type === "facture" ? `Échéance de paiement : ${validUntil}` : "",
  ].filter(Boolean);

  const acompte =
    props.type === "devis" && props.acomptePercent > 0
      ? props.acomptePercent
      : 0;

  const doc: DDoc & { photos?: DocPhoto[] } = {
    num: docNumForPaper(props.type),
    /* Sans docKind, l'aperçu d'une nouvelle facture s'affichait comme un devis (titre et mentions). */
    docKind: props.type === "facture" ? "facture" : "devis",
    date: issued,
    valid: validUntil,
    validite: props.type === "devis" ? validite : 0,
    client: ddocClientFromSnapshot(
      props.clientSnapshot ?? undefined,
      props.clientName,
    ),
    site,
    objet: props.subject.trim() || "—",
    lines: dLines.length > 0 ? dLines : [{ l: "—", q: 0, pu: 0, u: "", tv: 0 }],
    acompte,
    conditions,
    notes: notesParts.length > 0 ? notesParts.join("\n\n") : undefined,
  };
  if (props.photos.length > 0) {
    doc.photos = props.photos;
  }
  if (props.currency && props.currency !== "EUR") {
    doc.currency = normalizeDocCurrency(props.currency);
  }
  if (props.type === "devis") {
    const travaux = cleanTravauxInfo(props.travaux);
    if (travaux) doc.travaux = travaux;
  } else {
    doc.nature = props.nature ?? "services";
  }
  const billing = billingFromOptions(props.billing);
  if (billing) {
    doc.billing = billing;
    if (billing.autoliquidationTva) doc.lines = doc.lines.map((x) => (x.k === "sec" ? x : { ...x, tv: 0 }));
  }
  return doc as DDoc;
}

export function ApercuDoc(props: ApercuDocProps) {
  const [coReady, setCoReady] = useState(false);

  useEffect(() => {
    let alive = true;
    setCoReady(false);
    syncCompanyFromSettings();
    void ensureDocumentCoFromArtisans().then(() => {
      if (!alive) return;
      window.dispatchEvent(new Event("akno-logo"));
      window.dispatchEvent(new Event("akno-co-sync"));
      setCoReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const doc = useMemo(() => buildDDocFromProps(props), [props]);

  const fileName = useMemo(() => {
    const base =
      formatFullDocNumber(props.type).replace(/\s+/g, "") || "document";
    return `${base}.pdf`;
  }, [props.type]);

  const sharePdf = useCallback(async () => {
    const makePdf = await loadMakePdf();
    const pdf = makePdf(doc);
    const blob = pdf.output("blob");
    const file = new File([blob], fileName, { type: "application/pdf" });

    try {
      if (
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({ files: [file], title: fileName });
        return;
      }
    } catch {
      /* téléchargement de secours */
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  }, [doc, fileName]);

  const { onRegisterShare } = props;
  useEffect(() => {
    if (!onRegisterShare) return;
    const run = () => {
      void sharePdf();
    };
    onRegisterShare(run);
    return () => onRegisterShare(null);
  }, [onRegisterShare, sharePdf]);

  const shellStyle = {
    flex: 1,
    minHeight: 0,
    overflowY: "auto" as const,
    WebkitOverflowScrolling: "touch" as const,
    overscrollBehavior: "contain" as const,
    touchAction: "pan-y" as const,
    background: "#e8e8ed",
    padding: "16px",
    paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)",
    boxSizing: "border-box" as const,
  };

  if (!coReady) {
    return <div style={shellStyle} aria-busy="true" aria-label="Préparation de l'aperçu" />;
  }

  return (
    <div style={shellStyle}>
      <DevisPaper d={doc} />
    </div>
  );
}

const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";

export type FactureApercuFromDetailProps = {
  factureId: string;
  open: boolean;
  onClose: () => void;
};

export function FactureApercuFromDetail({
  factureId,
  open,
  onClose,
}: FactureApercuFromDetailProps) {
  const detail = getFactureDetail(factureId);
  const doc = useMemo(
    () => (detail ? factureDetailToDDoc(detail) : null),
    [factureId, detail],
  );
  const fileName = detail?.number
    ? `${detail.number.replace(/\s+/g, "")}.pdf`
    : "facture.pdf";

  const sharePdf = async () => {
    if (!doc) return;
    const makePdf = await loadMakePdf();
    const pdf = makePdf(doc);
    const blob = pdf.output("blob");
    const file = new File([blob], fileName, { type: "application/pdf" });

    try {
      if (
        typeof navigator.share === "function" &&
        (!navigator.canShare || navigator.canShare({ files: [file] }))
      ) {
        await navigator.share({ files: [file], title: fileName });
        return;
      }
    } catch {
      /* fallback download */
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PushPage open={open} onClose={onClose} title="" transparentHeader>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
          height: "100%",
          background: "#e8e8ed",
          position: "relative",
        }}
      >
        <header
          style={{
            position: "absolute",
            insetInline: 0,
            top: 0,
            zIndex: 10,
            paddingTop: NAV_TOP,
            paddingInline: 8,
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "flex-end",
              height: 44,
              pointerEvents: "auto",
            }}
          >
            <button
              type="button"
              onClick={() => void sharePdf()}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                margin: 0,
                padding: "8px 14px",
                border: "none",
                borderRadius: 999,
                background: "#007aff",
                color: "#fff",
                fontSize: 15,
                fontWeight: 600,
                cursor: "pointer",
                WebkitTapHighlightColor: "transparent",
              }}
            >
              <Share size={17} strokeWidth={2.2} aria-hidden />
              Partager
            </button>
          </div>
        </header>

        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: "auto",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain",
            touchAction: "pan-y",
            padding: `calc(${NAV_TOP} + 52px) 16px calc(env(safe-area-inset-bottom, 0px) + 16px)`,
            boxSizing: "border-box",
          }}
        >
          {doc ? (
            <DevisPaper d={doc} />
          ) : (
            <p style={{ textAlign: "center", color: "#8e8e93", padding: 24 }}>
              Facture introuvable
            </p>
          )}
        </div>
      </div>
    </PushPage>
  );
}