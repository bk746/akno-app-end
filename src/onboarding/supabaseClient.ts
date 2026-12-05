import { supabase } from "../lib/supabase";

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
    data: { onboarding_pending: false },
  });
  if (error) throw error;
  const { error: refreshError } = await supabase.auth.refreshSession();
  if (refreshError) throw refreshError;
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