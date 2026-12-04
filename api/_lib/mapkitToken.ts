import { SignJWT, importPKCS8 } from "jose"

const env = (name: string) =>
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.[name]

/** Jeton JWT MapKit JS (ancien handler GET /api/mapkit-token). */
export async function mintMapkitToken(): Promise<{
  status: number
  body: string
  contentType: string
  cacheControl: string
}> {
  const teamId = env("MAPKIT_TEAM_ID")
  const keyId = env("MAPKIT_KEY_ID")
  const rawKey = env("MAPKIT_PRIVATE_KEY")

  if (!teamId || !keyId || !rawKey) {
    return {
      status: 500,
      body: "MapKit non configuré",
      contentType: "text/plain; charset=utf-8",
      cacheControl: "no-store",
    }
  }

  const pem = rawKey.includes("\\n") ? rawKey.replace(/\\n/g, "\n") : rawKey
  const key = await importPKCS8(pem, "ES256")
  const iat = Math.floor(Date.now() / 1000)

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: keyId, typ: "JWT" })
    .setIssuer(teamId)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 1800)
    .sign(key)

  return {
    status: 200,
    body: token,
    contentType: "text/plain; charset=utf-8",
    cacheControl: "private, max-age=1500",
  }
}