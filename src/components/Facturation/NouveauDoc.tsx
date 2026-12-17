import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  DEFAULT_DOC_CURRENCY,
  DOC_CURRENCIES,
  DOC_CURRENCY_LABEL,
  DOC_CURRENCY_SHORT,
  docCurrencySymbol,
  formatDocMoney,
  normalizeDocCurrency,
  withDocCurrency,
  type DocCurrency,
} from "../../lib/currency";
import { loadFxRates, peekFxRates, toEuro, type FxRates } from "../../lib/fx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  MOTION_APPEAR_OFFSET_Y,
  MOTION_SPRING_SOFT,
  MOTION_SPRING_STANDARD,
  motionAppearEntering,
  motionPopoverPhase,
  motionPushPanelPhase,
  motionPushUnderTarget,
  motionTransitionStandard,
} from "../../lib/motion";
import {
  AlignLeft,
  ChevronRight,
  ChevronsUpDown,
  Library,
  Minus,
  Plus,
  Search,
  SquarePen,
  X,
} from "lucide-react";
import ChevronLeftIcon from "../PushPage/chevron.left.svg?react";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { clientFromRow } from "../ClientFiche/demo";
import { hapticTap } from "../ClientFiche/haptics";
import { formatPhonePairs } from "../ClientFiche/phone";
import { NewClient, type NewClientDraft } from "../NewClient/NewClient";
import { SuccessHud } from "../SuccessHud";
import { EnvoiSuccessView } from "../EnvoiSheet";
import { ApercuDoc, type ApercuPaymentForm, type DocPhoto } from "./ApercuDoc";
import {
  addDevisDraftPersisted,
  updateDevisDraftPersisted,
  AUTO_LIQUIDATION_LEGAL_MENTION,
  clampRetenueRatePercent,
  clientSnapshotForName,
  defaultBillingOptions,
  formatClientSnapshotAddress,
  getClientSnapshotByContactId,
  getDevisDetail,
  getDevisNouveauDocSeed,
  readMentionsDefaults,
  registerUserClientProfile,
  saveClientPro,
  resolveContactIdByName,
  type DevisClientSnapshot,
  type DocumentBillingOptions,
  type DevisDraftLineInput,
  type DevisDraftMentions,
  type DevisDraftTotalsInput,
  type DevisEditorSnapshot,
  type DevisLineSectionInput,
  type DevisNouveauDocSeed,
  type DevisRemiseMode,
  listAllContactRows,
  refreshContactRowsFromSupabase,
  listDevisNumbers,
} from "../../store/devis";
import {
  addFactureDraft,
  updateFactureFromDraft,
  getFactureNouveauDocSeed,
  listFactureNumbers,
  type FactureDocKind,
  type FactureDraftLineInput,
  type FactureDraftMentions,
  type FactureDraftTotalsInput,
  type FactureEditorSnapshot,
  type FactureLineSectionInput,
  type FactureNouveauDocSeed,
  type FactureRemiseMode,
} from "../../store/factures";
import { seedNumerotationFromExisting } from "../../lib/numerotation";
import {
  DECHETS_PRESETS,
  FACTURE_NATURE_OPTIONS,
  emptyDechets,
  factureNatureShortLabel,
  formatDebutTravaux,
  hasDechetsInfo,
  isDechetsComplete,
  readDechetsDefaults,
  writeDechetsDefaults,
  type DevisDechetsInfo,
  type FactureNature,
} from "../../lib/conformite";
import { loadDevisCreationDefaults } from "../../store/facturationSettings";
import { setTopColor } from "../../lib/statusBarColor";
import { acompteTotalsFor, docTotals, r2 } from "../../lib/docCalc";
import {
  NOUVEAU_DOC_FOCUS_DELAY_MS,
  NOUVEAU_DOC_KEYBOARD_SCROLL,
  NouveauDocKeyboardHeightContext,
  nouveauDocKeyboardScrollStyle,
  onNouveauDocFieldFocusCapture,
  scrollFieldInNouveauDocContainer,
  useKeyboardInset,
  useNouveauDocKeyboardHeight,
} from "../../hooks/useKeyboardInset";
import type { Chantier } from "../../store/chantiers";
import {
  addFreeLineArticleToCatalog,
  CATEGORIE_LABEL,
  CATEGORIE_ORDER,
  findArticleByNom,
  formatPrixHt,
  readPrixCatalog,
  UNIT_LABEL,
  type ArticlePrix,
  type ArticleTva,
  type ArticleUnite,
} from "../../store/prix";
import { collator, numberFormatter } from "../../lib/intlCache";

const CHANTIER_STORAGE = "akno-chantiers";
const DEFAULT_SECTION_ID = "sec-default";

const FACTURE_KIND_OPTIONS: { id: FactureDocKind; label: string }[] = [
  { id: "acompte", label: "Acompte" },
  { id: "situation", label: "Situation" },
  { id: "solde", label: "Solde" },
  { id: "simple", label: "Facture simple" },
];

const VALIDITY_OPTIONS = [15, 30, 45, 60, 90] as const;
const ACOMPTE_OPTIONS = [0, 30, 40, 50] as const;
const TVA_OPTIONS: ArticleTva[] = [20, 10, 5.5];
const UNIT_OPTIONS = Object.keys(UNIT_LABEL) as ArticleUnite[];

type DocType = "devis" | "facture";

type LineSection = { id: string; title: string };

type LineTva = ArticleTva | 0;

const LINE_EDITOR_UNIT_ORDER: ArticleUnite[] = [
  "u",
  "m²",
  "ml",
  "h",
  "forfait",
];
const LINE_EDITOR_TVA_OPTIONS: LineTva[] = [20, 10, 5.5, 0];

type LocalLine = {
  id: string;
  sectionId: string;
  articleId: string | null;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tva: LineTva;
  unite: ArticleUnite;
};

type RemiseState = { mode: "percent" | "euro"; value: number };

export type NouveauDocMode = "create" | "edit" | "duplicate";

export type NouveauDocLaunch = {
  type: DocType;
  mode?: NouveauDocMode;
  sourceId?: string;
};

export type NouveauDocProps = {
  type: DocType;
  mode?: NouveauDocMode;
  sourceId?: string;
  onClose: () => void;
  /** Appelé après le HUD feuille, juste avant la fermeture animée (création devis). */
  onDevisCreateWillClose?: (id: string) => void;
  onCreated?: (id: string) => void;
  onSaved?: (id: string) => void;
};

function storedLinesToLocal(
  stored: DevisNouveauDocSeed["editorLines"],
): LocalLine[] {
  return stored.map((l) => ({
    id: l.id,
    sectionId: l.sectionId,
    articleId: l.articleId,
    designation: l.designation,
    quantity: l.quantity,
    unitPriceHt: l.unitPriceHt,
    tva: (
      l.tvaRate === 0
        ? 0
        : l.tvaRate === 10 || l.tvaRate === 5.5
          ? l.tvaRate
          : 20
    ) as LineTva,
    unite: (UNIT_OPTIONS.includes(l.unite as ArticleUnite)
      ? l.unite
      : "u") as ArticleUnite,
  }));
}

function formatMontantFr(amount: number, currency?: string): string {
  return formatDocMoney(amount, currency);
}

/** AD-110 · Monnaie du document en cours d'édition (euro par défaut), lue par les lignes et sous-feuilles. */
const DocCurrencyContext = createContext<DocCurrency>(DEFAULT_DOC_CURRENCY);

function useFormatMontant(): (amount: number) => string {
  const currency = useContext(DocCurrencyContext);
  return useCallback((amount: number) => formatMontantFr(amount, currency), [currency]);
}

function formatFxRate(rate: number): string {
  return numberFormatter("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: rate >= 100 ? 2 : 4,
  }).format(rate);
}

function formatFxDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}` : iso;
}

const DOC_PHOTO_MAX = 12;
const DOC_PHOTO_MAX_EDGE_PX = 1600;
const DOC_PHOTO_JPEG_QUALITY = 0.7;

function newDocPhotoId(): string {
  return `photo-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function compressDocPhoto(file: File): Promise<DocPhoto | null> {
  if (!file.type.startsWith("image/")) return null;
  const original = await readFileAsDataUrl(file);
  try {
    const img = new Image();
    img.src = original;
    await img.decode();
    const scale = Math.min(
      1,
      DOC_PHOTO_MAX_EDGE_PX / Math.max(img.naturalWidth, img.naturalHeight, 1),
    );
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(img, 0, 0, w, h);
      return {
        id: newDocPhotoId(),
        dataUrl: canvas.toDataURL("image/jpeg", DOC_PHOTO_JPEG_QUALITY),
        caption: "",
        w,
        h,
      };
    }
    return {
      id: newDocPhotoId(),
      dataUrl: original,
      caption: "",
      w: img.naturalWidth,
      h: img.naturalHeight,
    };
  } catch {
    return {
      id: newDocPhotoId(),
      dataUrl: original,
      caption: "",
      w: 800,
      h: 600,
    };
  }
}

function lineHt(line: LocalLine): number {
  return line.quantity * line.unitPriceHt;
}

function dueIsoInDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function defaultDueIso(): string {
  return dueIsoInDays(30);
}

function readChantiersForPicker(): Chantier[] {
  try {
    const raw = localStorage.getItem(CHANTIER_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Chantier[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* démo */
  }
  return [];
}

function newSectionId(): string {
  return `sec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function newLineId(): string {
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function computeTotals(
  lines: LocalLine[],
  remise: RemiseState,
  acomptePercent: number,
  includeAcompte: boolean,
  billingOptions?: DocumentBillingOptions,
): {
  totalHtBrut: number;
  remiseAmount: number;
  totalHtNet: number;
  tvaByRate: Partial<Record<"20" | "10" | "5.5", number>>;
  totalTva: number;
  totalTtc: number;
  acompteAmount: number;
  retenueGarantieAmount: number;
  netAPayer: number;
} {
  /* Même calcul que la base et le PDF (docCalc) : lignes et TVA au centime, remise ventilée par taux. */
  const zeroTva = billingOptions?.autoliquidationTva === true;
  const t = docTotals(
    lines.map((l) => ({ q: l.quantity, pu: l.unitPriceHt, tv: l.tva })),
    { remise, zeroTva },
  );
  const tvaByRate: Partial<Record<"20" | "10" | "5.5", number>> = {};
  if (!zeroTva) {
    for (const rate of t.rates) {
      if (rate.r === 0) continue;
      const key = String(rate.r) as "20" | "10" | "5.5";
      tvaByRate[key] = rate.tva;
    }
  }
  const totalTtc = t.ttc;
  /* Acompte par taux de TVA, comme la facture d'acompte qui sera créée. */
  const acompteAmount = includeAcompte ? acompteTotalsFor(t.rates, acomptePercent, zeroTva).ttc : 0;
  const retenueGarantieAmount = billingOptions?.retenueGarantieEnabled
    ? r2((totalTtc * clampRetenueRatePercent(billingOptions.retenueGarantieRatePercent)) / 100)
    : 0;
  const afterRetenue = r2(totalTtc - retenueGarantieAmount);
  const netAPayer = includeAcompte ? afterRetenue - acompteAmount : afterRetenue;

  return {
    totalHtBrut: t.brut,
    remiseAmount: t.remise,
    totalHtNet: t.ht,
    tvaByRate,
    totalTva: t.tva,
    totalTtc,
    acompteAmount,
    retenueGarantieAmount,
    netAPayer: Math.round(netAPayer * 100) / 100,
  };
}

function tvaLabel(rate: "20" | "10" | "5.5"): string {
  return rate === "5.5" ? "5,5 %" : `${rate} %`;
}

const STYLES = `
.modal-sheet:has(> .modal-sheet-content > .nouveau-doc) .modal-sheet-close,
.modal-sheet:has(> .modal-sheet-content > .nouveau-doc-subsheet--nav) .modal-sheet-close {
  display: none !important;
  pointer-events: none;
}

.nouveau-doc-subsheet {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100%;
  height: 100%;
  color: #000;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc-subsheet--plain {
  background: #f2f2f7;
}

/* Facturation · la feuille (.modal-sheet, overflow hidden mais défilable par script :
   focus d'un champ, scrollIntoView du clavier natif) ne doit jamais défiler elle-même,
   sinon la poignée et « Annuler / titre / Créer » remontent et sont coupés en haut. */
.modal-sheet:has(.nouveau-doc),
.modal-sheet:has(.nouveau-doc-subsheet) {
  overflow: clip;
}

/* Sélecteur Clients (poussé dans Nouveau devis) : un seul blanc du haut de la feuille
   (poignée comprise) jusqu'à la liste, comme dans Nouveau chantier. */
.modal-sheet:has(.nouveau-doc .nouveau-doc__nav--push-clients) {
  background: #fff;
}
.modal-sheet:has(.nouveau-doc .nouveau-doc__nav--push-clients)::after {
  background: #fff;
}
.modal-sheet:has(.nouveau-doc .nouveau-doc__nav--push-clients) .modal-sheet-grabber,
.modal-sheet:has(.nouveau-doc .nouveau-doc__nav--push-clients) .modal-sheet-header {
  background: #fff !important;
}

.nouveau-doc__stack {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.nouveau-doc__stack-root {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

.nouveau-doc__stack-root--under {
  pointer-events: none;
}

.nouveau-doc__push-panel {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding-top: 44px;
  box-sizing: border-box;
  background: #f2f2f7;
}

.nouveau-doc__push-panel--clients {
  background: #fff;
}

.nouveau-doc__push-panel--new-client {
  padding-top: 0;
}

.nouveau-doc__push-panel--new-client .new-client {
  flex: 1;
  min-height: 0;
  height: auto;
  padding-top: calc(44px + 12px);
}

.nouveau-doc__nav--push {
  top: 0;
  right: 0;
  left: 0;
  background: #f2f2f7;
}

.nouveau-doc__nav--push-clients {
  background: #fff;
}

.nouveau-doc__scroll--in-push {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 20px 16px 16px;
  background: #f2f2f7;
  transition: none;
}

.nouveau-doc__scroll--line-push {
  padding-top: 16px;
}

.nouveau-doc__line-designation {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  max-height: calc(1.25em * 3 + 22px);
  margin: 0;
  padding: 11px 16px;
  border: none;
  outline: none;
  resize: none;
  overflow: hidden;
  background: transparent;
  font: inherit;
  font-size: 17px;
  line-height: 1.25;
  color: #000;
}

.nouveau-doc__line-designation::placeholder {
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc__line-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 0 16px;
  border: none;
  background: #fff;
  text-align: left;
  font: inherit;
  cursor: pointer;
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__line-row--static {
  cursor: default;
}

.nouveau-doc__line-row:active:not(.nouveau-doc__line-row--static) {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__line-row-label {
  flex: 1;
  min-width: 0;
  font-size: 17px;
  color: #000;
}

.nouveau-doc__line-row-value {
  flex: none;
  font-size: 17px;
  color: #000;
}

.nouveau-doc__line-row-chevron {
  flex: none;
  color: #c7c7cc;
}

.nouveau-doc__line-price-suffix {
  flex: none;
  margin-left: 4px;
  font-size: 17px;
  color: #000;
}

.nouveau-doc__line-price-suffix--placeholder {
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc__qty-stepper {
  display: inline-flex;
  flex: none;
  align-items: stretch;
  width: 94px;
  height: 32px;
  border-radius: 8px;
  overflow: hidden;
  background: #e9e9eb;
}

.nouveau-doc__qty-stepper-btn {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: #007aff;
  font-size: 20px;
  font-weight: 500;
  line-height: 1;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__qty-stepper-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.nouveau-doc__qty-stepper-value {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  font-weight: 500;
  line-height: 32px;
  color: #000;
  text-align: center;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__line-totals-outside {
  margin: 0;
  padding: 8px 16px 0;
  text-align: right;
}

.nouveau-doc__line-total-ht {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.25;
  color: #000;
}

.nouveau-doc__line-total-ttc {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.25;
  color: rgba(60, 60, 67, 0.6);
}

.nouveau-doc__line-pick-menu-veil {
  position: fixed;
  inset: 0;
  z-index: 28100;
  background: transparent;
}

.nouveau-doc__line-pick-menu {
  position: fixed;
  z-index: 28101;
  min-width: 200px;
  max-width: calc(100vw - 24px);
  border-radius: 14px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 0.5px rgba(0, 0, 0, 0.04),
    0 8px 24px rgba(0, 0, 0, 0.16);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
}

.nouveau-doc__line-pick-item {
  display: block;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  border-top: 0.5px solid rgba(60, 60, 67, 0.12);
  background: transparent;
  font: inherit;
  font-size: 17px;
  line-height: 1.2;
  color: #000;
  text-align: left;
  cursor: pointer;
}

.nouveau-doc__line-pick-item:first-child {
  border-top: none;
}

.nouveau-doc__line-pick-item:active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__scroll--in-push .nouveau-doc__settings-group-title {
  margin-right: 0;
  margin-left: 0;
}

.nouveau-doc__nav--push .nouveau-doc__nav-slot--leading {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  min-width: 76px;
  pointer-events: none;
}

.nouveau-doc__nav--push .nouveau-doc__nav-btn--ok,
.nouveau-doc__nav--push .nouveau-doc__nav-btn--share {
  min-width: 76px;
}

.nouveau-doc__nav-back {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  border: 0.5px solid rgba(255, 255, 255, 0.12);
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.24);
  color: #fff;
  outline: none;
  cursor: pointer;
  transform: scale(1);
  transform-origin: center center;
  isolation: isolate;
  contain: paint;
  -webkit-backdrop-filter: blur(24px) saturate(180%);
  backdrop-filter: blur(24px) saturate(180%);
  touch-action: manipulation;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  pointer-events: auto;
  transition: transform 0.45s cubic-bezier(0.32, 0.72, 0, 1);
}

.nouveau-doc__nav-back:focus-visible {
  outline: 2px solid rgba(0, 122, 255, 0.45);
  outline-offset: 2px;
}

.nouveau-doc__nav-back:active {
  transform: scale(1.15);
  transition: transform 0s;
}

.nouveau-doc__nav-back__icon {
  display: block;
  flex: none;
  width: auto;
  height: 20px;
  pointer-events: none;
  opacity: 1;
  transition: opacity 0.25s ease-out;
}

.nouveau-doc__nav-back:active .nouveau-doc__nav-back__icon {
  opacity: 0.4;
  transition: opacity 0s;
}

.nouveau-doc__nav-btn--ok {
  min-width: 52px;
  text-align: right;
  font-weight: 600;
  color: #007aff;
}

/* Sélecteur doublé : la règle .nouveau-doc__nav-btn (plus bas) remettait le poids à 400. */
.nouveau-doc__nav-btn.nouveau-doc__nav-btn--ok {
  font-weight: 700;
  color: #007aff;
}

.nouveau-doc__nav-btn.nouveau-doc__nav-btn--ok:disabled {
  color: #c7c7cc;
  font-weight: 600;
  cursor: default;
}

.nouveau-doc__nav-btn--share {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 44px;
  padding: 0 8px;
  color: #007aff;
  background: transparent;
}

.nouveau-doc__nav-share-icon {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}

.nouveau-doc {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100%;
  height: 100%;
  color: #000;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__create-hud {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.nouveau-doc__nav {
  position: absolute;
  top: -44px;
  right: 8px;
  left: 8px;
  z-index: 3;
  display: flex;
  align-items: center;
  height: 44px;
  pointer-events: none;
}

.nouveau-doc__nav-btn {
  margin: 0;
  padding: 0 8px;
  border: none;
  background: transparent;
  font-size: 17px;
  font-weight: 400;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
}

.nouveau-doc__nav-btn--cancel {
  min-width: 76px;
  text-align: left;
  color: #007aff;
}

.nouveau-doc__nav-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 4px;
  text-align: center;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.nouveau-doc__nav-btn--create {
  min-width: 76px;
  text-align: right;
  font-weight: 600;
  color: #007aff;
}

.nouveau-doc__nav-btn--create:disabled {
  color: #c7c7cc;
  cursor: default;
}

.nouveau-doc__nav-btn--create:not(:disabled) {
  font-weight: 700;
  color: #007aff;
}

.nouveau-doc__nav-btn--create--busy {
  opacity: 0.45;
}

.nouveau-doc__create-banner {
  margin: 0 16px 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(255, 59, 48, 0.12);
  color: #d70015;
  font-size: 14px;
  line-height: 1.35;
}

.nouveau-doc__card--invalid {
  box-shadow: 0 0 0 2px rgba(255, 59, 48, 0.55);
}

.nouveau-doc__section-label--invalid {
  color: #d70015;
}

.nouveau-doc__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 20px 16px 16px;
  background: #f2f2f7;
  transition: none;
}

.nouveau-doc__section-label {
  margin: 0 0 8px 12px;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #6c6c70;
}

.nouveau-doc__card {
  margin-bottom: 20px;
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
}

.nouveau-doc__field {
  display: block;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: #fff;
  font: inherit;
  font-size: 17px;
  color: #000;
  box-sizing: border-box;
}

.nouveau-doc__field::placeholder {
  color: rgba(60, 60, 67, 0.35);
}

.nouveau-doc__textarea {
  display: block;
  width: 100%;
  min-height: 140px;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: #fff;
  font: inherit;
  font-size: 17px;
  line-height: 1.35;
  color: #000;
  resize: vertical;
  box-sizing: border-box;
}

.nouveau-doc__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 11px 16px;
  border: none;
  background: #fff;
  text-align: left;
  font: inherit;
  color: #000;
  cursor: pointer;
  box-sizing: border-box;
  transition: background 0s;
}

.nouveau-doc__row:active {
  background: #d1d1d6;
}

.nouveau-doc__row-label {
  flex: 1;
  min-width: 0;
  font-size: 17px;
}

.nouveau-doc__row-label--single-line {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nouveau-doc__row-value {
  flex: none;
  max-width: 55%;
  font-size: 17px;
  color: rgba(60, 60, 67, 0.6);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nouveau-doc__row-value--set {
  color: #000;
}

.nouveau-doc__row-chevron {
  flex: none;
  color: rgba(60, 60, 67, 0.3);
}

/* AD-110 · Ligne d'information (convertisseur) : même ligne que les autres, sans état pressé. */
.nouveau-doc__row--static {
  cursor: default;
}

.nouveau-doc__row--static:active {
  background: #fff;
}

.nouveau-doc__fx-note {
  display: block;
  margin-top: 2px;
  font-size: 13px;
  line-height: 18px;
  color: rgba(60, 60, 67, 0.6);
}

.nouveau-doc__client-selected {
  transform-origin: top center;
}

.nouveau-doc__client-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: #fff;
  text-align: left;
  font: inherit;
  color: #000;
  cursor: pointer;
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__client-card:active {
  background: #d1d1d6;
}

.nouveau-doc__client-avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: linear-gradient(145deg, #9aa8b5 0%, #5c7a99 100%);
  color: #fff;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.nouveau-doc__client-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 1px;
}

.nouveau-doc__client-name {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.25;
  color: #000;
}

.nouveau-doc__client-meta {
  font-size: 15px;
  line-height: 1.35;
  color: #8e8e93;
}

.nouveau-doc__client-card .nouveau-doc__row-chevron {
  flex: none;
  align-self: center;
  margin-left: 4px;
}

.nouveau-doc__client-change {
  display: block;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: transparent;
  text-align: left;
  font-size: 17px;
  font-weight: 400;
  color: #007aff;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  box-sizing: border-box;
}

.nouveau-doc__client-change:active {
  opacity: 0.55;
}

.nouveau-doc__sep {
  height: 0.5px;
  margin-left: 16px;
  background: rgba(60, 60, 67, 0.18);
}

.nouveau-doc__link {
  display: block;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: #fff;
  text-align: left;
  font-size: 17px;
  color: #007aff;
  cursor: pointer;
}

.nouveau-doc__link--client,
.nouveau-doc__link--action {
  display: block;
  font-weight: 400;
  font-size: 17px;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__link--client:active,
.nouveau-doc__link--action:active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__link--preview {
  display: flex;
  align-items: center;
  gap: 10px;
}

.nouveau-doc__link--preview:disabled {
  opacity: 0.35;
  cursor: default;
}

.nouveau-doc__link--preview:not(:disabled):active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__link-icon {
  flex: none;
  color: #007aff;
}

.nouveau-doc__photo-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  padding: 12px 12px 4px;
  box-sizing: border-box;
}

.nouveau-doc__photo-thumb {
  display: block;
  width: 100%;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 8px;
  aspect-ratio: 1 / 1;
  overflow: hidden;
  cursor: pointer;
  background: #f2f2f7;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__photo-thumb img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.nouveau-doc__photo-thumb:active {
  opacity: 0.85;
}

.nouveau-doc__photo-file-input {
  position: absolute;
  width: 0;
  height: 0;
  opacity: 0;
  pointer-events: none;
}

.nouveau-doc__action-veil {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
  background: rgba(0, 0, 0, 0.4);
  box-sizing: border-box;
}

.nouveau-doc__action-group {
  width: 100%;
  max-width: 400px;
  margin: 0 auto;
  border-radius: 14px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.98);
}

.nouveau-doc__action-btn {
  display: block;
  width: 100%;
  margin: 0;
  padding: 16px;
  border: none;
  border-top: 0.5px solid rgba(60, 60, 67, 0.18);
  background: transparent;
  font: inherit;
  font-size: 20px;
  line-height: 1.2;
  color: #007aff;
  text-align: center;
  cursor: pointer;
}

.nouveau-doc__action-btn:first-child {
  border-top: none;
}

.nouveau-doc__action-btn--danger {
  color: #ff3b30;
}

.nouveau-doc__action-cancel {
  width: 100%;
  max-width: 400px;
  margin: 8px auto 0;
  padding: 16px;
  border: none;
  border-radius: 14px;
  background: #fff;
  font: inherit;
  font-size: 20px;
  font-weight: 600;
  color: #007aff;
  cursor: pointer;
}

.nouveau-doc__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px 6px;
  font-size: 15px;
  font-weight: 600;
  color: #6c6c70;
  background: rgba(242, 242, 247, 0.65);
}

.nouveau-doc__section-head--group {
  padding: 12px 16px 4px;
  font-size: 15px;
  font-weight: 600;
  color: #000;
  background: transparent;
}

.nouveau-doc__section-sub {
  padding: 8px 16px 10px;
  font-size: 15px;
  color: rgba(60, 60, 67, 0.6);
  text-align: right;
  background: rgba(242, 242, 247, 0.4);
}

.nouveau-doc__section-sub--below-card {
  margin: 0 0 10px;
  padding: 4px 16px 0;
  background: transparent;
}

.nouveau-doc__add-line {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 10px 16px;
  border: none;
  background: #fff;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

.nouveau-doc__add-line:active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__add-line-plus {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #34c759;
  color: #fff;
}

.nouveau-doc__add-line-plus svg {
  width: 14px;
  height: 14px;
}

.nouveau-doc__add-line-label {
  font-size: 17px;
  font-weight: 400;
  line-height: 1.2;
  color: #000;
}

.nouveau-doc__lines-menu-veil {
  position: fixed;
  inset: 0;
  z-index: 28100;
  background: transparent;
}

.nouveau-doc__lines-menu-popover {
  position: fixed;
  z-index: 28101;
  min-width: 260px;
  max-width: calc(100vw - 24px);
  border-radius: 14px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.98);
  box-shadow:
    0 0 0 0.5px rgba(0, 0, 0, 0.04),
    0 8px 24px rgba(0, 0, 0, 0.16);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  backdrop-filter: blur(20px) saturate(180%);
}

.nouveau-doc__lines-menu-item {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  border-top: 0.5px solid rgba(60, 60, 67, 0.12);
  background: transparent;
  font: inherit;
  font-size: 17px;
  line-height: 1.2;
  color: #000;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__lines-menu-item:first-child {
  border-top: none;
}

.nouveau-doc__lines-menu-item:active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__lines-menu-item-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  color: #007aff;
}

.nouveau-doc__lines-action-portal {
  position: fixed;
  inset: 0;
  z-index: 28100;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  padding: 8px 8px calc(env(safe-area-inset-bottom, 0px) + 8px);
  background: rgba(0, 0, 0, 0.4);
  box-sizing: border-box;
}

.nouveau-doc__lines-action-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.nouveau-doc__swipe {
  position: relative;
  overflow: hidden;
}

.nouveau-doc__swipe-actions {
  position: absolute;
  inset: 0 0 0 auto;
  display: flex;
  width: 108px;
}

.nouveau-doc__swipe-delete {
  flex: 1;
  border: none;
  background: #ff3b30;
  color: #fff;
  font-size: 17px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 8px;
}

.nouveau-doc__swipe-content {
  position: relative;
  background: #fff;
  transition: transform 0.2s ease;
}

.nouveau-doc__line {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px;
  cursor: pointer;
}

.nouveau-doc__line-main {
  flex: 1;
  min-width: 0;
}

.nouveau-doc__line-name {
  display: block;
  font-size: 17px;
  line-height: 1.25;
}

.nouveau-doc__line-meta {
  display: block;
  margin-top: 2px;
  font-size: 13px;
  color: rgba(60, 60, 67, 0.6);
}

.nouveau-doc__line-total {
  flex: none;
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.nouveau-doc__totals {
  padding: 12px 16px;
}

.nouveau-doc__total-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 0;
  font-size: 17px;
}

.nouveau-doc__total-row--emph {
  font-weight: 600;
}

.nouveau-doc__total-row span:last-child {
  font-variant-numeric: tabular-nums;
}

.nouveau-doc__field-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  text-align: right;
  color: #000;
}

.nouveau-doc__check {
  font-size: 17px;
  color: #007aff;
  font-weight: 600;
}

.nouveau-doc__switch {
  position: relative;
  flex: none;
  flex-shrink: 0;
  appearance: none;
  width: 51px;
  height: 31px;
  min-width: 51px;
  min-height: 31px;
  margin: 0;
  border: none;
  border-radius: 16px;
  background: rgba(120, 120, 128, 0.16);
  cursor: pointer;
  transition: background 0.25s ease;
}

.nouveau-doc__switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 27px;
  height: 27px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.18);
  transition: transform 0.25s ease;
}

.nouveau-doc__switch:checked {
  background: #34c759;
}

.nouveau-doc__switch:checked::after {
  transform: translateX(20px);
}

.nouveau-doc__settings-group-title {
  margin: 0 16px 8px;
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #6c6c70;
}

.nouveau-doc__settings-group .nouveau-doc__sep {
  height: 0.5px;
  margin-left: 16px;
  background: rgba(60, 60, 67, 0.29);
}

.nouveau-doc__settings-group {
  margin-bottom: 20px;
}

.nouveau-doc__settings-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 11px 16px;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  line-height: 1.25;
  text-align: left;
  color: #000;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__settings-row--static {
  cursor: default;
}

.nouveau-doc__settings-row-label {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nouveau-doc__settings-field-inset {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 11px 16px;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  color: #000;
}

.nouveau-doc__settings-field-inset::placeholder {
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc__line-detail-value-input {
  flex: none;
  box-sizing: border-box;
  width: auto;
  min-width: 40px;
  max-width: 50%;
  margin: 0;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  line-height: 1.25;
  color: #000;
  text-align: right;
}

.nouveau-doc__line-detail-value-input::placeholder {
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc__line-detail-price-wrap {
  display: inline-flex;
  flex: none;
  align-items: baseline;
  justify-content: flex-end;
  max-width: 55%;
  min-width: 0;
  font-size: 17px;
  color: #000;
}

.nouveau-doc__line-detail-value-input--price {
  flex: 1 1 auto;
  min-width: 32px;
  max-width: none;
}

.nouveau-doc__line-detail-euro {
  flex: none;
  margin-left: 0;
  white-space: nowrap;
}

.nouveau-doc__note-card {
  box-sizing: border-box;
  width: 100%;
  margin-bottom: 20px;
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
}

.nouveau-doc__settings-note {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-height: 120px;
  margin: 0;
  padding: 11px 16px;
  border: none;
  outline: none;
  background: transparent;
  resize: vertical;
  font: inherit;
  font-size: 17px;
  line-height: 1.35;
  color: #000;
}

.nouveau-doc__settings-note:focus {
  outline: none;
}

.nouveau-doc__settings-note::placeholder {
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc-prix {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  background: #f2f2f7;
}

.nouveau-doc-prix__search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 20px 16px 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(118, 118, 128, 0.12);
  box-sizing: border-box;
}

.nouveau-doc-prix__search input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 17px;
  outline: none;
}

.nouveau-doc-prix__scroll {
  flex: 1;
  overflow-y: auto;
  padding: 20px 16px 24px;
  box-sizing: border-box;
}

.nouveau-doc-prix__group-title {
  margin: 16px 0 8px 12px;
  font-size: 13px;
  text-transform: uppercase;
  color: #6c6c70;
}

.nouveau-doc-prix__row {
  display: block;
  width: 100%;
  margin-bottom: 8px;
  padding: 12px 16px;
  border: none;
  border-radius: 12px;
  background: #fff;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.nouveau-doc-prix__sub {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  color: rgba(60, 60, 67, 0.6);
}

.nouveau-doc__library-push {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.nouveau-doc__library-push .nouveau-doc-prix__search {
  flex: none;
  margin-top: 12px;
  margin-bottom: 8px;
}

.nouveau-doc__library-push .nouveau-doc__scroll--in-push {
  padding-top: 4px;
}

.nouveau-doc__library-row {
  align-items: flex-start;
}

.nouveau-doc__library-row-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
}

.nouveau-doc__library-check-slot {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
}

.nouveau-doc__library-check {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #007aff;
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
}

.nouveau-doc__clients-add {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: #007aff;
  cursor: pointer;
  pointer-events: auto;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__clients-add:active {
  opacity: 0.6;
}

.nouveau-doc__clients-push {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
  background: #fff;
}

.nouveau-doc__clients-search {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  margin: 8px 16px 0;
  padding: 0 10px;
  box-sizing: border-box;
  border-radius: 10px;
  background: #e9e9eb;
}

.nouveau-doc__clients-search-icon {
  flex: none;
  color: rgba(60, 60, 67, 0.55);
}

.nouveau-doc__clients-search-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font-size: 17px;
  line-height: 1.25;
  color: #000;
  outline: none;
  font-family: inherit;
}

.nouveau-doc__clients-search-input::placeholder {
  color: rgba(60, 60, 67, 0.35);
}

.nouveau-doc__clients-main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  background: #fff;
}

.nouveau-doc__clients-scroll {
  flex: 1;
  min-height: 0;
  box-sizing: border-box;
  padding: 0 0 24px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  background: #fff;
}

.nouveau-doc__clients-section-title {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  height: 28px;
  margin: 0;
  padding: 0 0 0 16px;
  box-sizing: border-box;
  font-size: 15px;
  font-weight: 600;
  line-height: 1;
  color: #8e8e93;
  background: rgba(255, 255, 255, 0.92);
  -webkit-backdrop-filter: blur(12px);
  backdrop-filter: blur(12px);
}

.nouveau-doc__clients-rows {
  margin: 0;
  padding: 0;
  list-style: none;
}

.nouveau-doc__clients-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 8px 16px;
  border: none;
  background: #fff;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__clients-row::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  left: calc(16px + 40px + 12px);
  height: 0.5px;
  background: #c6c6c8;
}

.nouveau-doc__clients-rows li:last-child .nouveau-doc__clients-row::after {
  display: none;
}

.nouveau-doc__clients-row:active {
  background: #d1d1d6;
  transition: none;
}

.nouveau-doc__clients-row-avatar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.16);
  color: #636366;
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: -0.02em;
}

.nouveau-doc__clients-row-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 0;
}

.nouveau-doc__clients-row-name {
  max-width: 100%;
  overflow: hidden;
  font-size: 17px;
  font-weight: 400;
  color: #000;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nouveau-doc__clients-row-phone {
  max-width: 100%;
  overflow: hidden;
  font-size: 15px;
  font-weight: 400;
  color: #8e8e93;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nouveau-doc__clients-row--create {
  font-size: 17px;
  line-height: 22px;
  color: #007aff;
  font-weight: 400;
  min-height: 56px;
}

.nouveau-doc__clients-row--create .nouveau-doc__clients-row-name {
  color: #007aff;
}

.nouveau-doc__clients-row--create .nouveau-doc__clients-row-create-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(0, 122, 255, 0.12);
  color: #007aff;
}

.nouveau-doc__clients-index {
  position: absolute;
  top: 0;
  right: 2px;
  bottom: 8px;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 22px;
  padding: 4px 0;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  cursor: default;
}

.nouveau-doc__clients-index-letter {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
  color: #007aff;
  background: transparent;
}

.nouveau-doc__clients-empty {
  margin: 32px 16px;
  font-size: 17px;
  color: #8e8e93;
  text-align: center;
}

.nouveau-doc__chantier-picker {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  height: 100%;
}

.nouveau-doc__chantier-picker .nouveau-doc__clients-search {
  margin: 8px 16px 12px;
}

.nouveau-doc__search-clear {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: rgba(120, 120, 128, 0.35);
  color: rgba(60, 60, 67, 0.75);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__chantier-empty {
  margin: 32px 16px;
  font-size: 15px;
  color: #8e8e93;
  text-align: center;
}

.nouveau-doc__chantier-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

/* Sous-feuilles ModalSheet sur body : au-dessus de la feuille NouveauDoc (27000). */
body[data-akno-facturation-nouveau-doc] > .modal-sheet-portal ~ .modal-sheet-portal {
  z-index: 28100 !important;
}

.nouveau-doc__settings-group .nouveau-doc__card {
  margin-bottom: 0;
  border-radius: 10px;
  overflow: hidden;
}

.nouveau-doc__settings-group .nouveau-doc__settings-field-inset {
  outline: none;
  appearance: none;
  -webkit-appearance: none;
  border: none;
  box-shadow: none;
}

.nouveau-doc__segmented {
  position: relative;
  display: flex;
  gap: 0;
  height: 32px;
  margin: 0 0 12px;
  padding: 2px;
  box-sizing: border-box;
  border-radius: 9px;
  background: rgba(118, 118, 128, 0.12);
}

.nouveau-doc__segmented-btn {
  position: relative;
  z-index: 1;
  flex: 1;
  margin: 0;
  padding: 0 8px;
  border: none;
  border-radius: 7px;
  background: transparent;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  color: #000;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__segmented-thumb {
  position: absolute;
  z-index: 0;
  left: 2px;
  top: 2px;
  bottom: 2px;
  width: calc(50% - 3px);
  border-radius: 7px;
  background: #fff;
  box-shadow:
    0 1px 2px rgba(0, 0, 0, 0.12),
    0 0.5px 1px rgba(0, 0, 0, 0.08);
}

`;

function NouveauDocBodyPortal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}

const SF_ICON_PROPS = {
  width: 22,
  height: 22,
  viewBox: "0 0 22 22",
  fill: "none" as const,
  "aria-hidden": true as const,
};

/** Pictogrammes SF Symbols (assets non versionnés — rendu inline). */
function PersonBadgePlusIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <circle cx="9" cy="7.5" r="3.25" stroke="currentColor" strokeWidth="1.65" />
      <path
        d="M4.5 17.5c.8-2.8 2.8-4.5 5.5-4.5s4.7 1.7 5.5 4.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <circle cx="16.25" cy="16.25" r="4.25" fill="currentColor" />
      <path
        d="M16.25 14.25v4M14.25 16.25h4"
        stroke="#fff"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CameraIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <path
        d="M7 9.5h10a2 2 0 0 1 2 2v5.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V11.5a2 2 0 0 1 2-2Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M9 9.5V8.25A1.25 1.25 0 0 1 10.25 7h3.5A1.25 1.25 0 0 1 15 8.25V9.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <circle cx="12" cy="13.25" r="2.45" stroke="currentColor" strokeWidth="1.65" />
    </svg>
  );
}

function BooksVerticalIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <path
        d="M6.5 4.5v13M9.75 4.5v13M13 4.5v13"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M5.5 4.5h9.25a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5.5a.75.75 0 0 1-.75-.75v-13.5c0-.414.336-.75.75-.75z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path d="M6.5 8h6.5M6.5 11h6.5M6.5 14h4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity="0.85" />
    </svg>
  );
}

/* Icône seule : symbole SF Symbols square.and.arrow.up (tracé Apple), flèche centrée. */
function SquareAndArrowUpIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <g transform="translate(3.9220 0.7798) scale(0.81666)">
        <path d="M17.334 10.7617L17.334 20.5078C17.334 22.5195 16.3086 23.5352 14.2676 23.5352L3.06641 23.5352C1.02539 23.5352 0 22.5195 0 20.5078L0 10.7617C0 8.75 1.02539 7.73438 3.06641 7.73438L6.00586 7.73438L6.00586 9.30664L3.08594 9.30664C2.10938 9.30664 1.57227 9.83398 1.57227 10.8496L1.57227 20.4199C1.57227 21.4355 2.10938 21.9629 3.08594 21.9629L14.2383 21.9629C15.2051 21.9629 15.7617 21.4355 15.7617 20.4199L15.7617 10.8496C15.7617 9.83398 15.2051 9.30664 14.2383 9.30664L11.3281 9.30664L11.3281 7.73438L14.2676 7.73438C16.3086 7.73438 17.334 8.75 17.334 10.7617Z" fill="currentColor"/>
        <path d="M8.66211 15.8887C9.08203 15.8887 9.44336 15.5371 9.44336 15.127L9.44336 5.09766L9.38477 3.63281L10.0391 4.32617L11.5234 5.9082C11.6602 6.06445 11.8555 6.14258 12.0508 6.14258C12.4512 6.14258 12.7637 5.84961 12.7637 5.44922C12.7637 5.24414 12.6758 5.08789 12.5293 4.94141L9.22852 1.75781C9.0332 1.5625 8.86719 1.49414 8.66211 1.49414C8.4668 1.49414 8.30078 1.5625 8.0957 1.75781L4.79492 4.94141C4.64844 5.08789 4.57031 5.24414 4.57031 5.44922C4.57031 5.84961 4.86328 6.14258 5.27344 6.14258C5.45898 6.14258 5.67383 6.06445 5.81055 5.9082L7.28516 4.32617L7.94922 3.63281L7.89062 5.09766L7.89062 15.127C7.89062 15.5371 8.24219 15.8887 8.66211 15.8887Z" fill="currentColor"/>
      </g>
    </svg>
  );
}

/* Symbole SF Symbols doc.text.magnifyingglass (tracé Apple). */
function DocTextMagnifyingglassIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <g transform="translate(3.2226 1.6971) scale(0.74744)">
        <path d="M17.7637 4.14062L17.7637 13.9453C17.3251 13.4189 16.7928 12.9742 16.1914 12.638L16.1914 4.16016C16.1914 3.19336 15.6348 2.64648 14.6582 2.64648L4.45312 2.64648C3.4375 2.64648 2.91016 3.20312 2.91016 4.16016L2.91016 18.9258C2.91016 19.8926 3.4375 20.4395 4.45312 20.4395L8.39408 20.4395C8.7318 21.0409 9.17807 21.5731 9.7053 22.0117L4.36523 22.0117C2.35352 22.0117 1.33789 20.9863 1.33789 18.9453L1.33789 4.14062C1.33789 2.09961 2.35352 1.07422 4.36523 1.07422L14.7363 1.07422C16.7578 1.07422 17.7637 2.08984 17.7637 4.14062Z" fill="currentColor"/>
        <path d="M13.8672 9.42383C13.8672 9.76562 13.6035 10.0293 13.2617 10.0293L5.85938 10.0293C5.49805 10.0293 5.24414 9.76562 5.24414 9.42383C5.24414 9.0918 5.49805 8.82812 5.85938 8.82812L13.2617 8.82812C13.6035 8.82812 13.8672 9.0918 13.8672 9.42383Z" fill="currentColor"/>
        <path d="M13.8672 6.01562C13.8672 6.35742 13.6035 6.63086 13.2617 6.63086L5.85938 6.63086C5.49805 6.63086 5.24414 6.35742 5.24414 6.01562C5.24414 5.68359 5.49805 5.42969 5.85938 5.42969L13.2617 5.42969C13.6035 5.42969 13.8672 5.68359 13.8672 6.01562Z" fill="currentColor"/>
        <path d="M13.3789 22.0117C15.8008 22.0117 17.7637 20.0488 17.7637 17.627C17.7637 15.1855 15.8008 13.2227 13.3789 13.2227C10.957 13.2227 8.97461 15.2051 8.97461 17.627C8.97461 20.0488 10.957 22.0117 13.3789 22.0117ZM13.3789 20.6152C11.7188 20.6152 10.3711 19.2676 10.3711 17.627C10.3711 15.9863 11.7188 14.6289 13.3789 14.6289C15.0098 14.6289 16.3574 15.9863 16.3574 17.627C16.3574 19.2676 15.0195 20.6152 13.3789 20.6152ZM18.6816 23.8184C19.1309 23.8184 19.4727 23.4668 19.4727 22.9688C19.4727 22.7539 19.3652 22.5391 19.1992 22.373L16.4648 19.6289L15.2246 20.7422L17.9688 23.4961C18.2031 23.7305 18.418 23.8184 18.6816 23.8184Z" fill="currentColor"/>
      </g>
    </svg>
  );
}

function SquareAndPencilIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <path
        d="M4.75 4.25h7.75A1.75 1.75 0 0 1 14.25 6v8a1.75 1.75 0 0 1-1.75 1.75H4.75A1.75 1.75 0 0 1 3 14V6A1.75 1.75 0 0 1 4.75 4.25Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      />
      <path
        d="M12.25 12.25 15.6 8.9a.85.85 0 0 1 1.2 0l.8.8a.85.85 0 0 1 0 1.2l-3.35 3.35-2.45-.25.25-2.45Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="0.35"
        strokeLinejoin="round"
      />
      <path
        d="M14.15 9.35 16.85 12.05"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

function RectangleStackBadgePlusIcon({ className }: { className?: string }) {
  return (
    <svg {...SF_ICON_PROPS} className={className}>
      <rect
        x="4"
        y="9"
        width="11"
        height="8.5"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.65"
      />
      <path
        d="M6.5 7.5h8.5a1 1 0 0 1 1 1v1"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <path
        d="M8.5 5.5h6.5a1 1 0 0 1 1 1v1"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
      <circle cx="16.25" cy="6.25" r="4.25" fill="currentColor" />
      <path
        d="M16.25 4.35v3.8M14.35 6.25h3.8"
        stroke="#fff"
        strokeWidth="1.45"
        strokeLinecap="round"
      />
    </svg>
  );
}

function useNouveauDocScrollPadding() {
  const keyboardHeight = useNouveauDocKeyboardHeight();
  return nouveauDocKeyboardScrollStyle(keyboardHeight);
}

function blurActiveElement() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el !== document.body) {
    el.blur();
  }
}

function usePushFieldFocus(enabled: boolean, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      scrollFieldInNouveauDocContainer(el);
      requestAnimationFrame(() => scrollFieldInNouveauDocContainer(el));
      window.setTimeout(() => scrollFieldInNouveauDocContainer(el), 50);
      window.setTimeout(
        () => scrollFieldInNouveauDocContainer(el),
        NOUVEAU_DOC_FOCUS_DELAY_MS,
      );
    }, NOUVEAU_DOC_FOCUS_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [enabled, ref]);
}

type PushScreen =
  | {
      kind: "mention";
      field: "payment";
      title: string;
      payment: PaymentConditionsForm;
    }
  | {
      kind: "mention";
      field: "secondary";
      title: string;
      devisMentions: DevisMentionsForm;
      penalties: PenaltiesForm;
    }
  | { kind: "mention"; field: "note"; title: string; note: string }
  | { kind: "mention"; field: "dechets"; title: string; dechets: DevisDechetsInfo }
  | { kind: "section"; draft: string }
  | { kind: "line"; line: LocalLine; isNew: boolean }
  | { kind: "newClient" }
  | { kind: "clients" }
  | { kind: "library"; selectedIds: string[] }
  | { kind: "preview" };

const AKNO_USER_CONTACTS_KEY = "akno-user-contacts";

type UserContactRow = { id: string; name: string };

type SelectedClientDetails = {
  phone?: string;
  email?: string;
  address?: string;
};

function clientInitialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function stripAccentsForSearch(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

function normalizeClientSearch(s: string): string {
  return stripAccentsForSearch(s).toLowerCase();
}

function clientPickerSectionLetter(name: string): string {
  const base = stripAccentsForSearch(name).trim();
  const c = base.charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : "#";
}

function clientPickerSearchHaystack(
  contactId: string,
  fallbackName: string,
): string {
  const snap = getClientSnapshotByContactId(contactId);
  if (!snap) return fallbackName;
  return [snap.name, snap.phone ?? "", snap.email ?? ""].filter(Boolean).join(" ");
}

/** Tri FR insensible à la casse/accents : un seul Collator au lieu d'un par comparaison. */
const FR_BASE_COMPARE = collator("fr", { sensitivity: "base" }).compare;

const CLIENT_PICKER_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function groupClientPickerRows(
  rows: { id: string; name: string }[],
): { letter: string; items: { id: string; name: string }[] }[] {
  const sorted = [...rows].sort((a, b) =>
    FR_BASE_COMPARE(a.name, b.name),
  );
  const map = new Map<string, { id: string; name: string }[]>();
  for (const row of sorted) {
    const letter = clientPickerSectionLetter(row.name);
    const list = map.get(letter) ?? [];
    list.push(row);
    map.set(letter, list);
  }
  return [...map.keys()]
    .sort((a, b) => FR_BASE_COMPARE(a, b))
    .map((letter) => ({ letter, items: map.get(letter)! }));
}

function formatClientPickerPhone(phoneRaw: string | undefined): string {
  const trimmed = (phoneRaw ?? "").trim();
  if (!trimmed) return "";
  return formatPhonePairs(trimmed) || trimmed;
}

function chantierSearchHaystack(c: Chantier): string {
  return [c.title, c.client, c.adresse, c.address ?? ""]
    .filter(Boolean)
    .join(" ");
}

function resolveSelectedClientDisplay(
  name: string,
  detailsByName: Record<string, SelectedClientDetails>,
) {
  const fromDemo = clientFromRow({ name });
  const extra = detailsByName[name];
  const phoneRaw = (extra?.phone ?? fromDemo.phone ?? "").trim();
  const email = (extra?.email ?? fromDemo.email ?? "").trim();
  const address = (extra?.address ?? fromDemo.address ?? "").trim();
  const phone =
    phoneRaw.length > 0
      ? formatPhonePairs(phoneRaw) || phoneRaw
      : "";
  return {
    name,
    initials: clientInitialsFromName(name),
    phone,
    email,
    address,
  };
}

function readUserContactsStore(): UserContactRow[] {
  try {
    const raw = localStorage.getItem(AKNO_USER_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UserContactRow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Même logique que ContactsList.handleSaveNewClient. */
function appendUserContactFromDraft(draft: NewClientDraft): {
  id: string;
  name: string;
} {
  const name = `${draft.firstName} ${draft.lastName}`.trim();
  const id = `contact-${Date.now()}`;
  const rows = readUserContactsStore();
  rows.push({ id, name });
  localStorage.setItem(AKNO_USER_CONTACTS_KEY, JSON.stringify(rows));
  return { id, name };
}

type MentionFieldKey = "payment" | "secondary" | "note";

const PAYMENT_DELAY_OPTIONS = [
  { id: "reception", label: "À réception", summary: "À réception" },
  { id: "15", label: "15 jours", summary: "15 jours" },
  { id: "30", label: "30 jours", summary: "30 jours" },
  { id: "45", label: "45 jours", summary: "45 jours" },
  { id: "45fm", label: "45 jours fin de mois", summary: "45 j. fin de mois" },
  { id: "60", label: "60 jours", summary: "60 jours" },
] as const;

type PaymentDelayId = (typeof PAYMENT_DELAY_OPTIONS)[number]["id"];

type PaymentMeanId = "virement" | "cheque" | "especes" | "carte";

const PAYMENT_MEANS: { id: PaymentMeanId; label: string }[] = [
  { id: "virement", label: "Virement" },
  { id: "cheque", label: "Chèque" },
  { id: "especes", label: "Espèces" },
  { id: "carte", label: "Carte bancaire" },
];

type PaymentConditionsForm = {
  delayId: PaymentDelayId;
  means: Record<PaymentMeanId, boolean>;
  earlyDiscount: boolean;
};

type DevisMentionsForm = {
  bonPourAccord: boolean;
  devisGratuit: boolean;
  validiteRappel: boolean;
  decennale: boolean;
  decennaleInsurer: string;
  decennalePolicy: string;
};

type PenaltiesForm = {
  latePenalties: boolean;
  indemnity40: boolean;
};

function defaultPaymentConditionsForm(): PaymentConditionsForm {
  return {
    delayId: "30",
    means: {
      virement: true,
      cheque: true,
      especes: false,
      carte: false,
    },
    earlyDiscount: false,
  };
}

function defaultDevisMentionsForm(): DevisMentionsForm {
  return {
    bonPourAccord: true,
    devisGratuit: false,
    validiteRappel: true,
    decennale: false,
    decennaleInsurer: "",
    decennalePolicy: "",
  };
}

function defaultPenaltiesForm(): PenaltiesForm {
  return {
    latePenalties: true,
    indemnity40: true,
  };
}

function buildPaymentConditionsText(form: PaymentConditionsForm): string {
  const delay =
    PAYMENT_DELAY_OPTIONS.find((o) => o.id === form.delayId)?.label ?? "30 jours";
  const sentences: string[] = [];
  if (form.delayId === "reception") {
    sentences.push("Paiement à réception.");
  } else if (form.delayId === "45fm") {
    sentences.push("Paiement à 45 jours fin de mois.");
  } else {
    sentences.push(`Paiement à ${delay.toLowerCase()}.`);
  }
  const means = PAYMENT_MEANS.filter((m) => form.means[m.id]).map((m) => m.label);
  if (means.length > 0) {
    sentences.push(`Moyens de paiement acceptés : ${means.join(", ")}.`);
  }
  sentences.push(
    form.earlyDiscount
      ? "Escompte pour paiement anticipé applicable selon accord."
      : "Pas d'escompte pour paiement anticipé.",
  );
  return sentences.join(" ");
}

function buildDevisMentionsText(
  form: DevisMentionsForm,
  validityDays: number,
): string {
  const parts: string[] = [];
  if (form.bonPourAccord) {
    parts.push("Bon pour accord, date et signature du client.");
  }
  if (form.devisGratuit) {
    parts.push("Devis établi gratuitement.");
  }
  if (form.validiteRappel) {
    parts.push(`Validité du devis : ${validityDays} jours.`);
  }
  if (form.decennale) {
    const insurer = form.decennaleInsurer.trim();
    const policy = form.decennalePolicy.trim();
    if (insurer && policy) {
      parts.push(`Assurance décennale : ${insurer}, police n° ${policy}.`);
    } else if (insurer) {
      parts.push(`Assurance décennale : ${insurer}.`);
    } else if (policy) {
      parts.push(`Assurance décennale — police n° ${policy}.`);
    } else {
      parts.push("Assurance décennale souscrite.");
    }
  }
  return parts.join(" ");
}

function buildPenaltiesText(form: PenaltiesForm): string {
  const parts: string[] = [];
  if (form.latePenalties) {
    parts.push("Pénalités de retard : 3 fois le taux d'intérêt légal.");
  }
  if (form.indemnity40) {
    parts.push("Indemnité forfaitaire pour frais de recouvrement : 40 €.");
  }
  return parts.join(" ");
}

function IoDocSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <input
      type="checkbox"
      className="nouveau-doc__switch"
      checked={checked}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function PaymentConditionsPushBody({
  value,
  onChange,
}: {
  value: PaymentConditionsForm;
  onChange: (next: PaymentConditionsForm) => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Délai</p>
        <div className="nouveau-doc__card">
          {PAYMENT_DELAY_OPTIONS.map((opt, index) => (
            <div key={opt.id}>
              {index > 0 ? <div className="nouveau-doc__sep" /> : null}
              <button
                type="button"
                className="nouveau-doc__settings-row"
                onClick={() => onChange({ ...value, delayId: opt.id })}
              >
                <span className="nouveau-doc__settings-row-label">{opt.label}</span>
                {value.delayId === opt.id ? (
                  <span className="nouveau-doc__check">✓</span>
                ) : null}
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Moyens acceptés</p>
        <div className="nouveau-doc__card">
          {PAYMENT_MEANS.map((m, index) => (
            <div key={m.id}>
              {index > 0 ? <div className="nouveau-doc__sep" /> : null}
              <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
                <span className="nouveau-doc__settings-row-label">{m.label}</span>
                <IoDocSwitch
                  checked={value.means[m.id]}
                  ariaLabel={m.label}
                  onChange={(on) =>
                    onChange({
                      ...value,
                      means: { ...value.means, [m.id]: on },
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Escompte</p>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">
              Escompte pour paiement anticipé
            </span>
            <IoDocSwitch
              checked={value.earlyDiscount}
              ariaLabel="Escompte pour paiement anticipé"
              onChange={(earlyDiscount) => onChange({ ...value, earlyDiscount })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function DevisMentionsPushBody({
  value,
  onChange,
}: {
  value: DevisMentionsForm;
  onChange: (next: DevisMentionsForm) => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Mentions</p>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">
              Bon pour accord, date et signature
            </span>
            <IoDocSwitch
              checked={value.bonPourAccord}
              ariaLabel="Bon pour accord, date et signature"
              onChange={(bonPourAccord) => onChange({ ...value, bonPourAccord })}
            />
          </div>
          <div className="nouveau-doc__sep" />
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">Devis gratuit</span>
            <IoDocSwitch
              checked={value.devisGratuit}
              ariaLabel="Devis gratuit"
              onChange={(devisGratuit) => onChange({ ...value, devisGratuit })}
            />
          </div>
          <div className="nouveau-doc__sep" />
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">
              Validité rappelée sur le devis
            </span>
            <IoDocSwitch
              checked={value.validiteRappel}
              ariaLabel="Validité rappelée sur le devis"
              onChange={(validiteRappel) => onChange({ ...value, validiteRappel })}
            />
          </div>
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Assurance décennale</p>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">Assurance décennale</span>
            <IoDocSwitch
              checked={value.decennale}
              ariaLabel="Assurance décennale"
              onChange={(decennale) => onChange({ ...value, decennale })}
            />
          </div>
          {value.decennale ? (
            <>
              <div className="nouveau-doc__sep" />
              <input
                type="text"
                className="nouveau-doc__settings-field-inset"
                value={value.decennaleInsurer}
                onChange={(e) =>
                  onChange({ ...value, decennaleInsurer: e.target.value })
                }
                placeholder="Assureur"
                name="devis-decennale-assureur"
                autoComplete="off"
                autoCapitalize="words"
                autoCorrect="off"
              />
              <div className="nouveau-doc__sep" />
              <input
                type="text"
                className="nouveau-doc__settings-field-inset"
                value={value.decennalePolicy}
                onChange={(e) =>
                  onChange({ ...value, decennalePolicy: e.target.value })
                }
                placeholder="Numéro de police"
                name="devis-decennale-police"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function PenaltiesPushBody({
  value,
  onChange,
}: {
  value: PenaltiesForm;
  onChange: (next: PenaltiesForm) => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Pénalités</p>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">
              Pénalités de retard (3 × taux légal)
            </span>
            <IoDocSwitch
              checked={value.latePenalties}
              ariaLabel="Pénalités de retard"
              onChange={(latePenalties) => onChange({ ...value, latePenalties })}
            />
          </div>
          <div className="nouveau-doc__sep" />
          <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
            <span className="nouveau-doc__settings-row-label">
              Indemnité forfaitaire de 40 €
            </span>
            <IoDocSwitch
              checked={value.indemnity40}
              ariaLabel="Indemnité forfaitaire de 40 euros"
              onChange={(indemnity40) => onChange({ ...value, indemnity40 })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Loi AGEC : les 4 informations obligatoires sur la gestion des déchets d'un devis de travaux. */
function DechetsPushBody({
  value,
  onChange,
}: {
  value: DevisDechetsInfo;
  onChange: (next: DevisDechetsInfo) => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  const presetRows = (field: "quantite" | "modalites" | "cout") =>
    DECHETS_PRESETS[field].map((preset) => (
      <div key={preset}>
        <div className="nouveau-doc__sep" />
        <button
          type="button"
          className="nouveau-doc__settings-row"
          onClick={() => onChange({ ...value, [field]: preset })}
        >
          <span
            className="nouveau-doc__settings-row-label"
            style={{ whiteSpace: "normal", color: "#007aff" }}
          >
            {preset}
          </span>
          {value[field].trim() === preset ? (
            <span className="nouveau-doc__check">✓</span>
          ) : null}
        </button>
      </div>
    ));
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Quantité estimée</p>
        <div className="nouveau-doc__card">
          <input
            type="text"
            className="nouveau-doc__settings-field-inset"
            value={value.quantite}
            onChange={(e) => onChange({ ...value, quantite: e.target.value })}
            placeholder="Ex. Environ 0,5 m³ de gravats"
            name="devis-dechets-quantite"
            autoComplete="off"
            autoCapitalize="sentences"
          />
          {presetRows("quantite")}
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Gestion et enlèvement</p>
        <div className="nouveau-doc__card">
          <input
            type="text"
            className="nouveau-doc__settings-field-inset"
            value={value.modalites}
            onChange={(e) => onChange({ ...value, modalites: e.target.value })}
            placeholder="Ex. Tri et évacuation par l'entreprise"
            name="devis-dechets-modalites"
            autoComplete="off"
            autoCapitalize="sentences"
          />
          {presetRows("modalites")}
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Point de collecte prévu</p>
        <div className="nouveau-doc__note-card">
          <textarea
            className="nouveau-doc__settings-note"
            style={{ minHeight: 88 }}
            value={value.collecte}
            onChange={(e) => onChange({ ...value, collecte: e.target.value })}
            placeholder="Nom, adresse et type d'installation (déchèterie professionnelle, centre de tri…)"
            name="devis-dechets-collecte"
            autoComplete="off"
            autoCapitalize="sentences"
            rows={3}
          />
        </div>
      </div>

      <div className="nouveau-doc__settings-group">
        <p className="nouveau-doc__settings-group-title">Coût estimé</p>
        <div className="nouveau-doc__card">
          <input
            type="text"
            className="nouveau-doc__settings-field-inset"
            value={value.cout}
            onChange={(e) => onChange({ ...value, cout: e.target.value })}
            placeholder="Ex. Inclus dans le devis, ou 80 € HT"
            name="devis-dechets-cout"
            autoComplete="off"
            autoCapitalize="sentences"
          />
          {presetRows("cout")}
        </div>
      </div>
      <p className="nouveau-doc__settings-group-title" style={{ textTransform: "none", letterSpacing: 0 }}>
        Obligatoire sur les devis de travaux (loi AGEC). Ces informations sont reprises automatiquement sur tes prochains devis.
      </p>
    </div>
  );
}

function ClientNotePushBody({
  value,
  onChange,
  focusRef,
}: {
  value: string;
  onChange: (v: string) => void;
  focusRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  usePushFieldFocus(true, focusRef);
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__note-card">
        <textarea
          ref={focusRef}
          className="nouveau-doc__settings-note"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Message affiché en bas du document"
          name="devis-note-client"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="sentences"
          rows={6}
        />
      </div>
    </div>
  );
}

function SectionPushBody({
  value,
  onChange,
  focusRef,
}: {
  value: string;
  onChange: (v: string) => void;
  focusRef: RefObject<HTMLInputElement | null>;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  usePushFieldFocus(true, focusRef);
  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <p className="nouveau-doc__section-label">Titre de section</p>
      <div className="nouveau-doc__card">
        <input
          ref={focusRef}
          type="text"
          className="nouveau-doc__field"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ex. Électricité"
          name="devis-titre-section"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="sentences"
        />
      </div>
    </div>
  );
}

const SubjectInput = memo(function SubjectInput({
  value,
  onCommit,
}: {
  value: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      type="text"
      className="nouveau-doc__field"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      placeholder="Ex. Rénovation salle de bain"
      name="devis-objet"
      autoComplete="off"
      autoCorrect="on"
      autoCapitalize="sentences"
    />
  );
});

type LinesAddMenuAnchor = {
  top: number;
  left: number;
  width: number;
};

type LinesAddMenuState =
  | { mode: "popover"; anchor: LinesAddMenuAnchor }
  | { mode: "sheet" };

const LINES_ADD_MENU_ITEMS = [
  {
    id: "library" as const,
    label: "Depuis la bibliothèque",
    icon: Library,
  },
  { id: "free" as const, label: "Ligne libre", icon: SquarePen },
  { id: "section" as const, label: "Section", icon: AlignLeft },
];

const LinesAddMenuPortal = memo(function LinesAddMenuPortal({
  menu,
  onClose,
  onLibrary,
  onFreeLine,
  onAddSection,
}: {
  menu: LinesAddMenuState;
  onClose: () => void;
  onLibrary: () => void;
  onFreeLine: () => void;
  onAddSection: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const popoverTransition = motionTransitionStandard(reduceMotion);
  const popoverRef = useRef<HTMLDivElement>(null);
  const anchor = menu.mode === "popover" ? menu.anchor : null;
  const [pos, setPos] = useState({
    top: (anchor?.top ?? 0) + 8,
    left: anchor?.left ?? 0,
    originY: 0,
  });

  useLayoutEffect(() => {
    if (menu.mode !== "popover" || !anchor) return;
    const el = popoverRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const margin = 12;
    let top = anchor.top + 8;
    let originY = 0;
    let left = Math.min(anchor.left, window.innerWidth - w - margin);
    left = Math.max(margin, left);
    if (top + h > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - h - 8);
      originY = 1;
    }
    setPos({ top, left, originY });
  }, [anchor, menu.mode]);

  const pick = useCallback(
    (id: (typeof LINES_ADD_MENU_ITEMS)[number]["id"]) => {
      onClose();
      if (id === "library") onLibrary();
      else if (id === "free") onFreeLine();
      else onAddSection();
    },
    [onAddSection, onClose, onFreeLine, onLibrary],
  );

  const menuButtons = LINES_ADD_MENU_ITEMS.map((item) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        className="nouveau-doc__lines-menu-item"
        role="menuitem"
        data-tour={item.id === "free" ? "mission-devis-line-free" : undefined}
        onClick={() => pick(item.id)}
      >
        <span className="nouveau-doc__lines-menu-item-icon" aria-hidden>
          <Icon size={20} strokeWidth={2} />
        </span>
        {item.label}
      </button>
    );
  });

  if (menu.mode === "sheet") {
    return createPortal(
      <AnimatePresence>
        <motion.div
          key="lines-add-sheet"
          className="nouveau-doc__lines-action-portal"
          role="presentation"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={popoverTransition}
          onClick={onClose}
        >
          <motion.div
            className="nouveau-doc__action-group"
            role="group"
            initial={motionPopoverPhase(reduceMotion, "initial")}
            animate={motionPopoverPhase(reduceMotion, "animate")}
            exit={motionPopoverPhase(reduceMotion, "exit")}
            transition={popoverTransition}
            onClick={(e) => e.stopPropagation()}
          >
            {LINES_ADD_MENU_ITEMS.map((item, index) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={
                    index === 0
                      ? "nouveau-doc__action-btn"
                      : "nouveau-doc__action-btn"
                  }
                  onClick={() => pick(item.id)}
                >
                  <span className="nouveau-doc__lines-action-row">
                    <Icon size={20} strokeWidth={2} aria-hidden />
                    {item.label}
                  </span>
                </button>
              );
            })}
          </motion.div>
          <button
            type="button"
            className="nouveau-doc__action-cancel"
            onClick={onClose}
          >
            Annuler
          </button>
        </motion.div>
      </AnimatePresence>,
      document.body,
    );
  }

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="lines-add-veil"
        className="nouveau-doc__lines-menu-veil"
        role="presentation"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={popoverTransition}
        onClick={onClose}
      />
      <motion.div
        ref={popoverRef}
        key="lines-add-popover"
        className="nouveau-doc__lines-menu-popover"
        role="menu"
        style={{
          top: pos.top,
          left: pos.left,
          transformOrigin: `${pos.originY === 1 ? "bottom" : "top"} left`,
        }}
        initial={motionPopoverPhase(reduceMotion, "initial")}
        animate={motionPopoverPhase(reduceMotion, "animate")}
        exit={motionPopoverPhase(reduceMotion, "exit")}
        transition={popoverTransition}
        onClick={(e) => e.stopPropagation()}
      >
        {menuButtons}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
});

const SwipeableLine = memo(function SwipeableLine({
  line,
  onEdit,
  onDelete,
}: {
  line: LocalLine;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const currency = useContext(DocCurrencyContext);
  const fmtMontant = useFormatMontant();
  const [offset, setOffset] = useState(0);
  const startX = useRef(0);
  const dragging = useRef(false);
  const maxReveal = 108;

  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as HTMLElement).closest("input")) return;
    dragging.current = true;
    startX.current = e.clientX - offset;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    if (!dragging.current) return;
    const next = Math.min(0, Math.max(-maxReveal, e.clientX - startX.current));
    setOffset(next);
  };

  const endDrag = () => {
    dragging.current = false;
    setOffset((o) => (o < -maxReveal / 2 ? -maxReveal : 0));
  };

  return (
    <div className="nouveau-doc__swipe">
      <div className="nouveau-doc__swipe-actions" aria-hidden={offset === 0}>
        <button
          type="button"
          className="nouveau-doc__swipe-delete"
          onClick={() => {
            setOffset(0);
            onDelete();
          }}
        >
          Supprimer
        </button>
      </div>
      <div
        className="nouveau-doc__swipe-content"
        style={{
          transform: `translateX(${offset}px)`,
          willChange: offset !== 0 ? "transform" : undefined,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (offset === 0) onEdit();
        }}
      >
        <div className="nouveau-doc__line">
          <div className="nouveau-doc__line-main">
            <span className="nouveau-doc__line-name">{line.designation}</span>
            <span className="nouveau-doc__line-meta">
              {numberFormatter("fr-FR", { maximumFractionDigits: 2 }).format(
                line.quantity,
              )}{" "}
              × {withDocCurrency(formatPrixHt(line.unitPriceHt), currency)} HT
            </span>
          </div>
          <span className="nouveau-doc__line-total">
            {fmtMontant(lineHt(line))}
          </span>
        </div>
      </div>
    </div>
  );
});

const NouveauDocLineItem = memo(function NouveauDocLineItem({
  line,
  isEntering,
  onEditLine,
  onDeleteLine,
  onEnterAnimationComplete,
}: {
  line: LocalLine;
  isEntering: boolean;
  onEditLine: (line: LocalLine) => void;
  onDeleteLine: (lineId: string) => void;
  onEnterAnimationComplete: (lineId: string) => void;
}) {
  const handleEdit = useCallback(() => {
    onEditLine(line);
  }, [line, onEditLine]);

  const handleDelete = useCallback(() => {
    onDeleteLine(line.id);
  }, [line.id, onDeleteLine]);

  const handleAnimComplete = useCallback(() => {
    if (!isEntering) return;
    onEnterAnimationComplete(line.id);
  }, [isEntering, line.id, onEnterAnimationComplete]);

  const reduceMotion = useReducedMotion() ?? false;
  const appear = motionAppearEntering(reduceMotion, isEntering);

  return (
    <motion.div
      initial={appear.initial}
      animate={appear.animate}
      transition={MOTION_SPRING_SOFT}
      onAnimationComplete={handleAnimComplete}
      style={{ willChange: isEntering ? "transform, opacity" : undefined }}
    >
      <SwipeableLine
        line={line}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />
    </motion.div>
  );
});

export function ClientsPickerPushBody({
  selectedContactId,
  onSelect,
  onCreate,
}: {
  selectedContactId: string | null;
  onSelect: (contactId: string) => void;
  onCreate?: () => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  const scrollRef = useRef<HTMLDivElement>(null);
  const indexRef = useRef<HTMLDivElement>(null);
  const indexLetterRef = useRef<string | null>(null);
  const [query, setQuery] = useState("");
  const [allRows, setAllRows] = useState(() => listAllContactRows());
  const [contactsReady, setContactsReady] = useState(
    () => listAllContactRows().length > 0,
  );

  useEffect(() => {
    let active = true;
    void refreshContactRowsFromSupabase().then((rows) => {
      if (!active) return;
      setAllRows(rows);
      setContactsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = normalizeClientSearch(query.trim());
    if (!q) return allRows;
    return allRows.filter((row) =>
      normalizeClientSearch(
        clientPickerSearchHaystack(row.id, row.name),
      ).includes(q),
    );
  }, [allRows, query]);

  const sections = useMemo(() => groupClientPickerRows(filtered), [filtered]);
  const indexLetters = useMemo(
    () => sections.map((section) => section.letter),
    [sections],
  );
  const isSearching = query.trim().length > 0;
  const noResults = isSearching && filtered.length === 0;

  const scrollToLetter = useCallback((letter: string) => {
    const root = scrollRef.current;
    if (!root) return;
    const section = root.querySelector<HTMLElement>(
      `[data-clients-section="${letter}"]`,
    );
    if (section) {
      section.scrollIntoView({ block: "start", behavior: "auto" });
      if (indexLetterRef.current !== letter) {
        indexLetterRef.current = letter;
        void hapticTap("select");
      }
    }
  }, []);

  const letterFromPointer = useCallback(
    (clientY: number): string | null => {
      const el = indexRef.current;
      if (!el || indexLetters.length === 0) return null;
      const rect = el.getBoundingClientRect();
      if (clientY < rect.top || clientY > rect.bottom) return null;
      const ratio = (clientY - rect.top) / rect.height;
      const i = Math.min(
        indexLetters.length - 1,
        Math.max(0, Math.floor(ratio * indexLetters.length)),
      );
      return indexLetters[i] ?? null;
    },
    [indexLetters],
  );

  const onIndexPointerDown = useCallback(
    (e: ReactPointerEvent) => {
      e.preventDefault();
      const letter = letterFromPointer(e.clientY);
      if (letter) scrollToLetter(letter);
      indexRef.current?.setPointerCapture(e.pointerId);
    },
    [letterFromPointer, scrollToLetter],
  );

  const onIndexPointerMove = useCallback(
    (e: ReactPointerEvent) => {
      if (!indexRef.current?.hasPointerCapture(e.pointerId)) return;
      const letter = letterFromPointer(e.clientY);
      if (letter) scrollToLetter(letter);
    },
    [letterFromPointer, scrollToLetter],
  );

  const onIndexPointerEnd = useCallback(() => {
    indexLetterRef.current = null;
  }, []);

  return (
    <div
      className="nouveau-doc__clients-push"
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <label className="nouveau-doc__clients-search">
        <Search
          className="nouveau-doc__clients-search-icon"
          size={17}
          strokeWidth={2.2}
          aria-hidden
        />
        <input
          type="search"
          id="akno-search-clients"
          name="akno-search-clients"
          className="nouveau-doc__clients-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher"
          aria-label="Rechercher un client"
          autoComplete="off"
          enterKeyHint="search"
          data-form-type="other"
          autoCorrect="off"
          spellCheck={false}
        />
      </label>
      <div className="nouveau-doc__clients-main">
        <div
          ref={scrollRef}
          className={`nouveau-doc__clients-scroll ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
          style={scrollPad}
        >
          {!contactsReady && allRows.length === 0 ? null : !isSearching &&
            allRows.length === 0 ? (
            <>
              <p className="nouveau-doc__clients-empty">Aucun client</p>
              {onCreate ? (
                <button
                  type="button"
                  className="nouveau-doc__clients-row nouveau-doc__clients-row--create"
                  onClick={onCreate}
                >
                  <span
                    className="nouveau-doc__clients-row-create-icon"
                    aria-hidden
                  >
                    <Plus size={20} strokeWidth={2.2} />
                  </span>
                  <span className="nouveau-doc__clients-row-main">
                    <span className="nouveau-doc__clients-row-name">
                      Nouveau client
                    </span>
                  </span>
                </button>
              ) : null}
            </>
          ) : noResults ? (
            <p className="nouveau-doc__clients-empty">Aucun résultat</p>
          ) : (
            <>
              {onCreate && !isSearching ? (
                <button
                  type="button"
                  className="nouveau-doc__clients-row nouveau-doc__clients-row--create"
                  onClick={onCreate}
                >
                  <span
                    className="nouveau-doc__clients-row-create-icon"
                    aria-hidden
                  >
                    <Plus size={20} strokeWidth={2.2} />
                  </span>
                  <span className="nouveau-doc__clients-row-main">
                    <span className="nouveau-doc__clients-row-name">
                      Nouveau client
                    </span>
                  </span>
                </button>
              ) : null}
              {sections.map(({ letter, items }) => (
              <section
                key={letter}
                data-clients-section={letter}
              >
                <h3 className="nouveau-doc__clients-section-title">{letter}</h3>
                <ul className="nouveau-doc__clients-rows">
                  {items.map((row, rowIndex) => {
                    const snap = getClientSnapshotByContactId(row.id);
                    const phone = formatClientPickerPhone(snap?.phone);
                    const checked = selectedContactId === row.id;
                    const isFirstClientTourRow =
                      sections[0]?.letter === letter && rowIndex === 0;
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          className="nouveau-doc__clients-row"
                          aria-pressed={checked}
                          data-tour={
                            isFirstClientTourRow
                              ? "mission-devis-client-row"
                              : undefined
                          }
                          onClick={() => onSelect(row.id)}
                        >
                          <span
                            className="nouveau-doc__clients-row-avatar"
                            aria-hidden
                          >
                            {clientInitialsFromName(row.name)}
                          </span>
                          <span className="nouveau-doc__clients-row-main">
                            <span className="nouveau-doc__clients-row-name">
                              {row.name}
                            </span>
                            {phone ? (
                              <span className="nouveau-doc__clients-row-phone">
                                {phone}
                              </span>
                            ) : null}
                          </span>
                          <span className="nouveau-doc__library-check-slot">
                            <AnimatePresence initial={false}>
                              {checked ? (
                                <motion.span
                                  key="check"
                                  className="nouveau-doc__library-check"
                                  initial={{ scale: 0.35, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  exit={{ scale: 0.45, opacity: 0 }}
                                  transition={MOTION_SPRING_SOFT}
                                  aria-hidden
                                >
                                  ✓
                                </motion.span>
                              ) : null}
                            </AnimatePresence>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            </>
          )}
        </div>
        {!isSearching && indexLetters.length > 0 ? (
          <div
            ref={indexRef}
            className="nouveau-doc__clients-index"
            aria-label="Index alphabétique"
            onPointerDown={onIndexPointerDown}
            onPointerMove={onIndexPointerMove}
            onPointerUp={onIndexPointerEnd}
            onPointerCancel={onIndexPointerEnd}
          >
            {indexLetters.map((letter) => (
              <span
                key={letter}
                className="nouveau-doc__clients-index-letter"
              >
                {letter}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PrixLibraryPushBody({
  selectedIds,
  onToggle,
}: {
  selectedIds: string[];
  onToggle: (articleId: string) => void;
}) {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQuery(queryInput), 150);
    return () => window.clearTimeout(t);
  }, [queryInput]);
  const catalog = useMemo(() => readPrixCatalog(), []);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.articles;
    return catalog.articles.filter((a) => a.nom.toLowerCase().includes(q));
  }, [catalog.articles, query]);

  const byCategory = useMemo(() => {
    const map = new Map<string, ArticlePrix[]>();
    for (const a of filtered) {
      const list = map.get(a.categorie) ?? [];
      list.push(a);
      map.set(a.categorie, list);
    }
    return CATEGORIE_ORDER.map((cat) => ({
      cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  const scrollPad = useNouveauDocScrollPadding();

  return (
    <div
      className="nouveau-doc__library-push"
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc-prix__search">
        <Search size={18} strokeWidth={2.2} aria-hidden />
        <input
          type="search"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          placeholder="Rechercher dans la bibliothèque"
          autoComplete="off"
        />
      </div>
      <div
        className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
        style={scrollPad}
      >
        {byCategory.map(({ cat, items }) => (
          <section key={cat}>
            <p className="nouveau-doc__section-label">
              {CATEGORIE_LABEL[cat as keyof typeof CATEGORIE_LABEL]}
            </p>
            <div className="nouveau-doc__card" style={{ marginBottom: 20 }}>
              {items.map((article, index) => {
                const checked = selectedSet.has(article.id);
                return (
                  <div key={article.id}>
                    {index > 0 ? <div className="nouveau-doc__sep" /> : null}
                    <button
                      type="button"
                      className="nouveau-doc__row nouveau-doc__library-row"
                      aria-pressed={checked}
                      onClick={() => onToggle(article.id)}
                    >
                      <span className="nouveau-doc__library-row-main">
                        <span
                          className="nouveau-doc__row-label"
                          style={{ maxWidth: "100%" }}
                        >
                          {article.nom}
                        </span>
                        <span className="nouveau-doc-prix__sub">
                          {formatPrixHt(article.prixVenteHt)}/
                          {UNIT_LABEL[article.unite]} · TVA {article.tva} %
                        </span>
                      </span>
                      <span className="nouveau-doc__library-check-slot">
                        <AnimatePresence initial={false}>
                          {checked ? (
                            <motion.span
                              key="check"
                              className="nouveau-doc__library-check"
                              initial={{ scale: 0.35, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              exit={{ scale: 0.45, opacity: 0 }}
                              transition={MOTION_SPRING_SOFT}
                              aria-hidden
                            >
                              ✓
                            </motion.span>
                          ) : null}
                        </AnimatePresence>
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

type LinePickAnchor = { top: number; left: number; width: number };

function formatLineTvaLabel(rate: LineTva): string {
  return rate === 5.5 ? "5,5 %" : `${rate} %`;
}

function LinePickMenu({
  anchor,
  options,
  onPick,
  onClose,
}: {
  anchor: LinePickAnchor;
  options: { id: string; label: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({
    top: anchor.top + 8,
    left: anchor.left,
    originY: 0,
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const margin = 12;
    let top = anchor.top + 8;
    let originY = 0;
    let left = Math.min(anchor.left + anchor.width - w, window.innerWidth - w - margin);
    left = Math.max(margin, left);
    if (top + h > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - h - 8);
      originY = 1;
    }
    setPos({ top, left, originY });
  }, [anchor.left, anchor.top, anchor.width]);

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="line-pick-veil"
        className="nouveau-doc__line-pick-menu-veil"
        role="presentation"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={transition}
        onClick={onClose}
      />
      <motion.div
        ref={menuRef}
        key="line-pick-menu"
        className="nouveau-doc__line-pick-menu"
        role="menu"
        style={{
          top: pos.top,
          left: pos.left,
          transformOrigin: `${pos.originY === 1 ? "bottom" : "top"} right`,
        }}
        initial={motionPopoverPhase(reduceMotion, "initial")}
        animate={motionPopoverPhase(reduceMotion, "animate")}
        exit={motionPopoverPhase(reduceMotion, "exit")}
        transition={transition}
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((opt, index) => (
          <button
            key={opt.id}
            type="button"
            className="nouveau-doc__line-pick-item"
            role="menuitem"
            onClick={() => {
              onClose();
              onPick(opt.id);
            }}
          >
            {opt.label}
          </button>
        ))}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

function LineEditor({
  initial,
  onSave,
  designationFocusRef,
  onEditorState,
}: {
  initial: LocalLine;
  onSave: (line: LocalLine) => void;
  designationFocusRef: RefObject<HTMLTextAreaElement | null>;
  onEditorState?: (state: { save: () => void; canSubmit: boolean }) => void;
}) {
  const currency = useContext(DocCurrencyContext);
  const fmtMontant = useFormatMontant();
  const [designation, setDesignation] = useState(initial.designation);
  const [quantity, setQuantity] = useState(
    () => String(initial.quantity > 0 ? initial.quantity : 1),
  );
  const [unitPriceHt, setUnitPriceHt] = useState(() =>
    initial.unitPriceHt > 0
      ? String(initial.unitPriceHt).replace(".", ",")
      : "",
  );
  const [unite, setUnite] = useState<ArticleUnite>(initial.unite);
  const [tva, setTva] = useState<LineTva>(initial.tva);
  const [unitePickAnchor, setUnitePickAnchor] = useState<LinePickAnchor | null>(
    null,
  );
  const [tvaPickAnchor, setTvaPickAnchor] = useState<LinePickAnchor | null>(null);
  const [saveToLibrary, setSaveToLibrary] = useState(false);
  const uniteRowRef = useRef<HTMLButtonElement>(null);
  const tvaRowRef = useRef<HTMLButtonElement>(null);

  const resizeDesignationField = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    const max = Math.ceil(parseFloat(getComputedStyle(el).lineHeight || "22") * 3 + 22);
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
  }, []);

  const canSubmit = useMemo(() => {
    const p = Number.parseFloat(unitPriceHt.replace(",", "."));
    return (
      designation.trim().length > 0 &&
      Number.isFinite(p) &&
      p > 0
    );
  }, [designation, unitPriceHt]);

  const qtyNumber = useMemo(() => {
    const q = Number.parseFloat(quantity.replace(",", "."));
    return Number.isFinite(q) && q > 0 ? q : 1;
  }, [quantity]);

  const totalHt = useMemo(() => {
    const p = Number.parseFloat(unitPriceHt.replace(",", "."));
    if (!Number.isFinite(p)) return 0;
    return qtyNumber * p;
  }, [qtyNumber, unitPriceHt]);

  const totalTtc = useMemo(
    () => totalHt * (1 + tva / 100),
    [totalHt, tva],
  );

  const handleSave = useCallback(() => {
    if (!canSubmit) return;
    const p = Number.parseFloat(unitPriceHt.replace(",", "."));
    const trimmedDesignation = designation.trim();
    let articleId = initial.articleId;
    if (saveToLibrary) {
      const created = addFreeLineArticleToCatalog({
        nom: trimmedDesignation,
        prixVenteHt: p,
        unite,
        tva,
      });
      if (created) {
        articleId = created.id;
      } else {
        const existing = findArticleByNom(readPrixCatalog(), trimmedDesignation);
        if (existing) articleId = existing.id;
      }
    }
    onSave({
      ...initial,
      designation: trimmedDesignation,
      quantity: qtyNumber,
      unitPriceHt: p,
      unite,
      tva,
      articleId,
    });
  }, [
    canSubmit,
    designation,
    initial,
    onSave,
    qtyNumber,
    saveToLibrary,
    tva,
    unitPriceHt,
    unite,
  ]);

  useEffect(() => {
    onEditorState?.({ save: handleSave, canSubmit });
  }, [canSubmit, handleSave, onEditorState]);

  const scrollPad = useNouveauDocScrollPadding();
  usePushFieldFocus(true, designationFocusRef);

  useEffect(() => {
    resizeDesignationField(designationFocusRef.current);
  }, [designation, designationFocusRef, resizeDesignationField]);

  const openUniteMenu = useCallback(() => {
    blurActiveElement();
    const el = uniteRowRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setTvaPickAnchor(null);
    setUnitePickAnchor({
      top: rect.top,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  const openTvaMenu = useCallback(() => {
    blurActiveElement();
    const el = tvaRowRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setUnitePickAnchor(null);
    setTvaPickAnchor({
      top: rect.top,
      left: rect.left,
      width: rect.width,
    });
  }, []);

  const bumpQty = useCallback((delta: number) => {
    setQuantity((prev) => {
      const q = Number.parseFloat(prev.replace(",", "."));
      const base = Number.isFinite(q) && q > 0 ? q : 1;
      const next = Math.max(0.01, Math.round((base + delta) * 100) / 100);
      return String(next).replace(".", ",");
    });
  }, []);

  const priceHasValue = unitPriceHt.trim().length > 0;

  /* « Total HT / TTC » visible avec le champ actif si les deux tiennent au-dessus du clavier ; sinon le champ
     actif (Désignation…) reste visible. Jamais de défilement pendant la frappe : seulement à l'ouverture
     ou à la fermeture du clavier. */
  const keyboardHeight = useNouveauDocKeyboardHeight();
  useEffect(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || !active.closest(`.${NOUVEAU_DOC_KEYBOARD_SCROLL}`)) return;
    scrollFieldInNouveauDocContainer(active);
    const raf = requestAnimationFrame(() => scrollFieldInNouveauDocContainer(active));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboardHeight]);

  return (
    <>
      <div
        className={`nouveau-doc__scroll nouveau-doc__scroll--in-push nouveau-doc__scroll--line-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
        style={scrollPad}
        onFocusCapture={onNouveauDocFieldFocusCapture}
        onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
      >
        <div className="nouveau-doc__card">
          <textarea
            ref={designationFocusRef}
            id="devis-ligne-designation"
            name="devis-ligne-designation"
            rows={1}
            className="nouveau-doc__line-designation"
            data-tour="mission-devis-designation"
            value={designation}
            onChange={(e) => {
              setDesignation(e.target.value);
              resizeDesignationField(e.currentTarget);
            }}
            placeholder="Désignation"
            autoComplete="off"
            autoCorrect="on"
            autoCapitalize="sentences"
            spellCheck
            enterKeyHint="next"
            data-form-type="other"
            data-lpignore="true"
          />
        </div>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__line-row nouveau-doc__line-row--static">
            <span className="nouveau-doc__line-row-label">Prix unitaire HT</span>
            <span className="nouveau-doc__line-detail-price-wrap">
              <input
                id="devis-ligne-prix-unitaire-ht"
                name="devis-ligne-prix-unitaire-ht"
                type="text"
                className="nouveau-doc__line-detail-value-input nouveau-doc__line-detail-value-input--price"
                inputMode="decimal"
                value={unitPriceHt}
                onChange={(e) => setUnitPriceHt(e.target.value)}
                placeholder="0,00"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                data-lpignore="true"
                aria-label="Prix unitaire HT"
                data-tour="mission-devis-price"
              />
              <span
                className={
                  priceHasValue
                    ? "nouveau-doc__line-price-suffix"
                    : "nouveau-doc__line-price-suffix nouveau-doc__line-price-suffix--placeholder"
                }
                aria-hidden
              >
                {` ${docCurrencySymbol(currency)}`}
              </span>
            </span>
          </div>
          <div className="nouveau-doc__sep" />
          <div className="nouveau-doc__line-row nouveau-doc__line-row--static">
            <span className="nouveau-doc__line-row-label">Quantité</span>
            <div className="nouveau-doc__qty-stepper">
              <button
                type="button"
                className="nouveau-doc__qty-stepper-btn"
                aria-label="Diminuer la quantité"
                onClick={() => bumpQty(-1)}
              >
                <Minus size={18} strokeWidth={2.4} aria-hidden />
              </button>
              <input
                id="devis-ligne-quantite"
                name="devis-ligne-quantite"
                type="text"
                className="nouveau-doc__qty-stepper-value"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                data-lpignore="true"
                aria-label="Quantité"
                data-tour="mission-devis-qty"
              />
              <button
                type="button"
                className="nouveau-doc__qty-stepper-btn"
                aria-label="Augmenter la quantité"
                onClick={() => bumpQty(1)}
              >
                <Plus size={18} strokeWidth={2.4} aria-hidden />
              </button>
            </div>
          </div>
          <div className="nouveau-doc__sep" />
          <button
            ref={uniteRowRef}
            type="button"
            className="nouveau-doc__line-row"
            onClick={(e) => {
              e.stopPropagation();
              openUniteMenu();
            }}
          >
            <span className="nouveau-doc__line-row-label">Unité</span>
            <span className="nouveau-doc__line-row-value">{UNIT_LABEL[unite]}</span>
            <ChevronsUpDown size={18} strokeWidth={2} className="nouveau-doc__line-row-chevron" />
          </button>
          <div className="nouveau-doc__sep" />
          <button
            ref={tvaRowRef}
            type="button"
            className="nouveau-doc__line-row"
            onClick={(e) => {
              e.stopPropagation();
              openTvaMenu();
            }}
          >
            <span className="nouveau-doc__line-row-label">TVA</span>
            <span className="nouveau-doc__line-row-value">
              {formatLineTvaLabel(tva)}
            </span>
            <ChevronsUpDown size={18} strokeWidth={2} className="nouveau-doc__line-row-chevron" />
          </button>
        </div>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__line-row nouveau-doc__line-row--static">
            <span className="nouveau-doc__line-row-label">
              Enregistrer dans la bibliothèque
            </span>
            <IoDocSwitch
              checked={saveToLibrary}
              ariaLabel="Enregistrer dans la bibliothèque"
              onChange={setSaveToLibrary}
            />
          </div>
        </div>
        <div data-keyboard-companion="totals" className="nouveau-doc__line-totals-outside">
          <p className="nouveau-doc__line-total-ht">
            Total HT&nbsp;&nbsp;{fmtMontant(totalHt)}
          </p>
          <p className="nouveau-doc__line-total-ttc">
            TTC {fmtMontant(totalTtc)}
          </p>
        </div>
      </div>

      {unitePickAnchor ? (
        <LinePickMenu
          anchor={unitePickAnchor}
          options={LINE_EDITOR_UNIT_ORDER.map((u) => ({
            id: u,
            label: UNIT_LABEL[u],
          }))}
          onPick={(id) => setUnite(id as ArticleUnite)}
          onClose={() => setUnitePickAnchor(null)}
        />
      ) : null}
      {tvaPickAnchor ? (
        <LinePickMenu
          anchor={tvaPickAnchor}
          options={LINE_EDITOR_TVA_OPTIONS.map((r) => ({
            id: String(r),
            label: formatLineTvaLabel(r),
          }))}
          onPick={(id) => setTva(Number(id) as LineTva)}
          onClose={() => setTvaPickAnchor(null)}
        />
      ) : null}
    </>
  );
}

function OptionList<T extends string>({
  options,
  value,
  onPick,
}: {
  options: { id: T; label: string }[];
  value: T;
  onPick: (id: T) => void;
}) {
  return (
    <div className="nouveau-doc-subsheet nouveau-doc-subsheet--plain">
      <div className="nouveau-doc__scroll">
        <div className="nouveau-doc__card">
          {options.map((opt, index) => (
            <div key={opt.id}>
              {index > 0 ? <div className="nouveau-doc__sep" /> : null}
              <button
                type="button"
                className="nouveau-doc__row"
                onClick={() => onPick(opt.id)}
              >
                <span className="nouveau-doc__row-label">{opt.label}</span>
                {value === opt.id ? (
                  <span className="nouveau-doc__check">✓</span>
                ) : null}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function RemiseEditor({
  remise,
  onChange,
}: {
  remise: RemiseState;
  onChange: (next: RemiseState) => void;
}) {
  const currency = useContext(DocCurrencyContext);
  const scrollPad = useNouveauDocScrollPadding();
  const [mode, setMode] = useState(remise.mode);
  const [value, setValue] = useState(String(remise.value));

  return (
    <div
      className="nouveau-doc-subsheet nouveau-doc-subsheet--plain"
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div
        className={`nouveau-doc__scroll ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
        style={scrollPad}
      >
        <p className="nouveau-doc__section-label">Type de remise</p>
        <div className="nouveau-doc__card">
          <button type="button" className="nouveau-doc__row" onClick={() => setMode("percent")}>
            <span className="nouveau-doc__row-label">Pourcentage (%)</span>
            {mode === "percent" ? <span className="nouveau-doc__check">✓</span> : null}
          </button>
          <div className="nouveau-doc__sep" />
          <button type="button" className="nouveau-doc__row" onClick={() => setMode("euro")}>
            <span className="nouveau-doc__row-label">Montant ({docCurrencySymbol(currency)})</span>
            {mode === "euro" ? <span className="nouveau-doc__check">✓</span> : null}
          </button>
        </div>
        <p className="nouveau-doc__section-label">Valeur</p>
        <div className="nouveau-doc__card">
          <input
            id="remise-val"
            type="text"
            className="nouveau-doc__field"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="0"
            name="devis-remise-valeur"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <button
          type="button"
          className="nouveau-doc__link"
          style={{ borderRadius: 12, background: "#fff", marginBottom: 20 }}
          onClick={() => {
            const v = Number.parseFloat(value.replace(",", "."));
            onChange({
              mode,
              value: Number.isFinite(v) ? Math.max(0, v) : 0,
            });
          }}
        >
          Appliquer
        </button>
      </div>
    </div>
  );
}

const KEYBOARD_PAGE_BG = "#f2f2f7";

type PageChromeSnapshot = {
  htmlBackground: string;
  bodyBackground: string;
  htmlTransition: string;
  bodyTransition: string;
  themeMeta: HTMLMetaElement | null;
  themeMetaContent: string | null;
};

function isEditableField(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type;
    return (
      type !== "button" &&
      type !== "submit" &&
      type !== "checkbox" &&
      type !== "radio" &&
      type !== "file" &&
      type !== "hidden"
    );
  }
  return false;
}

/** iOS : éviter le scroll de page au focus tactile sur les champs. */
function onNouveauDocEditableTouchEndCapture(
  event: React.TouchEvent<HTMLElement>,
) {
  const target = event.target;
  if (!isEditableField(target as Element)) return;
  event.preventDefault();
  (target as HTMLElement).focus({ preventScroll: true });
}

function snapshotPageChrome(): PageChromeSnapshot {
  const html = document.documentElement;
  const body = document.body;
  const themeMeta = document.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  return {
    htmlBackground: html.style.background,
    bodyBackground: body.style.background,
    htmlTransition: html.style.transition,
    bodyTransition: body.style.transition,
    themeMeta,
    themeMetaContent: themeMeta?.getAttribute("content") ?? null,
  };
}

function restorePageChrome(
  snapshot: PageChromeSnapshot,
  themeMetaCreated: { current: boolean },
): void {
  const html = document.documentElement;
  const body = document.body;
  html.style.background = snapshot.htmlBackground;
  body.style.background = snapshot.bodyBackground;
  html.style.transition = snapshot.htmlTransition;
  body.style.transition = snapshot.bodyTransition;

  if (themeMetaCreated.current) {
    document.querySelector('meta[name="theme-color"]')?.remove();
    themeMetaCreated.current = false;
    return;
  }

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (snapshot.themeMeta) {
    if (snapshot.themeMetaContent != null) {
      snapshot.themeMeta.setAttribute("content", snapshot.themeMetaContent);
    } else {
      snapshot.themeMeta.removeAttribute("content");
    }
    return;
  }
  meta?.remove();
}

/** Durée de la validation « Devis créé » (même ordre de grandeur que « Devis envoyé »). */
const DEVIS_CREATED_VISIBLE_MS = 1100;

function DevisCreatedSheetHud({
  subtitle,
  onDismissComplete,
}: {
  subtitle: string;
  onDismissComplete: () => void;
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const hide = window.setTimeout(
      () => setVisible(false),
      DEVIS_CREATED_VISIBLE_MS,
    );
    return () => window.clearTimeout(hide);
  }, []);

  /* AD-95 · même validation que l'envoi d'un devis : pastille verte, coche dessinée, titre + numéro. */
  return (
    <div className="nouveau-doc__create-hud" role="status" aria-live="polite">
      <AnimatePresence onExitComplete={onDismissComplete}>
        {visible ? (
          <EnvoiSuccessView
            key="devis-created"
            kind="devis"
            title="Devis créé"
            subtitle={subtitle}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function applyKeyboardPageChrome(themeMetaCreated: { current: boolean }): void {
  setTopColor(KEYBOARD_PAGE_BG, 0);
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
    themeMetaCreated.current = true;
  }
  meta.setAttribute("content", KEYBOARD_PAGE_BG);
}

export function NouveauDoc({
  type,
  mode = "create",
  sourceId,
  onClose,
  onCreated,
  onDevisCreateWillClose,
  onSaved,
}: NouveauDocProps) {
  /* AD-110 · Monnaie du document : symbole et format des montants (jamais de conversion des prix saisis). */
  const [currency, setCurrency] = useState<DocCurrency>(DEFAULT_DOC_CURRENCY);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const fmtMontant = useCallback((n: number) => formatMontantFr(n, currency), [currency]);
  const title = useMemo(() => {
    if (mode === "edit") {
      return type === "devis" ? "Modifier le devis" : "Modifier la facture";
    }
    return type === "devis" ? "Nouveau devis" : "Nouvelle facture";
  }, [mode, type]);
  const submitLabel = mode === "edit" ? "Enregistrer" : "Créer";
  const keyboardHeight = useKeyboardInset(true);
  const mainScrollPad = nouveauDocKeyboardScrollStyle(keyboardHeight);
  const reduceMotion = useReducedMotion() ?? false;
  const pushTransition = motionTransitionStandard(reduceMotion);
  const seedAppliedRef = useRef(false);
  const factureSourceDevisRef = useRef<{
    id?: string;
    number?: string;
  }>({});

  useEffect(() => {
    seedNumerotationFromExisting([
      ...listDevisNumbers(),
      ...listFactureNumbers(),
    ]);
  }, []);

  const pageChromeRef = useRef<PageChromeSnapshot | null>(null);
  const themeMetaCreatedRef = useRef(false);
  const keyboardChromeActiveRef = useRef(false);
  const closeChromeRestoredRef = useRef(false);

  const beginCloseChromeRestore = useCallback(() => {
    if (closeChromeRestoredRef.current) return;
    closeChromeRestoredRef.current = true;
    keyboardChromeActiveRef.current = false;
    const snapshot = pageChromeRef.current;
    if (snapshot) restorePageChrome(snapshot, themeMetaCreatedRef);
  }, []);

  const requestCloseAnimated = useCallback(() => {
    const closeBtn = document.querySelector<HTMLButtonElement>(
      "body[data-akno-facturation-nouveau-doc] .modal-sheet-close",
    );
    if (closeBtn) {
      closeBtn.click();
      return;
    }
    beginCloseChromeRestore();
    onClose();
  }, [beginCloseChromeRestore, onClose]);

  const requestClose = requestCloseAnimated;

  useEffect(() => {
    const snapshot = snapshotPageChrome();
    pageChromeRef.current = snapshot;

    const onFocusIn = (event: globalThis.FocusEvent) => {
      if (closeChromeRestoredRef.current) return;
      if (!isEditableField(event.target as Element)) return;
      if (keyboardChromeActiveRef.current) return;
      keyboardChromeActiveRef.current = true;
      applyKeyboardPageChrome(themeMetaCreatedRef);
    };

    const maybeRestoreFromBlur = () => {
      if (closeChromeRestoredRef.current) return;
      if (!keyboardChromeActiveRef.current) return;
      if (isEditableField(document.activeElement)) return;
      keyboardChromeActiveRef.current = false;
      restorePageChrome(snapshot, themeMetaCreatedRef);
    };

    const onFocusOut = () => {
      requestAnimationFrame(maybeRestoreFromBlur);
    };

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    const sheet = document.querySelector<HTMLElement>(".modal-sheet");
    let dismissRaf = 0;
    let dismissRestored = false;
    const watchSheetDismiss = () => {
      if (dismissRestored || !sheet) return;
      const transform = sheet.style.transform;
      const closing = transform.includes("100%");
      const match = transform.match(/translate3d\(0,\s*([\d.]+)px/);
      const offsetY = match ? Number.parseFloat(match[1]) : 0;
      if (closing || offsetY >= 28) {
        dismissRestored = true;
        beginCloseChromeRestore();
        return;
      }
      dismissRaf = requestAnimationFrame(watchSheetDismiss);
    };
    dismissRaf = requestAnimationFrame(watchSheetDismiss);

    return () => {
      cancelAnimationFrame(dismissRaf);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      if (!closeChromeRestoredRef.current) {
        restorePageChrome(snapshot, themeMetaCreatedRef);
      }
    };
  }, [beginCloseChromeRestore]);

  const [clientName, setClientName] = useState<string | null>(null);
  const [clientSnapshot, setClientSnapshot] =
    useState<DevisClientSnapshot | null>(null);
  const [clientDetailsByName, setClientDetailsByName] = useState<
    Record<string, SelectedClientDetails>
  >({});
  const [chantierName, setChantierName] = useState<string | null>(null);
  const [subject, setSubject] = useState("");
  const [validityDays, setValidityDays] = useState(30);
  const [factureKind, setFactureKind] = useState<FactureDocKind>("acompte");
  const [dueIso, setDueIso] = useState(defaultDueIso);

  const [sections, setSections] = useState<LineSection[]>([
    { id: DEFAULT_SECTION_ID, title: "" },
  ]);
  const [activeSectionId, setActiveSectionId] = useState(DEFAULT_SECTION_ID);
  const [lines, setLines] = useState<LocalLine[]>([]);
  const [remise, setRemise] = useState<RemiseState>({ mode: "percent", value: 0 });
  const [acomptePercent, setAcomptePercent] = useState(0);
  /** TVA des nouvelles lignes : 20 %, ou 0 % si l'entreprise est en « TVA non applicable » (art. 293 B). */
  const [defaultLineTva, setDefaultLineTva] = useState<LineTva>(20);

  const [enteringLineIds, setEnteringLineIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [sectionPickOpen, setSectionPickOpen] = useState(false);
  const [chantierOpen, setChantierOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [validityOpen, setValidityOpen] = useState(false);
  const [remiseOpen, setRemiseOpen] = useState(false);
  const [acompteOpen, setAcompteOpen] = useState(false);
  const [pushScreen, setPushScreen] = useState<PushScreen | null>(null);

  /* Facturation · la feuille et son contenu ne défilent jamais eux-mêmes (seul
     .nouveau-doc__scroll défile) : on annule tout défilement parasite de .modal-sheet
     (focus, scrollIntoView), qui faisait remonter et coupait l'en-tête. */
  useEffect(() => {
    const reset = (event: Event) => {
      const el = event.currentTarget as HTMLElement;
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
    };
    const bound = new Set<HTMLElement>();
    const bind = () => {
      document
        .querySelectorAll<HTMLElement>(
          ".modal-sheet:has(.nouveau-doc), .modal-sheet:has(.nouveau-doc-subsheet)",
        )
        .forEach((sheet) => {
          const content = sheet.querySelector<HTMLElement>(":scope > .modal-sheet-content");
          for (const el of [sheet, content]) {
            if (!el || bound.has(el)) continue;
            bound.add(el);
            el.addEventListener("scroll", reset, { passive: true });
            if (el.scrollTop !== 0) el.scrollTop = 0;
          }
        });
    };
    bind();
    const observer = new MutationObserver(bind);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      bound.forEach((el) => el.removeEventListener("scroll", reset));
    };
  }, []);
  const [successHud, setSuccessHud] = useState<{ title: string } | null>(null);
  const [devisCreateHud, setDevisCreateHud] = useState<{
    id: string;
    subtitle: string;
  } | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createValidation, setCreateValidation] = useState<{
    client?: boolean;
    lines?: boolean;
  }>({});

  const handleDevisCreateHudDismissed = useCallback(() => {
    if (!devisCreateHud) return;
    onDevisCreateWillClose?.(devisCreateHud.id);
    setDevisCreateHud(null);
    requestCloseAnimated();
  }, [devisCreateHud, onDevisCreateWillClose, requestCloseAnimated]);

  const [lineCanSubmit, setLineCanSubmit] = useState(false);
  const mentionFocusRef = useRef<HTMLTextAreaElement>(null);
  const sectionFocusRef = useRef<HTMLInputElement>(null);
  const lineDesignationRef = useRef<HTMLTextAreaElement>(null);
  const lineEditorApi = useRef({ save: () => {}, canSubmit: false });
  const apercuShareRef = useRef<(() => void) | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement>(null);

  const [docPhotos, setDocPhotos] = useState<DocPhoto[]>([]);
  const [photoMenuId, setPhotoMenuId] = useState<string | null>(null);
  const [linesAddMenu, setLinesAddMenu] = useState<LinesAddMenuState | null>(
    null,
  );
  const addLineRowRef = useRef<HTMLButtonElement>(null);
  const [photoCaptionId, setPhotoCaptionId] = useState<string | null>(null);
  const [photoCaptionDraft, setPhotoCaptionDraft] = useState("");

  const [paymentForm, setPaymentForm] = useState(defaultPaymentConditionsForm);
  const [devisMentionsForm, setDevisMentionsForm] = useState(defaultDevisMentionsForm);
  const [penaltiesForm, setPenaltiesForm] = useState(defaultPenaltiesForm);
  const [clientNote, setClientNote] = useState(
    () => readMentionsDefaults().clientNote,
  );
  const [billingOptions, setBillingOptions] = useState<DocumentBillingOptions>(
    () => defaultBillingOptions(),
  );
  /* Devis : début prévu, durée estimée, déchets (pré-remplis avec ceux du dernier devis). Facture : nature de l'opération. */
  const [travauxDebut, setTravauxDebut] = useState("");
  const [travauxDuree, setTravauxDuree] = useState("");
  const [dechets, setDechets] = useState<DevisDechetsInfo>(
    () => (mode === "create" ? readDechetsDefaults() : null) ?? emptyDechets(),
  );
  const [factureNature, setFactureNature] = useState<FactureNature>("services");
  const [natureOpen, setNatureOpen] = useState(false);

  const paymentConditionsText = useMemo(
    () => buildPaymentConditionsText(paymentForm),
    [paymentForm],
  );
  const secondaryMentionsText = useMemo(
    () =>
      type === "devis"
        ? buildDevisMentionsText(devisMentionsForm, validityDays)
        : buildPenaltiesText(penaltiesForm),
    [devisMentionsForm, penaltiesForm, type, validityDays],
  );
  const totals = useMemo(
    () =>
      computeTotals(
        lines,
        remise,
        acomptePercent,
        type === "devis",
        billingOptions,
      ),
    [lines, remise, acomptePercent, type, billingOptions],
  );

  /* AD-110 · Convertisseur indicatif (non enregistré) : total TTC du devis en euros au taux du jour.
     undefined = chargement, null = taux indisponibles. */
  const [fx, setFx] = useState<FxRates | null | undefined>(() => peekFxRates() ?? undefined);
  const needsFx = type === "devis" && currency !== DEFAULT_DOC_CURRENCY;
  useEffect(() => {
    if (!needsFx || fx !== undefined) return;
    let alive = true;
    void loadFxRates().then((rates) => {
      if (alive) setFx(rates);
    });
    return () => {
      alive = false;
    };
  }, [needsFx, fx]);
  const fxRate = needsFx ? fx?.rates[currency] : undefined;
  const totalEuro = needsFx ? toEuro(totals.totalTtc, currency, fx ?? null) : null;

  const paymentConditionsForSave = useMemo(() => {
    let text = paymentConditionsText;
    if (
      type === "devis" &&
      billingOptions.autoliquidationTva &&
      !text.includes(AUTO_LIQUIDATION_LEGAL_MENTION)
    ) {
      text = text.trim()
        ? `${text.trim()}\n${AUTO_LIQUIDATION_LEGAL_MENTION}`
        : AUTO_LIQUIDATION_LEGAL_MENTION;
    }
    return text;
  }, [paymentConditionsText, billingOptions.autoliquidationTva, type]);

  const applyDevisSeed = useCallback((seed: DevisNouveauDocSeed) => {
    setClientName(seed.clientName);
    setClientSnapshot(
      seed.client ??
        clientSnapshotForName(seed.clientName) ??
        null,
    );
    setChantierName(seed.chantierName);
    setSubject(seed.subject);
    setValidityDays(seed.validityDays);
    setSections(
      seed.sections.length > 0
        ? seed.sections.map((s) => ({ id: s.id, title: s.title }))
        : [{ id: DEFAULT_SECTION_ID, title: "" }],
    );
    setActiveSectionId(seed.sections[0]?.id ?? DEFAULT_SECTION_ID);
    setLines(storedLinesToLocal(seed.editorLines));
    setRemise(seed.remise);
    setAcomptePercent(seed.acomptePercent);
    if (seed.paymentForm) setPaymentForm(seed.paymentForm);
    if (seed.devisMentionsForm) setDevisMentionsForm(seed.devisMentionsForm);
    setClientNote(seed.clientNote);
    setDocPhotos(seed.docPhotos);
    setBillingOptions(seed.billingOptions ?? defaultBillingOptions());
    setTravauxDebut(seed.travaux?.debut ?? "");
    setTravauxDuree(seed.travaux?.duree ?? "");
    setDechets(seed.travaux?.dechets ?? emptyDechets());
    setCurrency(normalizeDocCurrency(seed.currency));
  }, []);

  const applyFactureSeed = useCallback((seed: FactureNouveauDocSeed) => {
    setClientName(seed.clientName);
    setClientSnapshot(
      seed.client ??
        clientSnapshotForName(seed.clientName) ??
        null,
    );
    setChantierName(seed.chantierName);
    setSubject(seed.subject);
    setFactureKind(seed.docKind);
    setDueIso(seed.dueAtIso);
    setSections(
      seed.sections.length > 0
        ? seed.sections.map((s) => ({ id: s.id, title: s.title }))
        : [{ id: DEFAULT_SECTION_ID, title: "" }],
    );
    setActiveSectionId(seed.sections[0]?.id ?? DEFAULT_SECTION_ID);
    setLines(storedLinesToLocal(seed.editorLines));
    setRemise(seed.remise);
    if (seed.paymentForm) setPaymentForm(seed.paymentForm);
    if (seed.penaltiesForm) setPenaltiesForm(seed.penaltiesForm);
    setClientNote(seed.clientNote);
    setDocPhotos(seed.docPhotos);
    setBillingOptions(seed.billingOptions ?? defaultBillingOptions());
    setFactureNature(seed.nature ?? "services");
    setCurrency(normalizeDocCurrency(seed.currency));
    factureSourceDevisRef.current = {
      id: seed.sourceDevisId,
      number: seed.sourceDevisNumber,
    };
  }, []);

  useEffect(() => {
    if (seedAppliedRef.current) return;
    if (!sourceId || mode === "create") return;
    if (type === "devis") {
      const seed = getDevisNouveauDocSeed(sourceId);
      if (seed) {
        applyDevisSeed(seed);
        seedAppliedRef.current = true;
      }
    } else {
      const seed = getFactureNouveauDocSeed(sourceId);
      if (seed) {
        applyFactureSeed(seed);
        seedAppliedRef.current = true;
      }
    }
  }, [applyDevisSeed, applyFactureSeed, mode, sourceId, type]);

  /* Nouveau devis / nouvelle facture uniquement (jamais en modification / duplication) : valeurs par
     défaut de Facturation → Réglages. On ne remplace que les valeurs encore « d'usine ». */
  useEffect(() => {
    if (mode !== "create") return;
    let alive = true;
    void loadDevisCreationDefaults().then((d) => {
      if (!alive || !d) return;
      if (type === "devis") {
        setAcomptePercent((prev) => (prev === 0 ? d.acomptePct : prev));
        setValidityDays((prev) => (prev === 30 ? d.validiteJours : prev));
      } else {
        const factoryDue = defaultDueIso();
        setDueIso((prev) =>
          prev === factoryDue ? dueIsoInDays(d.delaiPaiementJours) : prev,
        );
      }
      const delayId = (
        { 0: "reception", 15: "15", 30: "30", 45: "45", 60: "60" } as Record<
          number,
          PaymentDelayId
        >
      )[d.delaiPaiementJours];
      if (delayId) {
        setPaymentForm((prev) => (prev.delayId === "30" ? { ...prev, delayId } : prev));
      }
      if (d.tvaNonApplicable) setDefaultLineTva(0);
    });
    return () => {
      alive = false;
    };
  }, [mode, type]);

  const canCreate = clientName != null && clientName.length > 0 && lines.length > 0;
  const canPreview = canCreate;

  const chantierAddress = useMemo(() => {
    if (!chantierName) return null;
    const c = readChantiersForPicker().find((ch) => ch.title === chantierName);
    return c?.adresse?.trim() || null;
  }, [chantierName]);

  const factureTypeLabel =
    FACTURE_KIND_OPTIONS.find((o) => o.id === factureKind)?.label ?? "Acompte";

  const selectedClientDisplay = useMemo(() => {
    if (clientSnapshot) {
      const phoneRaw = (clientSnapshot.phone ?? "").trim();
      return {
        name: clientSnapshot.name,
        initials: clientInitialsFromName(clientSnapshot.name),
        phone:
          phoneRaw.length > 0
            ? formatPhonePairs(phoneRaw) || phoneRaw
            : "",
        email: clientSnapshot.email?.trim() ?? "",
        address: formatClientSnapshotAddress(clientSnapshot),
      };
    }
    if (!clientName) return null;
    return resolveSelectedClientDisplay(clientName, clientDetailsByName);
  }, [clientDetailsByName, clientName, clientSnapshot]);

  const openContacts = useCallback(() => {
    blurActiveElement();
    setPushScreen({ kind: "clients" });
  }, []);

  const openNewClient = useCallback(() => {
    blurActiveElement();
    setPushScreen({ kind: "newClient" });
  }, []);

  const closeNewClientPush = useCallback(() => {
    requestAnimationFrame(() => setPushScreen(null));
  }, []);

  const handleNewClientSave = useCallback((draft: NewClientDraft) => {
    const { id, name } = appendUserContactFromDraft(draft);
    const snapshot: DevisClientSnapshot = {
      contactId: id,
      name,
      phone: draft.phone.trim() || undefined,
      email: draft.email.trim() || undefined,
      address: draft.address.trim() || undefined,
      ...(draft.pro ? { pro: true as const } : {}),
      ...(draft.pro && draft.siren ? { siren: draft.siren } : {}),
    };
    registerUserClientProfile(snapshot);
    if (draft.pro) void saveClientPro(id, { pro: true, siren: draft.siren });
    setClientDetailsByName((prev) => ({
      ...prev,
      [name]: {
        phone: draft.phone.trim() || undefined,
        email: draft.email.trim() || undefined,
        address: draft.address.trim() || undefined,
      },
    }));
    setClientSnapshot(snapshot);
    setClientName(name);
    setSuccessHud({ title: "Client créé" });
  }, []);

  const selectedPickerContactId = useMemo(() => {
    if (clientSnapshot?.contactId) return clientSnapshot.contactId;
    if (clientName) return resolveContactIdByName(clientName) ?? null;
    return null;
  }, [clientName, clientSnapshot]);

  const selectClientFromPicker = useCallback((contactId: string) => {
    const snap = getClientSnapshotByContactId(contactId);
    if (snap) {
      setClientSnapshot(snap);
      setClientName(snap.name);
    } else {
      const row = listAllContactRows().find((r) => r.id === contactId);
      if (row) {
        setClientName(row.name);
        setClientSnapshot(null);
      }
    }
    requestAnimationFrame(() => setPushScreen(null));
  }, []);

  const remiseLabel =
    remise.value <= 0
      ? "Aucune"
      : remise.mode === "percent"
        ? `${remise.value} %`
        : fmtMontant(remise.value);

  const addLinesFromArticles = useCallback(
    (articles: ArticlePrix[]) => {
      if (articles.length === 0) return;
      const newIds: string[] = [];
      setLines((prev) => {
        const additions = articles.map((article) => {
          const id = newLineId();
          newIds.push(id);
          return {
            id,
            sectionId: activeSectionId,
            articleId: article.id,
            designation: article.nom,
            quantity: 1,
            unitPriceHt: article.prixVenteHt,
            tva: (defaultLineTva === 0 ? 0 : article.tva) as LineTva,
            unite: article.unite,
          };
        });
        return [...prev, ...additions];
      });
      setEnteringLineIds((prev) => new Set([...prev, ...newIds]));
    },
    [activeSectionId, defaultLineTva],
  );

  const handleEditLine = useCallback((line: LocalLine) => {
    setPushScreen({ kind: "line", isNew: false, line });
  }, []);

  const handleDeleteLine = useCallback((lineId: string) => {
    setLines((prev) => prev.filter((l) => l.id !== lineId));
  }, []);

  const handleLineEnterAnimationComplete = useCallback((lineId: string) => {
    setEnteringLineIds((prev) => {
      if (!prev.has(lineId)) return prev;
      const next = new Set(prev);
      next.delete(lineId);
      return next;
    });
  }, []);

  const openLinesFromLibrary = useCallback(() => {
    blurActiveElement();
    setPushScreen({ kind: "library", selectedIds: [] });
  }, []);

  const openNewFreeLine = useCallback(() => {
    setPushScreen({
      kind: "line",
      isNew: true,
      line: {
        id: newLineId(),
        sectionId: activeSectionId,
        articleId: null,
        designation: "",
        quantity: 1,
        unitPriceHt: 0,
        tva: defaultLineTva,
        unite: "u",
      },
    });
  }, [activeSectionId, defaultLineTva]);

  const openNewSectionEditor = useCallback(() => {
    setPushScreen({ kind: "section", draft: "" });
  }, []);

  const openLinesAddMenu = useCallback(() => {
    blurActiveElement();
    const el = addLineRowRef.current;
    if (!el) {
      setLinesAddMenu({ mode: "sheet" });
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      setLinesAddMenu({ mode: "sheet" });
      return;
    }
    setLinesAddMenu({
      mode: "popover",
      anchor: {
        top: rect.top,
        left: rect.left,
        width: rect.width,
      },
    });
  }, []);

  const handleSubjectCommit = useCallback((next: string) => {
    setSubject(next);
  }, []);

  const toggleLibraryArticle = useCallback((articleId: string) => {
    setPushScreen((prev) => {
      if (!prev || prev.kind !== "library") return prev;
      const selected = prev.selectedIds.includes(articleId);
      return {
        ...prev,
        selectedIds: selected
          ? prev.selectedIds.filter((id) => id !== articleId)
          : [...prev.selectedIds, articleId],
      };
    });
  }, []);

  const confirmNewSectionFromDraft = useCallback((draft: string) => {
    const t = draft.trim();
    if (!t) return;
    const id = newSectionId();
    setSections((prev) => [...prev, { id, title: t }]);
    setActiveSectionId(id);
  }, []);

  const popPush = useCallback(() => {
    blurActiveElement();
    apercuShareRef.current = null;
    requestAnimationFrame(() => setPushScreen(null));
  }, []);

  const registerApercuShare = useCallback((share: (() => void) | null) => {
    apercuShareRef.current = share;
  }, []);

  const handlePhotoFiles = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList?.length) return;
      const slots = DOC_PHOTO_MAX - docPhotos.length;
      if (slots <= 0) return;
      const picked = Array.from(fileList).slice(0, slots);
      const next: DocPhoto[] = [];
      for (const file of picked) {
        const compressed = await compressDocPhoto(file);
        if (compressed) next.push(compressed);
      }
      if (next.length > 0) {
        setDocPhotos((prev) => [...prev, ...next].slice(0, DOC_PHOTO_MAX));
      }
      if (photoFileInputRef.current) photoFileInputRef.current.value = "";
    },
    [docPhotos.length],
  );

  const openPhotoCaptionEditor = useCallback(
    (id: string) => {
      const ph = docPhotos.find((p) => p.id === id);
      setPhotoMenuId(null);
      setPhotoCaptionId(id);
      setPhotoCaptionDraft(ph?.caption ?? "");
    },
    [docPhotos],
  );

  const savePhotoCaption = useCallback(() => {
    if (!photoCaptionId) return;
    const caption = photoCaptionDraft.trim();
    setDocPhotos((prev) =>
      prev.map((p) => (p.id === photoCaptionId ? { ...p, caption } : p)),
    );
    setPhotoCaptionId(null);
    setPhotoCaptionDraft("");
  }, [photoCaptionDraft, photoCaptionId]);

  const deletePhoto = useCallback((id: string) => {
    setDocPhotos((prev) => prev.filter((p) => p.id !== id));
    setPhotoMenuId(null);
  }, []);

  const handleLineEditorState = useCallback(
    (state: { save: () => void; canSubmit: boolean }) => {
      lineEditorApi.current = state;
      setLineCanSubmit(state.canSubmit);
    },
    [],
  );

  const persistLineFromPush = useCallback((next: LocalLine) => {
    setLines((prev) => {
      const exists = prev.some((l) => l.id === next.id);
      if (exists) return prev.map((l) => (l.id === next.id ? next : l));
      return [...prev, next];
    });
  }, []);

  const pushNavTitle = useMemo(() => {
    if (!pushScreen) return "";
    if (pushScreen.kind === "preview") return "Aperçu";
    if (pushScreen.kind === "mention") return pushScreen.title;
    if (pushScreen.kind === "section") return "Nouvelle section";
    if (pushScreen.kind === "newClient") return "";
    if (pushScreen.kind === "clients") return "Clients";
    if (pushScreen.kind === "library") return "Bibliothèque";
    if (pushScreen.kind === "line") {
      return lines.some((l) => l.id === pushScreen.line.id)
        ? "Modifier la ligne"
        : "Ligne libre";
    }
    return "";
  }, [lines, pushScreen]);

  const pushOkDisabled = useMemo(() => {
    if (!pushScreen) return true;
    if (pushScreen.kind === "preview") return true;
    if (pushScreen.kind === "clients") return true;
    if (pushScreen.kind === "section") return pushScreen.draft.trim().length === 0;
    if (pushScreen.kind === "line") return !lineCanSubmit;
    if (pushScreen.kind === "newClient") return true;
    if (pushScreen.kind === "library") {
      return pushScreen.selectedIds.length === 0;
    }
    return false;
  }, [lineCanSubmit, pushScreen]);

  const confirmPush = useCallback(() => {
    if (!pushScreen || pushOkDisabled) return;
    blurActiveElement();
    if (pushScreen.kind === "mention") {
      if (pushScreen.field === "payment") {
        setPaymentForm(pushScreen.payment);
      } else if (pushScreen.field === "secondary") {
        if (type === "devis") {
          setDevisMentionsForm(pushScreen.devisMentions);
        } else {
          setPenaltiesForm(pushScreen.penalties);
        }
      } else if (pushScreen.field === "dechets") {
        setDechets(pushScreen.dechets);
        writeDechetsDefaults(pushScreen.dechets);
      } else {
        setClientNote(pushScreen.note);
      }
    } else if (pushScreen.kind === "section") {
      confirmNewSectionFromDraft(pushScreen.draft);
    } else if (pushScreen.kind === "line") {
      lineEditorApi.current.save();
    } else if (pushScreen.kind === "library") {
      const catalog = readPrixCatalog();
      const byId = new Map(catalog.articles.map((a) => [a.id, a]));
      const articles = pushScreen.selectedIds
        .map((id) => byId.get(id))
        .filter((a): a is ArticlePrix => a != null);
      addLinesFromArticles(articles);
    }
    requestAnimationFrame(() => setPushScreen(null));
  }, [
    addLinesFromArticles,
    confirmNewSectionFromDraft,
    pushOkDisabled,
    pushScreen,
    type,
  ]);

  const librarySelectionCount = useMemo(() => {
    if (pushScreen?.kind !== "library") return 0;
    return pushScreen.selectedIds.length;
  }, [pushScreen]);

  const toDraftLines = (): (DevisDraftLineInput & FactureDraftLineInput)[] =>
    lines.map((l) => ({
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tva,
      sectionId: l.sectionId,
    }));

  const toStoreSections = (): (DevisLineSectionInput & FactureLineSectionInput)[] =>
    sections
      .filter((s) => s.title.trim().length > 0)
      .map((s) => ({ id: s.id, title: s.title }));

  const toDevisTotalsInput = (): DevisDraftTotalsInput => ({
    totalHtBrut: totals.totalHtBrut,
    totalHtNet: totals.totalHtNet,
    tvaByRate: {
      "20": totals.tvaByRate["20"] ?? 0,
      "10": totals.tvaByRate["10"] ?? 0,
      "5.5": totals.tvaByRate["5.5"] ?? 0,
    },
    totalTtc: totals.totalTtc,
    acompteAmount: totals.acompteAmount,
    netAPayer: totals.netAPayer,
  });

  const toFactureTotalsInput = (): FactureDraftTotalsInput => ({
    totalHtBrut: totals.totalHtBrut,
    totalHtNet: totals.totalHtNet,
    tvaByRate: {
      "20": totals.tvaByRate["20"] ?? 0,
      "10": totals.tvaByRate["10"] ?? 0,
      "5.5": totals.tvaByRate["5.5"] ?? 0,
    },
    totalTtc: totals.totalTtc,
  });

  const buildDevisEditorSnapshot = (): DevisEditorSnapshot => ({
    editorLines: lines.map((l) => ({
      id: l.id,
      sectionId: l.sectionId,
      articleId: l.articleId,
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tva,
      unite: l.unite,
    })),
    paymentForm,
    devisMentionsForm,
    docPhotos,
    clientNote,
  });

  const buildFactureEditorSnapshot = (): FactureEditorSnapshot => ({
    editorLines: lines.map((l) => ({
      id: l.id,
      sectionId: l.sectionId,
      articleId: l.articleId,
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tva,
      unite: l.unite,
    })),
    paymentForm,
    penaltiesForm,
    docPhotos,
    clientNote,
  });

  const handleCreate = async () => {
    if (createBusy) return;
    setCreateError(null);
    const missing: { client?: boolean; lines?: boolean } = {};
    if (!clientName?.trim()) missing.client = true;
    if (lines.length === 0) missing.lines = true;
    if (missing.client || missing.lines) {
      setCreateValidation(missing);
      const parts: string[] = [];
      if (missing.client) parts.push("choisissez un client");
      if (missing.lines) parts.push("ajoutez au moins une ligne");
      setCreateError(
        `Pour créer le document, ${parts.join(" et ")}.`,
      );
      return;
    }
    setCreateValidation({});
    const name = clientName!.trim();
    setCreateBusy(true);
    try {
    const draftLines = toDraftLines();
    const storeSections = toStoreSections();
    if (type === "devis") {
      const base = {
        clientName: name,
        client: clientSnapshot ?? undefined,
        chantierName,
        subject,
        validityDays,
        lines: draftLines,
        sections: storeSections,
        remise: remise as { mode: DevisRemiseMode; value: number },
        acomptePercent,
        totals: toDevisTotalsInput(),
        mentions: {
          paymentConditions: paymentConditionsForSave,
          devisMentions: secondaryMentionsText,
          clientNote,
          photos: docPhotos,
        } as unknown as DevisDraftMentions,
        editorSnapshot: buildDevisEditorSnapshot(),
        billingOptions,
        travaux: { debut: travauxDebut || undefined, duree: travauxDuree, dechets },
        currency,
      };
      writeDechetsDefaults(dechets);
      if (mode === "edit" && sourceId) {
        const persisted = await updateDevisDraftPersisted(sourceId, base);
        if (!persisted.ok) {
          setCreateError(persisted.error);
          return;
        }
        onSaved?.(sourceId);
        requestClose();
        return;
      }
      const persisted = await addDevisDraftPersisted(base);
      if (!persisted.ok) {
        setCreateError(persisted.error);
        return;
      }
      const id = persisted.id;
      if (mode !== "edit" && onDevisCreateWillClose) {
        const number = getDevisDetail(id)?.number ?? "";
        setDevisCreateHud({ id, subtitle: number });
        return;
      }
      if (onCreated) onCreated(id);
      else requestClose();
      return;
    } else {
      const base = {
        clientName: name,
        client: clientSnapshot ?? undefined,
        chantierName,
        subject,
        docKind: factureKind,
        dueAt: dueIso,
        lines: draftLines,
        sections: storeSections,
        remise: remise as { mode: FactureRemiseMode; value: number },
        totals: toFactureTotalsInput(),
        mentions: {
          paymentConditions: paymentConditionsText,
          latePenalties: secondaryMentionsText,
          clientNote,
          photos: docPhotos,
        } as unknown as FactureDraftMentions,
        editorSnapshot: buildFactureEditorSnapshot(),
        sourceDevisId: factureSourceDevisRef.current.id,
        sourceDevisNumber: factureSourceDevisRef.current.number,
        billingOptions,
        nature: factureNature,
        currency,
      };
      if (mode === "edit" && sourceId) {
        if (updateFactureFromDraft(sourceId, base)) {
          onSaved?.(sourceId);
          requestClose();
        }
        return;
      }
      const id = addFactureDraft(base);
      if (onCreated) onCreated(id);
      else requestClose();
      return;
    }
    } finally {
      setCreateBusy(false);
    }
  };

  const sectionBlocks = useMemo(() => {
    const ordered = sections.filter(
      (s) => s.id === DEFAULT_SECTION_ID || s.title.trim().length > 0,
    );
    const withLines = ordered.filter((s) =>
      lines.some((l) => l.sectionId === s.id),
    );
    const use = withLines.length > 0 ? withLines : ordered.slice(0, 1);
    return use.map((section) => ({
      section,
      lines: lines.filter((l) => l.sectionId === section.id),
      subtotalHt: lines
        .filter((l) => l.sectionId === section.id)
        .reduce((acc, l) => acc + lineHt(l), 0),
    }));
  }, [sections, lines]);

  return (
    <NouveauDocKeyboardHeightContext.Provider value={keyboardHeight}>
    <DocCurrencyContext.Provider value={currency}>
    <>
      <style>{STYLES}</style>
      <div
        className="nouveau-doc"
        onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
        onFocusCapture={onNouveauDocFieldFocusCapture}
      >
        {devisCreateHud ? (
          <DevisCreatedSheetHud
            subtitle={devisCreateHud.subtitle}
            onDismissComplete={handleDevisCreateHudDismissed}
          />
        ) : null}
        <header
          className={`nouveau-doc__nav${pushScreen ? " nouveau-doc__nav--push" : ""}${pushScreen?.kind === "clients" ? " nouveau-doc__nav--push-clients" : ""}`}
          aria-label={pushScreen ? pushNavTitle : title}
        >
          {pushScreen ? (
            <>
              <div className="nouveau-doc__nav-slot--leading">
                <button
                  type="button"
                  className="nouveau-doc__nav-back"
                  aria-label="Retour"
                  onClick={popPush}
                >
                  <ChevronLeftIcon
                    className="nouveau-doc__nav-back__icon"
                    aria-hidden
                  />
                </button>
              </div>
              <h1 className="nouveau-doc__nav-title">{pushNavTitle}</h1>
              {pushScreen.kind === "preview" ? (
                <button
                  type="button"
                  className="nouveau-doc__nav-btn nouveau-doc__nav-btn--share"
                  aria-label="Partager"
                  onClick={() => void apercuShareRef.current?.()}
                >
                  <SquareAndArrowUpIcon className="nouveau-doc__nav-share-icon" />
                </button>
              ) : pushScreen.kind === "clients" ? (
                <div
                  style={{
                    flex: "none",
                    display: "flex",
                    justifyContent: "flex-end",
                    minWidth: 76,
                    pointerEvents: "auto",
                  }}
                >
                  <button
                    type="button"
                    className="nouveau-doc__clients-add"
                    data-tour="mission-devis-new-client-picker"
                    aria-label="Nouveau client"
                    onClick={openNewClient}
                  >
                    <Plus size={22} strokeWidth={2.4} aria-hidden />
                  </button>
                </div>
              ) : pushScreen.kind === "newClient" ? (
                <div
                  style={{ flex: "none", minWidth: 52 }}
                  aria-hidden
                />
              ) : (
                <button
                  type="button"
                  className="nouveau-doc__nav-btn nouveau-doc__nav-btn--ok"
                  data-tour="mission-devis-line-ok"
                  disabled={pushOkDisabled}
                  onClick={confirmPush}
                >
                  {pushScreen.kind === "library"
                    ? librarySelectionCount > 0
                      ? `Ajouter (${librarySelectionCount})`
                      : "Ajouter"
                    : "OK"}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="nouveau-doc__nav-btn nouveau-doc__nav-btn--cancel"
                onClick={requestClose}
              >
                Annuler
              </button>
              <h1 className="nouveau-doc__nav-title">{title}</h1>
              <button
                type="button"
                className={`nouveau-doc__nav-btn nouveau-doc__nav-btn--create${createBusy ? " nouveau-doc__nav-btn--create--busy" : ""}`}
                data-tour="mission-devis-create"
                aria-busy={createBusy}
                onClick={() => void handleCreate()}
              >
                {submitLabel}
              </button>
            </>
          )}
        </header>

        <div className="nouveau-doc__stack">
          <motion.div
            className={`nouveau-doc__stack-root${pushScreen ? " nouveau-doc__stack-root--under" : ""}`}
            animate={motionPushUnderTarget(reduceMotion, Boolean(pushScreen))}
            transition={pushTransition}
            style={{
              willChange: pushScreen ? "transform, opacity" : undefined,
            }}
          >
            {createError && !pushScreen ? (
              <div
                className="nouveau-doc__create-banner"
                role="alert"
              >
                {createError}
              </div>
            ) : null}
            <div
              className={`nouveau-doc__scroll ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
              style={mainScrollPad}
              onFocusCapture={onNouveauDocFieldFocusCapture}
              onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
            >
          <p
            className={`nouveau-doc__section-label${createValidation.client ? " nouveau-doc__section-label--invalid" : ""}`}
          >
            Client
          </p>
          {selectedClientDisplay ? (
            <motion.div
              key={clientSnapshot?.contactId ?? selectedClientDisplay.name}
              className="nouveau-doc__client-selected"
              initial={
                reduceMotion
                  ? { opacity: 0 }
                  : { opacity: 0, y: MOTION_APPEAR_OFFSET_Y }
              }
              animate={{ opacity: 1, y: 0 }}
              transition={MOTION_SPRING_SOFT}
            >
              <div className="nouveau-doc__card">
                <button
                  type="button"
                  className="nouveau-doc__client-card"
                  onClick={openContacts}
                >
                  <span
                    className="nouveau-doc__client-avatar"
                    aria-hidden
                  >
                    {selectedClientDisplay.initials}
                  </span>
                  <span className="nouveau-doc__client-body">
                    <span className="nouveau-doc__client-name">
                      {selectedClientDisplay.name}
                    </span>
                    {selectedClientDisplay.phone ? (
                      <span className="nouveau-doc__client-meta">
                        {selectedClientDisplay.phone}
                      </span>
                    ) : null}
                    {selectedClientDisplay.email ? (
                      <span className="nouveau-doc__client-meta">
                        {selectedClientDisplay.email}
                      </span>
                    ) : null}
                    {selectedClientDisplay.address ? (
                      <span className="nouveau-doc__client-meta">
                        {selectedClientDisplay.address}
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight
                    size={20}
                    strokeWidth={2.2}
                    className="nouveau-doc__row-chevron"
                  />
                </button>
                <div className="nouveau-doc__sep" />
                <button
                  type="button"
                  className="nouveau-doc__client-change"
                  onClick={openContacts}
                >
                  Changer de client
                </button>
              </div>
            </motion.div>
          ) : (
            <div
              className={`nouveau-doc__card${createValidation.client ? " nouveau-doc__card--invalid" : ""}`}
            >
              <button
                type="button"
                className="nouveau-doc__row"
                data-tour="mission-devis-client"
                onClick={openContacts}
              >
                <span className="nouveau-doc__row-label">Choisir un client</span>
                <ChevronRight
                  size={20}
                  strokeWidth={2.2}
                  className="nouveau-doc__row-chevron"
                />
              </button>
              <div className="nouveau-doc__sep" />
              <button
                type="button"
                className="nouveau-doc__link nouveau-doc__link--client"
                data-tour="mission-devis-new-client"
                onClick={openNewClient}
              >
                Nouveau client
              </button>
            </div>
          )}

          <p className="nouveau-doc__section-label">Objet</p>
          <div className="nouveau-doc__card">
            <SubjectInput value={subject} onCommit={handleSubjectCommit} />
          </div>

          <p className="nouveau-doc__section-label">Infos</p>
          <div className="nouveau-doc__card">
            {type === "devis" ? (
              <>
                <div className="nouveau-doc__sep" />
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() => {
                    blurActiveElement();
                    setValidityOpen(true);
                  }}
                >
                  <span className="nouveau-doc__row-label">Validité</span>
                  <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                    {validityDays} jours
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
                <div className="nouveau-doc__sep" />
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() => {
                    blurActiveElement();
                    setCurrencyOpen(true);
                  }}
                >
                  <span className="nouveau-doc__row-label">Monnaie</span>
                  <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                    {DOC_CURRENCY_SHORT[currency]}
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
                {currency !== DEFAULT_DOC_CURRENCY ? (
                  <>
                    <div className="nouveau-doc__sep" />
                    <div className="nouveau-doc__row nouveau-doc__row--static">
                      <span className="nouveau-doc__row-label">
                        ≈ en euros
                        {fxRate ? (
                          <span className="nouveau-doc__fx-note">
                            1 € = {formatFxRate(fxRate)} {docCurrencySymbol(currency)} · taux du{" "}
                            {formatFxDate(fx?.dates?.[currency] ?? fx?.date ?? "")}
                          </span>
                        ) : null}
                      </span>
                      <span
                        className={`nouveau-doc__row-value${totalEuro != null ? " nouveau-doc__row-value--set" : ""}`}
                      >
                        {fx === undefined
                          ? "…"
                          : totalEuro != null
                            ? formatMontantFr(totalEuro)
                            : "Taux indisponible"}
                      </span>
                    </div>
                  </>
                ) : null}
                <div className="nouveau-doc__sep" />
                <label className="nouveau-doc__row" style={{ position: "relative" }}>
                  <span className="nouveau-doc__row-label">Début des travaux</span>
                  <span
                    className={`nouveau-doc__row-value${travauxDebut ? " nouveau-doc__row-value--set" : ""}`}
                  >
                    {travauxDebut ? formatDebutTravaux(travauxDebut) : "Optionnel"}
                  </span>
                  <input
                    type="date"
                    value={travauxDebut}
                    aria-label="Date de début prévue des travaux"
                    onChange={(e) => setTravauxDebut(e.target.value)}
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      margin: 0,
                      padding: 0,
                      border: "none",
                      opacity: 0,
                    }}
                  />
                </label>
                <div className="nouveau-doc__sep" />
                <label className="nouveau-doc__row">
                  <span className="nouveau-doc__row-label">Durée estimée</span>
                  <input
                    type="text"
                    className="nouveau-doc__field-input"
                    value={travauxDuree}
                    onChange={(e) => setTravauxDuree(e.target.value)}
                    placeholder="Ex. 3 jours"
                    name="devis-duree-travaux"
                    autoComplete="off"
                    autoCapitalize="none"
                    enterKeyHint="done"
                  />
                </label>
              </>
            ) : (
              <>
                <div className="nouveau-doc__sep" />
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() => {
                    blurActiveElement();
                    setTypeOpen(true);
                  }}
                >
                  <span className="nouveau-doc__row-label">Type</span>
                  <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                    {factureTypeLabel}
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
                <div className="nouveau-doc__sep" />
                <label className="nouveau-doc__row">
                  <span className="nouveau-doc__row-label">Échéance</span>
                  <input
                    type="date"
                    className="nouveau-doc__field-input"
                    value={dueIso}
                    onChange={(e) => setDueIso(e.target.value)}
                  />
                </label>
                <div className="nouveau-doc__sep" />
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() => {
                    blurActiveElement();
                    setNatureOpen(true);
                  }}
                >
                  <span className="nouveau-doc__row-label">Nature</span>
                  <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                    {factureNatureShortLabel(factureNature)}
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
              </>
            )}
          </div>

          <p className="nouveau-doc__section-label">Chantier</p>
          <div className="nouveau-doc__card">
            <button
              type="button"
              className="nouveau-doc__row"
              onClick={() => {
                blurActiveElement();
                setChantierOpen(true);
              }}
            >
              <span className="nouveau-doc__row-label">Lier un chantier</span>
              <span
                className={`nouveau-doc__row-value${chantierName ? " nouveau-doc__row-value--set" : ""}`}
              >
                {chantierName ?? "Optionnel"}
              </span>
              <ChevronRight size={20} className="nouveau-doc__row-chevron" />
            </button>
          </div>

          <p
            className={`nouveau-doc__section-label${createValidation.lines ? " nouveau-doc__section-label--invalid" : ""}`}
          >
            Lignes
          </p>
          <div className="nouveau-doc__card">
            {(() => {
              let needSep = false;
              const nodes: ReactNode[] = [];
              for (const { section, lines: secLines } of sectionBlocks) {
                if (section.title.trim() && secLines.length > 0) {
                  if (needSep) {
                    nodes.push(
                      <div
                        key={`sep-head-${section.id}`}
                        className="nouveau-doc__sep"
                      />,
                    );
                  }
                  nodes.push(
                    <div
                      key={`head-${section.id}`}
                      className="nouveau-doc__section-head nouveau-doc__section-head--group"
                    >
                      {section.title}
                    </div>,
                  );
                  needSep = true;
                }
                for (const line of secLines) {
                  if (needSep) {
                    nodes.push(
                      <div key={`sep-${line.id}`} className="nouveau-doc__sep" />,
                    );
                  }
                  nodes.push(
                    <NouveauDocLineItem
                      key={line.id}
                      line={line}
                      isEntering={enteringLineIds.has(line.id)}
                      onEditLine={handleEditLine}
                      onDeleteLine={handleDeleteLine}
                      onEnterAnimationComplete={handleLineEnterAnimationComplete}
                    />,
                  );
                  needSep = true;
                }
              }
              return nodes;
            })()}
            {sections.filter((s) => s.title).length > 0 ? (
              <>
                {lines.length > 0 ? <div className="nouveau-doc__sep" /> : null}
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() => {
                    blurActiveElement();
                    setSectionPickOpen(true);
                  }}
                >
                  <span className="nouveau-doc__row-label">Section active</span>
                  <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                    {sections.find((s) => s.id === activeSectionId)?.title ||
                      "Général"}
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
              </>
            ) : null}
            {lines.length > 0 ||
            sections.filter((s) => s.title).length > 0 ? (
              <div className="nouveau-doc__sep" />
            ) : null}
            <button
              ref={addLineRowRef}
              type="button"
              className="nouveau-doc__add-line"
              data-tour="mission-devis-add-line"
              onClick={(event) => {
                event.stopPropagation();
                openLinesAddMenu();
              }}
            >
              <span className="nouveau-doc__add-line-plus" aria-hidden>
                <Plus size={14} strokeWidth={3} />
              </span>
              <span className="nouveau-doc__add-line-label">Ajouter une ligne</span>
            </button>
          </div>
          {sectionBlocks.map(({ section, lines: secLines, subtotalHt }) =>
            secLines.length > 0 ? (
              <div
                key={`sub-${section.id}`}
                className="nouveau-doc__section-sub nouveau-doc__section-sub--below-card"
              >
                Sous-total HT {fmtMontant(subtotalHt)}
              </div>
            ) : null,
          )}

          <p className="nouveau-doc__section-label">Photos</p>
          <div className="nouveau-doc__card">
            {docPhotos.length > 0 ? (
              <div className="nouveau-doc__photo-grid">
                {docPhotos.map((ph) => (
                  <button
                    key={ph.id}
                    type="button"
                    className="nouveau-doc__photo-thumb"
                    aria-label="Options photo"
                    onClick={() => setPhotoMenuId(ph.id)}
                  >
                    <img
                      src={ph.dataUrl}
                      alt=""
                      draggable={false}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                ))}
              </div>
            ) : null}
            {docPhotos.length > 0 ? <div className="nouveau-doc__sep" /> : null}
            <button
              type="button"
              className="nouveau-doc__link nouveau-doc__link--action"
              disabled={docPhotos.length >= DOC_PHOTO_MAX}
              onClick={() => photoFileInputRef.current?.click()}
            >
              Ajouter des photos
            </button>
            <input
              ref={photoFileInputRef}
              className="nouveau-doc__photo-file-input"
              type="file"
              accept="image/*"
              multiple
              tabIndex={-1}
              aria-hidden
              onChange={(e) => void handlePhotoFiles(e.target.files)}
            />
          </div>

          {type === "devis" ? (
            <>
              <p className="nouveau-doc__section-label">Options</p>
              <div className="nouveau-doc__card">
                <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
                  <span className="nouveau-doc__settings-row-label">
                    Retenue de garantie
                  </span>
                  <IoDocSwitch
                    checked={billingOptions.retenueGarantieEnabled}
                    ariaLabel="Retenue de garantie"
                    onChange={(on) =>
                      setBillingOptions((prev) => ({
                        ...prev,
                        retenueGarantieEnabled: on,
                      }))
                    }
                  />
                </div>
                {billingOptions.retenueGarantieEnabled ? (
                  <>
                    <div className="nouveau-doc__sep" />
                    <label className="nouveau-doc__row">
                      <span className="nouveau-doc__row-label">Taux</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={5}
                        step={0.1}
                        className="nouveau-doc__row-value nouveau-doc__row-value--set"
                        style={{
                          width: 64,
                          border: "none",
                          background: "transparent",
                          textAlign: "right",
                          font: "inherit",
                        }}
                        value={billingOptions.retenueGarantieRatePercent}
                        onChange={(e) => {
                          const n = Number.parseFloat(
                            e.target.value.replace(",", "."),
                          );
                          setBillingOptions((prev) => ({
                            ...prev,
                            retenueGarantieRatePercent: Number.isFinite(n)
                              ? clampRetenueRatePercent(n)
                              : prev.retenueGarantieRatePercent,
                          }));
                        }}
                      />
                      <span
                        className="nouveau-doc__row-value nouveau-doc__row-value--set"
                        style={{ marginLeft: 4 }}
                      >
                        %
                      </span>
                    </label>
                  </>
                ) : null}
                <div className="nouveau-doc__sep" />
                <div className="nouveau-doc__settings-row nouveau-doc__settings-row--static">
                  <span className="nouveau-doc__settings-row-label">
                    Autoliquidation de TVA
                  </span>
                  <IoDocSwitch
                    checked={billingOptions.autoliquidationTva}
                    ariaLabel="Autoliquidation de TVA"
                    onChange={(on) => {
                      setBillingOptions((prev) => ({
                        ...prev,
                        autoliquidationTva: on,
                      }));
                      if (on) {
                        setLines((prev) =>
                          prev.map((line) => ({ ...line, tva: 0 })),
                        );
                      }
                    }}
                  />
                </div>
              </div>
            </>
          ) : null}

          <p className="nouveau-doc__section-label">Conditions et notes</p>
          <div className="nouveau-doc__card">
            <button
              type="button"
              className="nouveau-doc__row"
              onClick={() =>
                setPushScreen({
                  kind: "mention",
                  field: "payment",
                  title: "Conditions de paiement",
                  payment: { ...paymentForm, means: { ...paymentForm.means } },
                })
              }
            >
              <span className="nouveau-doc__row-label nouveau-doc__row-label--single-line">
                Conditions de paiement
              </span>
              <ChevronRight size={20} className="nouveau-doc__row-chevron" />
            </button>
            <div className="nouveau-doc__sep" />
            <button
              type="button"
              className="nouveau-doc__row"
              onClick={() =>
                setPushScreen({
                  kind: "mention",
                  field: "secondary",
                  title: type === "devis" ? "Mentions" : "Pénalités de retard",
                  devisMentions: { ...devisMentionsForm },
                  penalties: { ...penaltiesForm },
                })
              }
            >
              <span className="nouveau-doc__row-label nouveau-doc__row-label--single-line">
                {type === "devis" ? "Mentions" : "Pénalités de retard"}
              </span>
              <ChevronRight size={20} className="nouveau-doc__row-chevron" />
            </button>
            <div className="nouveau-doc__sep" />
            {type === "devis" ? (
              <>
                <button
                  type="button"
                  className="nouveau-doc__row"
                  onClick={() =>
                    setPushScreen({
                      kind: "mention",
                      field: "dechets",
                      title: "Déchets de chantier",
                      dechets: { ...dechets },
                    })
                  }
                >
                  <span className="nouveau-doc__row-label nouveau-doc__row-label--single-line">
                    Déchets de chantier
                  </span>
                  <span
                    className={`nouveau-doc__row-value${isDechetsComplete(dechets) ? " nouveau-doc__row-value--set" : ""}`}
                  >
                    {isDechetsComplete(dechets)
                      ? "Renseignés"
                      : hasDechetsInfo(dechets)
                        ? "Incomplets"
                        : "À compléter"}
                  </span>
                  <ChevronRight size={20} className="nouveau-doc__row-chevron" />
                </button>
                <div className="nouveau-doc__sep" />
              </>
            ) : null}
            <button
              type="button"
              className="nouveau-doc__row"
              onClick={() =>
                setPushScreen({
                  kind: "mention",
                  field: "note",
                  title: "Note au client",
                  note: clientNote,
                })
              }
            >
              <span className="nouveau-doc__row-label nouveau-doc__row-label--single-line">
                Note au client
              </span>
              <ChevronRight size={20} className="nouveau-doc__row-chevron" />
            </button>
          </div>

          <p className="nouveau-doc__section-label">Totaux</p>
          <div className="nouveau-doc__card">
            <div className="nouveau-doc__totals">
              <button
                type="button"
                className="nouveau-doc__total-row"
                style={{ width: "100%", border: "none", background: "transparent", padding: "6px 0", cursor: "pointer", textAlign: "left", font: "inherit", color: "inherit" }}
                onClick={() => {
                  blurActiveElement();
                  setRemiseOpen(true);
                }}
              >
                <span>Remise</span>
                <span>{remiseLabel}</span>
              </button>
              {type === "devis" ? (
                <button
                  type="button"
                  className="nouveau-doc__total-row"
                  style={{ width: "100%", border: "none", background: "transparent", padding: "6px 0", cursor: "pointer", textAlign: "left", font: "inherit", color: "inherit" }}
                  onClick={() => {
                    blurActiveElement();
                    setAcompteOpen(true);
                  }}
                >
                  <span>Acompte demandé</span>
                  <span>
                    {acomptePercent > 0
                      ? `${acomptePercent} % (${fmtMontant(totals.acompteAmount)})`
                      : "Aucun"}
                  </span>
                </button>
              ) : null}
              <div className="nouveau-doc__sep" style={{ margin: "8px 0" }} />
              <div className="nouveau-doc__total-row">
                <span>Total HT</span>
                <span>{fmtMontant(totals.totalHtBrut)}</span>
              </div>
              <div className="nouveau-doc__total-row">
                <span>HT après remise</span>
                <span>{fmtMontant(totals.totalHtNet)}</span>
              </div>
              {type === "devis" && billingOptions.autoliquidationTva ? (
                <div className="nouveau-doc__total-row">
                  <span>TVA</span>
                  <span>{fmtMontant(0)}</span>
                </div>
              ) : (
                (["20", "10", "5.5"] as const).map((rate) => {
                  const v = totals.tvaByRate[rate];
                  if (v == null || v < 0.005) return null;
                  return (
                    <div key={rate} className="nouveau-doc__total-row">
                      <span>TVA {tvaLabel(rate)}</span>
                      <span>{fmtMontant(v)}</span>
                    </div>
                  );
                })
              )}
              <div className="nouveau-doc__total-row nouveau-doc__total-row--emph">
                <span>Total TTC</span>
                <span>{fmtMontant(totals.totalTtc)}</span>
              </div>
              {type === "devis" && billingOptions.autoliquidationTva ? (
                <p
                  style={{
                    margin: "4px 0 0",
                    fontSize: 13,
                    color: "rgba(60, 60, 67, 0.65)",
                    textAlign: "right",
                  }}
                >
                  Autoliquidation
                </p>
              ) : null}
              {type === "devis" && billingOptions.retenueGarantieEnabled ? (
                <div className="nouveau-doc__total-row">
                  <span>
                    Retenue de garantie (
                    {clampRetenueRatePercent(
                      billingOptions.retenueGarantieRatePercent,
                    )}{" "}
                    %)
                  </span>
                  <span>
                    − {fmtMontant(totals.retenueGarantieAmount)}
                  </span>
                </div>
              ) : null}
              {type === "devis" ? (
                <div className="nouveau-doc__total-row nouveau-doc__total-row--emph">
                  <span>Net à payer</span>
                  <span>{fmtMontant(totals.netAPayer)}</span>
                </div>
              ) : null}
            </div>
          </div>

          <div className="nouveau-doc__card">
            <button
              type="button"
              className="nouveau-doc__link nouveau-doc__link--action nouveau-doc__link--preview"
              disabled={!canPreview}
              onClick={() => {
                if (canPreview) setPushScreen({ kind: "preview" });
              }}
            >
              <DocTextMagnifyingglassIcon className="nouveau-doc__link-icon" />
              Aperçu
            </button>
          </div>
            </div>
          </motion.div>

          <AnimatePresence>
            {pushScreen ? (
              <motion.div
                key={
                  pushScreen.kind === "preview"
                    ? "preview"
                    : pushScreen.kind === "line"
                      ? `line-${pushScreen.line.id}`
                      : pushScreen.kind === "mention"
                        ? `mention-${pushScreen.field}`
                        : pushScreen.kind === "newClient"
                          ? "new-client"
                          : pushScreen.kind === "clients"
                            ? "clients"
                            : pushScreen.kind === "library"
                              ? "library"
                              : "section"
                }
                className={`nouveau-doc__push-panel${
                  pushScreen.kind === "clients"
                    ? " nouveau-doc__push-panel--clients"
                    : pushScreen.kind === "newClient"
                      ? " nouveau-doc__push-panel--new-client"
                      : ""
                }`}
                initial={motionPushPanelPhase(reduceMotion, "initial")}
                animate={motionPushPanelPhase(reduceMotion, "animate")}
                exit={motionPushPanelPhase(reduceMotion, "exit")}
                transition={pushTransition}
                style={{ willChange: "transform, opacity" }}
              >
                {pushScreen.kind === "mention" &&
                pushScreen.field === "payment" ? (
                  <PaymentConditionsPushBody
                    value={pushScreen.payment}
                    onChange={(payment) =>
                      setPushScreen({ ...pushScreen, payment })
                    }
                  />
                ) : null}
                {pushScreen.kind === "mention" &&
                pushScreen.field === "secondary" ? (
                  type === "devis" ? (
                    <DevisMentionsPushBody
                      value={pushScreen.devisMentions}
                      onChange={(devisMentions) =>
                        setPushScreen({ ...pushScreen, devisMentions })
                      }
                    />
                  ) : (
                    <PenaltiesPushBody
                      value={pushScreen.penalties}
                      onChange={(penalties) =>
                        setPushScreen({ ...pushScreen, penalties })
                      }
                    />
                  )
                ) : null}
                {pushScreen.kind === "mention" && pushScreen.field === "dechets" ? (
                  <DechetsPushBody
                    value={pushScreen.dechets}
                    onChange={(next) => setPushScreen({ ...pushScreen, dechets: next })}
                  />
                ) : null}
                {pushScreen.kind === "mention" && pushScreen.field === "note" ? (
                  <ClientNotePushBody
                    value={pushScreen.note}
                    onChange={(note) => setPushScreen({ ...pushScreen, note })}
                    focusRef={mentionFocusRef}
                  />
                ) : null}
                {pushScreen.kind === "section" ? (
                  <SectionPushBody
                    value={pushScreen.draft}
                    onChange={(draft) =>
                      setPushScreen({ ...pushScreen, draft })
                    }
                    focusRef={sectionFocusRef}
                  />
                ) : null}
                {pushScreen.kind === "line" ? (
                  <LineEditor
                    key={pushScreen.line.id}
                    initial={pushScreen.line}
                    onSave={persistLineFromPush}
                    designationFocusRef={lineDesignationRef}
                    onEditorState={handleLineEditorState}
                  />
                ) : null}
                {pushScreen.kind === "newClient" ? (
                  <NewClient
                    onClose={closeNewClientPush}
                    onSave={handleNewClientSave}
                  />
                ) : null}
                {pushScreen.kind === "clients" ? (
                  <ClientsPickerPushBody
                    selectedContactId={selectedPickerContactId}
                    onSelect={selectClientFromPicker}
                    onCreate={openNewClient}
                  />
                ) : null}
                {pushScreen.kind === "library" ? (
                  <PrixLibraryPushBody
                    selectedIds={pushScreen.selectedIds}
                    onToggle={toggleLibraryArticle}
                  />
                ) : null}
                {pushScreen.kind === "preview" && clientName ? (
                  <ApercuDoc
                    type={type}
                    clientName={clientName}
                    clientSnapshot={clientSnapshot}
                    chantierName={chantierName}
                    chantierAddress={chantierAddress}
                    subject={subject}
                    validityDays={validityDays}
                    dueIso={dueIso}
                    factureKindLabel={factureTypeLabel}
                    sections={sections}
                    lines={lines}
                    remise={remise}
                    acomptePercent={acomptePercent}
                    totals={totals}
                    paymentForm={paymentForm as ApercuPaymentForm}
                    secondaryMentions={secondaryMentionsText}
                    clientNote={clientNote}
                    showBonPourAccord={devisMentionsForm.bonPourAccord}
                    photos={docPhotos}
                    billing={billingOptions}
                    travaux={{ debut: travauxDebut || undefined, duree: travauxDuree, dechets }}
                    currency={currency}
                    nature={factureNature}
                    onRegisterShare={registerApercuShare}
                  />
                ) : null}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      <NouveauDocBodyPortal>
      <ModalSheet open={chantierOpen} onClose={() => setChantierOpen(false)} title="Lier un chantier" headerBackground="#F2F2F7">
        {chantierOpen ? (
          <ChantierPicker
            onPick={(label) => {
              setChantierName(label);
              setChantierOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={typeOpen} onClose={() => setTypeOpen(false)} title="Type de facture" headerBackground="#F2F2F7">
        {typeOpen ? (
          <OptionList<FactureDocKind>
            options={FACTURE_KIND_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
            value={factureKind}
            onPick={(id) => {
              setFactureKind(id);
              setTypeOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={natureOpen} onClose={() => setNatureOpen(false)} title="Nature de l'opération" headerBackground="#F2F2F7">
        {natureOpen ? (
          <OptionList<FactureNature>
            options={FACTURE_NATURE_OPTIONS.map((o) => ({ id: o.id, label: o.label }))}
            value={factureNature}
            onPick={(id) => {
              setFactureNature(id);
              setNatureOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={validityOpen} onClose={() => setValidityOpen(false)} title="Validité" headerBackground="#F2F2F7">
        {validityOpen ? (
          <OptionList
            options={VALIDITY_OPTIONS.map((d) => ({
              id: String(d),
              label: `${d} jours`,
            }))}
            value={String(validityDays)}
            onPick={(id) => {
              setValidityDays(Number(id));
              setValidityOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={currencyOpen} onClose={() => setCurrencyOpen(false)} title="Monnaie" headerBackground="#F2F2F7">
        {currencyOpen ? (
          <OptionList<DocCurrency>
            options={DOC_CURRENCIES.map((c) => ({ id: c, label: DOC_CURRENCY_LABEL[c] }))}
            value={currency}
            onPick={(id) => {
              setCurrency(id);
              setCurrencyOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={remiseOpen} onClose={() => setRemiseOpen(false)} title="Remise" headerBackground="#F2F2F7">
        {remiseOpen ? (
          <RemiseEditor
            remise={remise}
            onChange={(next) => {
              setRemise(next);
              setRemiseOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={acompteOpen} onClose={() => setAcompteOpen(false)} title="Acompte demandé" headerBackground="#F2F2F7">
        {acompteOpen ? (
          <OptionList
            options={ACOMPTE_OPTIONS.map((p) => ({
              id: String(p),
              label: p === 0 ? "Aucun" : `${p} %`,
            }))}
            value={String(acomptePercent)}
            onPick={(id) => {
              setAcomptePercent(Number(id));
              setAcompteOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      <NouveauDocBodyPortal>
      <ModalSheet open={sectionPickOpen} onClose={() => setSectionPickOpen(false)} title="Section active" headerBackground="#F2F2F7">
        {sectionPickOpen ? (
          <OptionList
            options={[
              { id: DEFAULT_SECTION_ID, label: "Général" },
              ...sections
                .filter((s) => s.title.trim())
                .map((s) => ({ id: s.id, label: s.title })),
            ]}
            value={activeSectionId}
            onPick={(id) => {
              setActiveSectionId(id);
              setSectionPickOpen(false);
            }}
          />
        ) : null}
      </ModalSheet>
      </NouveauDocBodyPortal>

      {linesAddMenu ? (
        <LinesAddMenuPortal
          menu={linesAddMenu}
          onClose={() => setLinesAddMenu(null)}
          onLibrary={openLinesFromLibrary}
          onFreeLine={openNewFreeLine}
          onAddSection={openNewSectionEditor}
        />
      ) : null}

      {photoMenuId ? (
        <div
          className="nouveau-doc__action-veil"
          role="presentation"
          onClick={() => setPhotoMenuId(null)}
        >
          <div
            className="nouveau-doc__action-group"
            role="group"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="nouveau-doc__action-btn"
              onClick={() => openPhotoCaptionEditor(photoMenuId)}
            >
              Ajouter une légende
            </button>
            <button
              type="button"
              className="nouveau-doc__action-btn nouveau-doc__action-btn--danger"
              onClick={() => deletePhoto(photoMenuId)}
            >
              Supprimer
            </button>
          </div>
          <button
            type="button"
            className="nouveau-doc__action-cancel"
            onClick={() => setPhotoMenuId(null)}
          >
            Annuler
          </button>
        </div>
      ) : null}

      <NouveauDocBodyPortal>
        <ModalSheet
          open={photoCaptionId !== null}
          onClose={() => {
            setPhotoCaptionId(null);
            setPhotoCaptionDraft("");
          }}
          title="Légende"
          headerBackground="#F2F2F7"
        >
          {photoCaptionId ? (
            <PhotoCaptionPushBody
              value={photoCaptionDraft}
              onChange={setPhotoCaptionDraft}
              onSave={savePhotoCaption}
            />
          ) : null}
        </ModalSheet>
      </NouveauDocBodyPortal>

      <SuccessHud
        open={successHud != null}
        title={successHud?.title ?? ""}
        onHidden={() => setSuccessHud(null)}
      />
    </>
    </DocCurrencyContext.Provider>
    </NouveauDocKeyboardHeightContext.Provider>
  );
}

function PhotoCaptionPushBody({
  value,
  onChange,
  onSave,
}: {
  value: string;
  onChange: (next: string) => void;
  onSave: () => void;
}) {
  const scrollPad = useNouveauDocScrollPadding();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div
      className={`nouveau-doc__scroll nouveau-doc__scroll--in-push ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
      style={scrollPad}
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <div className="nouveau-doc__card">
        <input
          ref={inputRef}
          type="text"
          className="nouveau-doc__field"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Description de la photo"
          name="devis-photo-legende"
          autoComplete="off"
          autoCorrect="on"
          autoCapitalize="sentences"
        />
      </div>
      <button
        type="button"
        className="nouveau-doc__nav-btn nouveau-doc__nav-btn--ok"
        style={{
          display: "block",
          width: "100%",
          marginTop: 20,
          padding: "12px 16px",
          borderRadius: 10,
          background: "#fff",
          textAlign: "center",
        }}
        onClick={onSave}
      >
        Enregistrer
      </button>
    </div>
  );
}

function ChantierPicker({ onPick }: { onPick: (label: string) => void }) {
  const scrollPad = useNouveauDocScrollPadding();
  const [query, setQuery] = useState("");
  const chantiers = useMemo(() => readChantiersForPicker(), []);

  const filtered = useMemo(() => {
    const q = normalizeClientSearch(query.trim());
    if (!q) return chantiers;
    return chantiers.filter((c) =>
      normalizeClientSearch(chantierSearchHaystack(c)).includes(q),
    );
  }, [chantiers, query]);

  const noResults = query.trim().length > 0 && filtered.length === 0;

  return (
    <div
      className="nouveau-doc-subsheet nouveau-doc-subsheet--plain nouveau-doc__chantier-picker"
      onFocusCapture={onNouveauDocFieldFocusCapture}
      onTouchEndCapture={onNouveauDocEditableTouchEndCapture}
    >
      <label className="nouveau-doc__clients-search">
        <Search
          className="nouveau-doc__clients-search-icon"
          size={17}
          strokeWidth={2.2}
          aria-hidden
        />
        <input
          type="search"
          className="nouveau-doc__clients-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nom, client ou adresse"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
        {query.length > 0 ? (
          <button
            type="button"
            className="nouveau-doc__search-clear"
            aria-label="Effacer la recherche"
            onClick={() => setQuery("")}
          >
            <X size={12} strokeWidth={2.5} aria-hidden />
          </button>
        ) : null}
      </label>
      <div
        className={`nouveau-doc__scroll nouveau-doc__chantier-scroll ${NOUVEAU_DOC_KEYBOARD_SCROLL}`}
        style={scrollPad}
        onScroll={() => blurActiveElement()}
      >
        {noResults ? (
          <p className="nouveau-doc__chantier-empty">Aucun chantier trouvé</p>
        ) : (
          <div className="nouveau-doc__card">
            {filtered.map((c, index) => (
              <div key={c.id}>
                {index > 0 ? <div className="nouveau-doc__sep" /> : null}
                <button
                  type="button"
                  className="nouveau-doc__row"
                  style={{
                    flexDirection: "column",
                    alignItems: "flex-start",
                    gap: 4,
                  }}
                  onClick={() => onPick(c.title)}
                >
                  <span
                    className="nouveau-doc__row-label"
                    style={{ maxWidth: "100%" }}
                  >
                    {c.title}
                  </span>
                  <span className="nouveau-doc-prix__sub">{c.client}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Styles MapKit du sélecteur client (feuille Nouveau devis). */
export function NouveauDocPickerStyles() {
  return <style>{STYLES}</style>;
}

export default NouveauDoc;