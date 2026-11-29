import { SignJWT, importPKCS8 } from "jose";

type Env = Record<string, string | undefined>;

export async function GET() {
  const env = (globalThis as unknown as { process: { env: Env } }).process.env;
  const teamId = env.MAPKIT_TEAM_ID;
  const keyId = env.MAPKIT_KEY_ID;
  const rawKey = env.MAPKIT_PRIVATE_KEY;

  if (!teamId || !keyId || !rawKey) {
    return new Response("MapKit non configuré", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const pem = rawKey.includes("\\n") ? rawKey.replace(/\\n/g, "\n") : rawKey;
  const key = await importPKCS8(pem, "ES256");
  const iat = Math.floor(Date.now() / 1000);

  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: keyId, typ: "JWT" })
    .setIssuer(teamId)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 1800)
    .sign(key);

  return new Response(token, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "private, max-age=1500",
    },
  });
}
