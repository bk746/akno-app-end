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

export const PLANS: PlanDefinition[] = [
  {
    id: "lite",
    name: "Lite",
    price: "0 €",
    features: [
      { text: "Devis et factures (10/mois chacun)" },
      { text: "1 chantier actif" },
      { text: "Agenda et clients" },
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
      { text: "100 devis et 100 factures/mois" },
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
      { text: "300 devis et 300 factures/mois" },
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