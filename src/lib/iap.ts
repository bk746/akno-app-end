/* App Store · abonnements Standard / Pro achetés dans l'app iPhone (StoreKit 2, paiement Apple avec Face ID).
   Comme l'app Grok : dans l'app native, forfaits et prix viennent de l'App Store et l'achat passe par Apple ;
   le web (PWA, Safari) garde Stripe sans aucun changement. Le serveur vérifie la transaction signée par Apple
   (/api/apple-verify) puis débloque le forfait (même table que Stripe). */
import { Capacitor } from "@capacitor/core";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import { api, reloadAccount } from "./accountApi";
import { isNative } from "./native";

export type IapPlan = "standard" | "pro";

/** Mentions obligatoires (App Store, abonnement à renouvellement automatique), affichées près des boutons d'achat. */
export const IAP_DISCLOSURE =
  "Abonnement à renouvellement automatique, payé avec ton compte Apple à la confirmation de l'achat. Il se renouvelle au même prix et pour la même durée (mois ou an), sauf résiliation au moins 24 h avant la fin de la période en cours, dans les réglages de ton compte Apple. Prix TTC.";

/** Abonnement souscrit sur le web (Stripe) : rien à acheter ni à gérer dans l'app iPhone. */
export const IAP_ELSEWHERE_TEXT = "Gérez votre abonnement sur la plateforme où vous l'avez souscrit.";
export type IapPeriode = "mensuel" | "annuel";

/** Identifiants des abonnements (App Store Connect, groupe « Akno »). Sur iPhone (paiement Apple),
    uniquement des abonnements mensuels : aucun produit annuel n'existe dans App Store Connect. */
export const IAP_PRODUCT_IDS: Record<IapPlan, string> = {
  standard: "akno_standard_monthly",
  pro: "akno_pro_monthly",
};
const ALL_IDS = Object.values(IAP_PRODUCT_IDS);

/** Prix localisés renvoyés par StoreKit (jamais écrits en dur). */
export type IapPrices = Record<IapPlan, Partial<Record<IapPeriode, string>>>;

/** Achat Apple possible : app iPhone ET binaire qui contient le module d'achat (une ancienne version de l'app,
    qui charge pourtant le site à jour, ne l'a pas : elle garde l'écran sans paiement). */
export function iapAvailable(): boolean {
  return isNative() && Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("NativePurchases");
}

const plugin = () => import("@capgo/native-purchases");

let pricesPromise: Promise<IapPrices | null> | null = null;

export function loadIapPrices(): Promise<IapPrices | null> {
  if (!iapAvailable()) return Promise.resolve(null);
  if (!pricesPromise) {
    pricesPromise = (async () => {
      const { NativePurchases, PURCHASE_TYPE } = await plugin();
      const { products } = await NativePurchases.getProducts({ productIdentifiers: ALL_IDS, productType: PURCHASE_TYPE.SUBS });
      const out: IapPrices = { standard: {}, pro: {} };
      for (const plan of ["standard", "pro"] as const) {
        const p = products.find((x) => x.identifier === IAP_PRODUCT_IDS[plan]);
        if (p?.priceString) out[plan].mensuel = p.priceString;
      }
      return out.standard.mensuel || out.pro.mensuel ? out : null;
    })().catch(() => {
      pricesPromise = null;
      return null;
    });
  }
  return pricesPromise;
}

/** Prix StoreKit des forfaits : undefined pendant le chargement, null si indisponibles (ou sur le web). */
export function useIapPrices(): IapPrices | null | undefined {
  const [prices, setPrices] = useState<IapPrices | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadIapPrices().then((p) => {
      if (alive) setPrices(p);
    });
    return () => {
      alive = false;
    };
  }, []);
  return prices;
}

export type IapResult = { ok: true; plan?: string } | { ok: false; cancelled?: boolean; error?: string };

function isCancel(e: unknown): boolean {
  const msg = String((e as { message?: string; code?: string })?.message || "") + " " + String((e as { code?: string })?.code || "");
  return /cancel|annul|USER_CANCELED/i.test(msg);
}

async function verifyOnServer(transactions: string[]): Promise<IapResult & { restored?: number }> {
  const r = await api("/api/apple-verify", { transactions });
  if (!r.ok) return { ok: false, error: r.error || "Vérification de l'achat impossible. Réessaie." };
  await reloadAccount();
  return { ok: true, plan: typeof r.plan === "string" ? r.plan : undefined, restored: Number(r.restored || 0) };
}

/** Achat d'un forfait avec Apple. appAccountToken = identifiant du compte Akno (relie l'achat au compte côté serveur). */
export async function purchaseIap(plan: IapPlan, periode: IapPeriode): Promise<IapResult> {
  // Sur iPhone, uniquement des abonnements mensuels : tout achat annuel est refusé avant StoreKit.
  if (periode !== "mensuel") return { ok: false, error: "Les abonnements de l'app sont mensuels." };
  if (!iapAvailable()) return { ok: false, error: "Achat indisponible sur cet appareil." };
  const { data: { session } } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: "Session expirée. Reconnecte-toi." };
  const productIdentifier = IAP_PRODUCT_IDS[plan];
  try {
    const { NativePurchases, PURCHASE_TYPE } = await plugin();
    const tx = await NativePurchases.purchaseProduct({
      productIdentifier,
      productType: PURCHASE_TYPE.SUBS,
      appAccountToken: userId,
      quantity: 1,
    });
    if (!tx?.jwsRepresentation) return { ok: false, error: "Achat en attente de validation par Apple." };
    return await verifyOnServer([tx.jwsRepresentation]);
  } catch (e) {
    if (isCancel(e)) return { ok: false, cancelled: true };
    if (/pending/i.test(String((e as { message?: string })?.message || ""))) return { ok: false, error: "Achat en attente de validation par Apple." };
    return { ok: false, error: "L'achat n'a pas pu aboutir. Réessaie." };
  }
}

/** « Restaurer les achats » (obligatoire pour Apple) : resynchronise avec l'App Store puis renvoie les abonnements en cours. */
export async function restoreIap(): Promise<IapResult & { restored?: number }> {
  if (!iapAvailable()) return { ok: false, error: "Restauration indisponible sur cet appareil." };
  try {
    const { NativePurchases, PURCHASE_TYPE } = await plugin();
    await NativePurchases.restorePurchases();
    const { purchases } = await NativePurchases.getPurchases({ productType: PURCHASE_TYPE.SUBS, onlyCurrentEntitlements: true });
    const jws = purchases.map((p) => p.jwsRepresentation).filter((x): x is string => !!x);
    if (!jws.length) return { ok: true, restored: 0 };
    return await verifyOnServer(jws);
  } catch (e) {
    if (isCancel(e)) return { ok: false, cancelled: true };
    return { ok: false, error: "Restauration impossible. Réessaie." };
  }
}

/** « Gérer mon abonnement » : réglages d'abonnement Apple (changer, résilier). */
export async function manageIap(): Promise<void> {
  try {
    const { NativePurchases } = await plugin();
    await NativePurchases.manageSubscriptions();
  } catch {
    window.location.href = "itms-apps://apps.apple.com/account/subscriptions";
  }
}
