import { numberFormatter } from "../lib/intlCache.js";
// AD-51 · aligné sur les CGV (prix HT + TVA) : l'ancienne mention de franchise de TVA les contredisait.
export const FORFAITS_LEGAL_NOTICE = "Prix HT, TVA en sus. Sans engagement.";

export type PlanId = "lite" | "standard" | "pro";

/** Même correspondance que api/_lib/plans (anciens noms bureau / clients). */
export function normalizePlanId(raw: unknown): PlanId | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const k = s.toLowerCase();
  if (k === "lite") return "lite";
  if (k === "standard" || k === "bureau") return "standard";
  if (k === "pro" || k === "clients") return "pro";
  return "standard";
}

export type PlanPeriode = "mensuel" | "annuel";

export type PlanAnnualPricing = {
  yearlyTotalHt: number;
  monthlyEquivalentHt: number;
};

export type PlanFeature = {
  text: string;
  /** Affiché sans coche, en gris (ex. mention négative). */
  muted?: boolean;
};

export type PlanDefinition = {
  id: PlanId;
  name: string;
  price: string;
  priceSuffix?: string;
  badge?: string;
  features: PlanFeature[];
  ctaLabel: string;
};

/** null = illimité (à brancher plus tard côté produit / billing). */
export type PlanLimits = {
  envoisParMois: number | null;
  chantiersActifs: number | null;
  receptionniste: boolean;
  minutesAppel?: number;
  sms: boolean;
  relancesAuto: boolean;
};

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  lite: {
    envoisParMois: 10,
    chantiersActifs: 1,
    receptionniste: false,
    sms: false,
    relancesAuto: false,
  },
  standard: {
    envoisParMois: null,
    chantiersActifs: null,
    receptionniste: true,
    minutesAppel: 300,
    sms: true,
    relancesAuto: true,
  },
  pro: {
    envoisParMois: null,
    chantiersActifs: null,
    receptionniste: true,
    minutesAppel: 1000,
    sms: true,
    relancesAuto: true,
  },
};

export const PLANS: PlanDefinition[] = [
  {
    id: "lite",
    name: "Lite",
    price: "0 €",
    features: [
      { text: "Devis et factures illimités" },
      { text: "10 envois par mois" },
      { text: "1 chantier actif" },
      { text: "Sans réceptionniste IA", muted: true },
    ],
    ctaLabel: "Commencer gratuitement",
  },
  {
    id: "standard",
    name: "Standard",
    price: "89 €",
    priceSuffix: "/ mois",
    badge: "Le plus choisi",
    features: [
      { text: "Réceptionniste IA (300 min/mois)" },
      { text: "Envois, SMS et relances illimités" },
      { text: "Chantiers illimités" },
    ],
    ctaLabel: "Choisir Standard",
  },
  {
    id: "pro",
    name: "Pro",
    price: "149 €",
    priceSuffix: "/ mois",
    features: [
      { text: "Tout Standard" },
      { text: "Réceptionniste IA (1 000 min/mois)" },
      { text: "Site vitrine inclus" },
      { text: "Fiche Google Business incluse" },
      { text: "Données analytiques du site web" },
    ],
    ctaLabel: "Choisir Pro",
  },
];

export const DEFAULT_PLAN_ID: PlanId = "standard";

export const PLAN_ANNUAL_PRICING: Partial<Record<PlanId, PlanAnnualPricing>> = {
  standard: { yearlyTotalHt: 854.4, monthlyEquivalentHt: 71.2 },
  pro: { yearlyTotalHt: 1430.4, monthlyEquivalentHt: 119.2 },
};

function formatEuroAmount(amount: number): string {
  const formatted = numberFormatter("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted.replace(/\u202f/g, " ")} €`;
}

export type PlanPriceDisplay = {
  price: string;
  priceSuffix?: string;
  billedAnnual?: string;
};

export function planPriceDisplay(
  id: PlanId,
  periode: PlanPeriode,
): PlanPriceDisplay {
  const plan = PLANS.find((p) => p.id === id);
  if (!plan) {
    return { price: "" };
  }
  if (id === "lite" || periode === "mensuel") {
    return { price: plan.price, priceSuffix: plan.priceSuffix };
  }
  const annual = PLAN_ANNUAL_PRICING[id];
  if (!annual) {
    return { price: plan.price, priceSuffix: plan.priceSuffix };
  }
  return {
    price: formatEuroAmount(annual.monthlyEquivalentHt),
    priceSuffix: "/ mois",
    billedAnnual: `Facturé ${formatEuroAmount(annual.yearlyTotalHt)} par an`,
  };
}

export function planPeriodeForSelection(
  planId: PlanId,
  billing: PlanPeriode,
): PlanPeriode {
  return planId === "lite" ? "mensuel" : billing;
}

export function planStatutFor(
  id: PlanId,
): "actif" | "paiement_en_attente" {
  return id === "lite" ? "actif" : "paiement_en_attente";
}

export function ctaLabelForPlan(id: PlanId): string {
  return PLANS.find((p) => p.id === id)?.ctaLabel ?? "Continuer";
}