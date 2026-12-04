export type AuthSession = {
  access_token: string;
  refresh_token: string;
  user: { id: string; email?: string };
};

export type AuthErrorPayload = {
  error?: string;
  error_description?: string;
  msg?: string;
  message?: string;
  code?: string | number;
};

function supabaseUrl(): string {
  const url = import.meta.env.VITE_SUPABASE_URL;
  if (!url) {
    throw new Error(
      "Configuration Supabase manquante (VITE_SUPABASE_URL).",
    );
  }
  return url.replace(/\/$/, "");
}

function anonKey(): string {
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!key) {
    throw new Error(
      "Configuration Supabase manquante (VITE_SUPABASE_ANON_KEY).",
    );
  }
  return key;
}

function authHeaders(accessToken?: string): HeadersInit {
  const key = anonKey();
  const headers: Record<string, string> = {
    apikey: key,
    Authorization: `Bearer ${accessToken ?? key}`,
    "Content-Type": "application/json",
  };
  return headers;
}

async function parseAuthError(res: Response): Promise<AuthErrorPayload> {
  try {
    return (await res.json()) as AuthErrorPayload;
  } catch {
    return { error: res.statusText };
  }
}

function toSession(data: Record<string, unknown>): AuthSession {
  const user = data.user as AuthSession["user"] | undefined;
  const access_token = String(data.access_token ?? "");
  const refresh_token = String(data.refresh_token ?? "");
  if (!access_token || !user?.id) {
    throw new Error("Réponse d'authentification invalide.");
  }
  return { access_token, refresh_token, user };
}

export async function signInWithOtpEmail(email: string): Promise<void> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/otp`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      email,
      create_user: true,
    }),
  });
  if (!res.ok) {
    const err = await parseAuthError(res);
    throw err;
  }
}

export async function verifyEmailOtp(
  email: string,
  token: string,
): Promise<AuthSession> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/verify`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      type: "email",
      email,
      token,
    }),
  });
  if (!res.ok) {
    const err = await parseAuthError(res);
    throw err;
  }
  const data = (await res.json()) as Record<string, unknown>;
  return toSession(data);
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<AuthSession> {
  const res = await fetch(
    `${supabaseUrl()}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ email, password }),
    },
  );
  if (!res.ok) {
    const err = await parseAuthError(res);
    throw err;
  }
  const data = (await res.json()) as Record<string, unknown>;
  return toSession(data);
}

export async function updateUserPassword(
  accessToken: string,
  password: string,
): Promise<void> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/user`, {
    method: "PUT",
    headers: authHeaders(accessToken),
    body: JSON.stringify({ password }),
  });
  if (!res.ok) {
    const err = await parseAuthError(res);
    throw err;
  }
}

/** Colonne confirmée sur `public.artisans` : `telephone` (text). */
export async function updateArtisanTelephone(
  accessToken: string,
  userId: string,
  telephone: string,
): Promise<void> {
  const res = await fetch(
    `${supabaseUrl()}/rest/v1/artisans?id=eq.${encodeURIComponent(userId)}`,
    {
      method: "PATCH",
      headers: {
        ...authHeaders(accessToken),
        Prefer: "return=representation",
      },
      body: JSON.stringify({ telephone }),
    },
  );
  if (!res.ok) {
    const err = await parseAuthError(res);
    throw err;
  }
  const rows = (await res.json()) as unknown[];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("ARTISAN_ROW_MISSING");
  }
}