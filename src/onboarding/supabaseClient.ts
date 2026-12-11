import { supabase } from "../lib/supabase";
import { api } from "../lib/accountApi";
import { CGV_VERSION } from "../lib/legal";
import type { OnboardingStepId } from "./questionnaireSteps";

export type AuthSession = {
  access_token: string;
  refresh_token: string;
  user: { id: string; email?: string };
};

function toSession(data: {
  session: {
    access_token: string;
    refresh_token: string;
    user: { id: string; email?: string };
  } | null;
}): AuthSession {
  const session = data.session;
  if (!session?.access_token || !session.user?.id) {
    throw new Error("Réponse d'authentification invalide.");
  }
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    user: session.user,
  };
}

export async function signInWithOtpEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      data: { onboarding_pending: true },
    },
  });
  if (error) throw error;
}

export async function verifyEmailOtp(
  email: string,
  token: string,
): Promise<AuthSession> {
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: "email",
  });
  if (error) throw error;
  return toSession(data);
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<AuthSession> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return toSession(data);
}

export async function updateUserPassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    password,
    data: { onboarding_step: "q1" satisfies OnboardingStepId },
  });
  if (error) throw error;
}

export type ArtisanEntreprisePayload = {
  entreprise_siret: string;
  entreprise_nom: string;
  entreprise_adresse: string;
  entreprise_cp_ville: string;
  entreprise_forme: string;
  entreprise_ape: string;
};

/**
 * AD-52 · Patch artisans de l'étape Entreprise : raison sociale écrite dans les DEUX colonnes
 * (nom_entreprise est encore lu par l'IA devis, la réceptionniste, les SMS…), champs vides jamais écrits
 * (une recherche SIRET ratée ne doit pas effacer ce qui existe), forme « Entrepreneur individuel » → entreprise_ei.
 */
export function entrepriseOnboardingPatch(payload: ArtisanEntreprisePayload): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const siret = payload.entreprise_siret.replace(/\D/g, "");
  if (siret.length === 14) patch.entreprise_siret = siret;
  const nom = payload.entreprise_nom.trim();
  if (nom) {
    patch.entreprise_nom = nom;
    patch.nom_entreprise = nom;
  }
  const adresse = payload.entreprise_adresse.trim();
  if (adresse) patch.entreprise_adresse = adresse;
  const cpVille = payload.entreprise_cp_ville.trim();
  if (cpVille) patch.entreprise_cp_ville = cpVille;
  const forme = payload.entreprise_forme.trim();
  if (forme) {
    patch.entreprise_forme = forme;
    patch.entreprise_ei = /^entrepreneur individuel$|^EI$|micro/i.test(forme);
  }
  const ape = payload.entreprise_ape.trim();
  if (ape) patch.entreprise_ape = ape;
  return patch;
}

export async function updateArtisanEntreprise(
  userId: string,
  payload: ArtisanEntreprisePayload,
): Promise<void> {
  const patch = entrepriseOnboardingPatch(payload);
  if (!Object.keys(patch).length) return;
  const { data, error } = await supabase
    .from("artisans")
    .update(patch)
    .eq("id", userId)
    .select("id");

  if (error) throw error;
  if (!data?.length) throw new Error("ARTISAN_ROW_MISSING");
}

export async function updateOnboardingStep(step: OnboardingStepId): Promise<void> {
  const { error } = await supabase.auth.updateUser({
    data: { onboarding_step: step },
  });
  if (error) throw error;
}

/**
 * AD-52 · Prénom → artisans.prenom ; NOM DE FAMILLE → métadonnées du compte (nom, full_name).
 * Avant, le nom de famille était écrit dans artisans.nom_entreprise : il devenait la « raison sociale »
 * (devis, réceptionniste, SMS) dès que l'étape Entreprise était passée.
 */
export async function updateArtisanIdentity(
  userId: string,
  prenom: string,
  nom: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("artisans")
    .update({ prenom })
    .eq("id", userId)
    .select("id");

  if (error) throw error;
  if (!data?.length) throw new Error("ARTISAN_ROW_MISSING");

  const { error: metaError } = await supabase.auth.updateUser({
    data: { prenom, nom, full_name: `${prenom} ${nom}`.trim() },
  });
  if (metaError) throw metaError;
}

export async function updateArtisanMetier(
  userId: string,
  entreprise_metier: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("artisans")
    .update({ entreprise_metier })
    .eq("id", userId)
    .select("id");

  if (error) throw error;
  if (!data?.length) throw new Error("ARTISAN_ROW_MISSING");
}

/** Colonne confirmée sur `public.artisans` : `telephone` (text). */
export async function updateArtisanTelephone(
  userId: string,
  telephone: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("artisans")
    .update({ telephone })
    .eq("id", userId)
    .select("id");

  if (error) throw error;
  if (!data?.length) {
    throw new Error("ARTISAN_ROW_MISSING");
  }
}

export async function saveQuestionnaireMetadata(
  data: Record<string, unknown>,
): Promise<void> {
  const { error } = await supabase.auth.updateUser({ data });
  if (error) throw error;
}

export async function completeOnboarding(payload: {
  taille_entreprise: string;
  pertes_temps: string[];
  source_acquisition: string;
  userId: string;
}): Promise<void> {
  const { error: metaError } = await supabase.auth.updateUser({
    data: {
      taille_entreprise: payload.taille_entreprise,
      pertes_temps: payload.pertes_temps,
      source_acquisition: payload.source_acquisition,
      onboarding_pending: false,
      onboarding_step: null,
    },
  });
  if (metaError) throw metaError;

  const { data, error: artisanError } = await supabase
    .from("artisans")
    .update({ onboarding_done: true })
    .eq("id", payload.userId)
    .select("id");

  if (artisanError) throw artisanError;
  if (!data?.length) throw new Error("ARTISAN_ROW_MISSING");

  // AD-51 · trace de l'acceptation des CGV (version + date), jamais bloquant pour l'entrée dans l'app.
  await recordCgvAcceptance();

  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) throw refreshError;
}

export async function fetchArtisanOnboardingProfile(userId: string): Promise<{
  prenom: string | null;
  nom_entreprise: string | null;
  entreprise_metier: string | null;
} | null> {
  const { data, error } = await supabase
    .from("artisans")
    .select("prenom, nom_entreprise, entreprise_metier")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

export async function fetchArtisanEntrepriseFields(userId: string): Promise<{
  entreprise_siret: string | null;
  entreprise_nom: string | null;
  entreprise_adresse: string | null;
  entreprise_cp_ville: string | null;
  entreprise_forme: string | null;
  entreprise_ape: string | null;
} | null> {
  const { data, error } = await supabase
    .from("artisans")
    .select(
      "entreprise_siret, entreprise_nom, entreprise_adresse, entreprise_cp_ville, entreprise_forme, entreprise_ape",
    )
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  return data;
}
/** AD-51 · Enregistre la version des CGV acceptée à l'inscription (artisans.cgv_version / cgv_accepted_at). */
export async function recordCgvAcceptance(): Promise<boolean> {
  try {
    const r = await api("/api/account", { action: "accept_cgv", version: CGV_VERSION });
    return r.ok;
  } catch {
    return false;
  }
}
