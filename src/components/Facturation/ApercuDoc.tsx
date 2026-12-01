import { useCallback, useEffect, useMemo } from "react";
import { Share } from "lucide-react";
import { DevisPaper } from "./DevisPaper";
import {
  CO,
  setCO,
  type DDoc,
  type DLine,
} from "../../lib/devisDoc";
import { makePdf } from "../../lib/devisPdf";
import { readFacturationSettingsFromStorage } from "../../store/facturationSettings";
import { UNIT_LABEL, type ArticleUnite } from "../../store/prix";

export type ApercuDocType = "devis" | "facture";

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
  paymentConditions: string;
  secondaryMentions: string;
  clientNote: string;
  showBonPourAccord: boolean;
};

const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const DEFAULT_SECTION_ID = "sec-default";

function frDate(d: Date): string {
  return d.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function syncCompanyFromSettings() {
  const s = readFacturationSettingsFromStorage();
  const e = s.entreprise;
  setCO({
    entreprise_nom: e.raisonSociale,
    entreprise_forme: e.formeJuridique,
    entreprise_capital: e.capital,
    entreprise_adresse: e.adresse,
    entreprise_cp_ville: "",
    entreprise_telephone: e.telephone,
    entreprise_email: e.email,
    entreprise_siret: e.siret,
    entreprise_tva: e.tvaIntra,
    entreprise_rcs_rm: e.rcsRm,
    iban: e.iban,
    bic: e.bic,
    assurance_nom: s.assurance.assureur,
    assurance_numero: s.assurance.numeroContrat,
    assurance_zone: s.assurance.zoneCouverte,
    devis_validite_jours: s.devis.validityDays,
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
  if (!prefix && !next) return "Provisoire";
  if (next && (next.includes("-") || /^\D*\d{4}/.test(next))) return next;
  if (!prefix) return next;
  if (!next) return prefix;
  if (prefix.endsWith("-")) return `${prefix}${next}`;
  return `${prefix}-${next}`;
}

/** Numéro affiché tel quel dans DevisPaper (champ typé number côté DDoc). */
function docNumForPaper(type: ApercuDocType): DDoc["num"] {
  return formatFullDocNumber(type) as unknown as DDoc["num"];
}

function stripPaymentMeansSentence(text: string): string {
  return text
    .replace(/\s*Moyens de paiement acceptés\s*:\s*[^.]+\.\s*/gi, " ")
    .replace(/\s*Règlement par[^.]+\.\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function paymentConditionsForPaper(
  raw: string,
  acomptePercent: number,
  type: ApercuDocType,
): string {
  let cond = stripPaymentMeansSentence(raw);
  if (type === "devis" && acomptePercent <= 0 && !/acompte/i.test(cond)) {
    cond = cond ? `${cond} Pas d'acompte demandé.` : "Pas d'acompte demandé.";
  }
  return cond;
}

function buildDDocFromProps(props: ApercuDocProps): DDoc {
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

  const conditions = paymentConditionsForPaper(
    props.paymentConditions,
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

  if (props.totals.remiseAmount > 0.004) {
    dLines.push({
      l:
        props.remise.mode === "percent"
          ? `Remise (${String(props.remise.value).replace(".", ",")} %)`
          : "Remise",
      q: 1,
      pu: -props.totals.remiseAmount,
      u: "",
      tv: props.remise.mode === "percent" ? props.remise.value : 0,
      k: "rem",
    });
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

  return {
    num: docNumForPaper(props.type),
    date: issued,
    valid: validUntil,
    validite: props.type === "devis" ? validite : 0,
    client: { name: props.clientName },
    site,
    objet: props.subject.trim() || "—",
    lines: dLines.length > 0 ? dLines : [{ l: "—", q: 0, pu: 0, u: "", tv: 0 }],
    acompte,
    conditions,
    notes: notesParts.length > 0 ? notesParts.join("\n\n") : undefined,
  };
}

export function ApercuDoc(props: ApercuDocProps) {
  useEffect(() => {
    syncCompanyFromSettings();
  }, []);

  const doc = useMemo(() => buildDDocFromProps(props), [props]);

  const fileName = useMemo(() => {
    const base =
      formatFullDocNumber(props.type).replace(/\s+/g, "") || "document";
    return `${base}.pdf`;
  }, [props.type]);

  const sharePdf = useCallback(async () => {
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

  return (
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
          padding: `16px 16px calc(env(safe-area-inset-bottom, 0px) + 16px)`,
          paddingTop: 52,
          boxSizing: "border-box",
        }}
      >
        <DevisPaper d={doc} />
      </div>
    </div>
  );
}