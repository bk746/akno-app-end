export type PlanId = "lite" | "standard" | "pro";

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
  siteWeb?: boolean;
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
    siteWeb: true,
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
    priceSuffix: "HT / mois",
    badge: "Le plus choisi",
    features: [
      { text: "Réceptionniste IA (300 min/mois)" },
      { text: "Envois illimités et relances automatiques" },
      { text: "Chantiers illimités" },
    ],
    ctaLabel: "Choisir Standard",
  },
  {
    id: "pro",
    name: "Pro",
    price: "149 €",
    priceSuffix: "HT / mois",
    features: [
      { text: "Tout Standard" },
      { text: "Réceptionniste IA (1 000 min/mois)" },
      { text: "Site web inclus" },
    ],
    ctaLabel: "Choisir Pro",
  },
];

export const DEFAULT_PLAN_ID: PlanId = "standard";

/** Ligne du picker forfaits (style feuille d'abonnement). */
export type ForfaitRowId =
  | "lite"
  | "standard_mensuel"
  | "standard_annuel"
  | "pro_mensuel"
  | "pro_annuel";

export type ForfaitRow = {
  id: ForfaitRowId;
  planId: PlanId;
  periode: PlanPeriode;
  name: string;
  priceLine: string;
  /** Badge texte à droite du nom (sans fond). */
  badge?: string;
  /** Affiche « −20 % » après le prix. */
  annualDiscount?: boolean;
};

export const FORFAIT_ROWS: ForfaitRow[] = [
  {
    id: "lite",
    planId: "lite",
    periode: "mensuel",
    name: "Lite",
    priceLine: "Gratuit",
  },
  {
    id: "standard_mensuel",
    planId: "standard",
    periode: "mensuel",
    name: "Standard",
    priceLine: "89 € HT par mois",
    badge: "Le plus choisi",
  },
  {
    id: "standard_annuel",
    planId: "standard",
    periode: "annuel",
    name: "Standard annuel",
    priceLine: "854,40 € HT par an",
    annualDiscount: true,
  },
  {
    id: "pro_mensuel",
    planId: "pro",
    periode: "mensuel",
    name: "Pro",
    priceLine: "149 € HT par mois",
  },
  {
    id: "pro_annuel",
    planId: "pro",
    periode: "annuel",
    name: "Pro annuel",
    priceLine: "1 430,40 € HT par an",
    annualDiscount: true,
  },
];

export const DEFAULT_FORFAIT_ROW_ID: ForfaitRowId = "standard_mensuel";

export function forfaitRowById(id: ForfaitRowId): ForfaitRow {
  const row = FORFAIT_ROWS.find((r) => r.id === id);
  if (!row) {
    return FORFAIT_ROWS.find((r) => r.id === DEFAULT_FORFAIT_ROW_ID)!;
  }
  return row;
}

export function featuresForForfaitRow(id: ForfaitRowId): PlanFeature[] {
  const { planId } = forfaitRowById(id);
  return PLANS.find((p) => p.id === planId)?.features ?? [];
}

export function includedTitleForForfaitRow(id: ForfaitRowId): string {
  const { planId } = forfaitRowById(id);
  const name = PLANS.find((p) => p.id === planId)?.name ?? "ce forfait";
  return `Inclus dans ${name}`;
}

export const PLAN_ANNUAL_PRICING: Partial<Record<PlanId, PlanAnnualPricing>> = {
  standard: { yearlyTotalHt: 854.4, monthlyEquivalentHt: 71.2 },
  pro: { yearlyTotalHt: 1430.4, monthlyEquivalentHt: 119.2 },
};

function formatEuroAmount(amount: number): string {
  const formatted = new Intl.NumberFormat("fr-FR", {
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
    priceSuffix: "HT / mois",
    billedAnnual: `Facturé ${formatEuroAmount(annual.yearlyTotalHt)} HT par an`,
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