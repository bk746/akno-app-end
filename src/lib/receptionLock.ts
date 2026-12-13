import { useAccountState, type AccountStatus } from "./accountApi";

/** Forfait Lite = réceptionniste IA verrouillée. Même source de vérité que Compte › Abonnement
    (billing.plan, sinon entitlements.aknoPlan, lus côté serveur). Jamais verrouillé si le paiement est
    désactivé ou si le compte a un plan_override. */
export function isLitePlan(a: AccountStatus | null): boolean {
  if (!a) return false;
  const e = a.entitlements;
  if (!e || !e.billingEnabled || e.override) return false;
  const plan = a.billing?.plan ?? e.aknoPlan;
  return plan === "lite";
}

/** true uniquement quand le compte est chargé et en Lite : en chargement ou en erreur, rien n'est verrouillé
    (aucun flash de cadenas chez un abonné Standard / Pro). */
export function useReceptionLocked(): boolean {
  const { a, state } = useAccountState();
  return state === "ok" && isLitePlan(a);
}
