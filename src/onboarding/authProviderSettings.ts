export type OAuthProviderFlags = {
  apple: boolean
  google: boolean
}

let cached: OAuthProviderFlags | null = null
let inflight: Promise<OAuthProviderFlags> | null = null

function supabaseAnonEnv() {
  const env = (import.meta.env || {}) as Record<string, string | undefined>
  const url = (env.VITE_SUPABASE_URL || "").trim().replace(/\/$/, "")
  const key = (env.VITE_SUPABASE_ANON_KEY || "").trim()
  return { url, key }
}

/** Cache module : chargé une fois au montage de l’écran d’accueil. */
export async function loadOAuthProviderSettings(): Promise<OAuthProviderFlags> {
  if (cached) return cached
  if (inflight) return inflight

  inflight = (async () => {
    const { url, key } = supabaseAnonEnv()
    const fallback: OAuthProviderFlags = { apple: false, google: false }
    if (!url || !key) {
      cached = fallback
      return fallback
    }
    try {
      const res = await fetch(`${url}/auth/v1/settings`, {
        headers: { apikey: key },
      })
      if (!res.ok) {
        cached = fallback
        return fallback
      }
      const data = (await res.json()) as {
        external?: { apple?: boolean; google?: boolean }
      }
      const external = data.external ?? {}
      const flags: OAuthProviderFlags = {
        apple: !!external.apple,
        google: !!external.google,
      }
      cached = flags
      return flags
    } catch {
      cached = fallback
      return fallback
    }
  })()

  try {
    return await inflight
  } finally {
    inflight = null
  }
}

export function isOAuthProviderEnabled(
  flags: OAuthProviderFlags,
  provider: "apple" | "google",
): boolean {
  return flags[provider]
}