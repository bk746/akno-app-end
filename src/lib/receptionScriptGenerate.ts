import { api } from "./accountApi";
import { LIMITS, type Faq, type Pron } from "./voice/receptionist";
import {
  foldTradeKey,
  resolveTradeId,
  tradeProfile,
  TRADE_PROFILES,
  type TradeId,
} from "../components/setup/tradeProfiles";

export type ReceptionConsignesFiche = {
  services: string[];
  questions: string[];
  urgences: string;
  interdits: string[];
  ton: string;
};

export function metierLabelFromRaw(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const folded = foldTradeKey(trimmed);
  for (const profile of TRADE_PROFILES) {
    if (foldTradeKey(profile.label) === folded) return profile.label;
  }
  const id = resolveTradeId(trimmed);
  return id ? tradeProfile(id).label : trimmed;
}

export function tradeIdFromMetierRaw(raw: string): TradeId | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const folded = foldTradeKey(trimmed);
  for (const profile of TRADE_PROFILES) {
    if (foldTradeKey(profile.label) === folded) return profile.id;
  }
  return resolveTradeId(trimmed);
}

export type RequestReceptionConsignesInput = {
  metier?: string;
  fiche?: ReceptionConsignesFiche;
  presentation?: string;
  services?: string[];
  zone?: string;
  questions?: string[];
  urgences?: string;
  interdits?: string;
  faq?: Faq[];
  prononciations?: Pron[];
  ton?: string;
  messageAccueil?: string;
  voix?: string;
};

export type RequestReceptionConsignesResult =
  | { ok: true; consignes: string }
  | { ok: false; error: string };

export async function requestReceptionConsignes(
  input: RequestReceptionConsignesInput,
): Promise<RequestReceptionConsignesResult> {
  const metier = (input.metier ?? "").trim();
  const serviceList = (input.services ?? []).map((s) => s.trim()).filter(Boolean);
  const questionList = (input.questions ?? []).map((s) => s.trim()).filter(Boolean);
  const urgencesText = (input.urgences ?? "").trim().slice(0, LIMITS.urgences);
  const interditsText = (input.interdits ?? "").trim().slice(0, LIMITS.interdits);
  const profile = input.fiche;
  const interditsForFiche = [
    ...new Set([
      ...(interditsText ? [interditsText] : []),
      ...(profile?.interdits ?? []),
    ]),
  ];
  const faqForApi = (input.faq ?? [])
    .map((item) => ({
      q: item.q.trim().slice(0, LIMITS.q),
      r: item.r.trim().slice(0, LIMITS.r),
    }))
    .filter((item) => item.q && item.r)
    .slice(0, LIMITS.faq);
  const pronsForApi = (input.prononciations ?? [])
    .map((item) => ({
      mot: item.mot.trim().slice(0, LIMITS.mot),
      dit: item.dit.trim().slice(0, LIMITS.dit),
    }))
    .filter(
      (item) =>
        item.mot.length >= 2 &&
        item.dit.length > 0 &&
        item.mot.toLowerCase() !== item.dit.toLowerCase(),
    )
    .slice(0, LIMITS.prononciations);

  const res = await api("/api/devis", {
    action: "generate",
    mode: "reception_consignes",
    metier: metier || "Artisan BTP",
    fiche:
      profile || urgencesText || interditsForFiche.length
        ? {
            services: profile?.services ?? serviceList,
            questions: profile?.questions ?? questionList,
            urgences: urgencesText || profile?.urgences || "",
            interdits: interditsForFiche,
            ton: profile?.ton ?? input.ton ?? "",
          }
        : undefined,
    presentation: (input.presentation ?? "").trim(),
    services: serviceList,
    zone: (input.zone ?? "").trim(),
    questions: questionList,
    urgences: urgencesText,
    interdits: interditsText,
    faq: faqForApi,
    prononciations: pronsForApi,
    ton: (input.ton ?? "").trim(),
    message_accueil: (input.messageAccueil ?? "").trim(),
    voix: (input.voix ?? "").trim(),
  });

  if (!res.ok) {
    return {
      ok: false,
      error:
        typeof res.error === "string" && res.error
          ? res.error
          : "Impossible de générer le script pour le moment.",
    };
  }
  if (typeof res.consignes !== "string" || !res.consignes.trim()) {
    return { ok: false, error: "Le script généré est vide." };
  }
  return {
    ok: true,
    consignes: res.consignes.trim().slice(0, LIMITS.consignes),
  };
}