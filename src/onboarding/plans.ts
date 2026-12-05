export type PlanId = "lite" | "standard" | "pro";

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

export function planStatutFor(
  id: PlanId,
): "actif" | "paiement_en_attente" {
  return id === "lite" ? "actif" : "paiement_en_attente";
}

export function ctaLabelForPlan(id: PlanId): string {
  return PLANS.find((p) => p.id === id)?.ctaLabel ?? "Continuer";
}