import { nativeCors, type Res } from "./_lib/http.js"

const env = (name: string) =>
  (globalThis as { process?: { env?: Record<string, string | undefined> } })
    .process?.env?.[name]

export default async function handler(
  req: {
    method?: string
    headers: Record<string, string | string[] | undefined>
  },
  res: Res,
) {
  res.setHeader("Cache-Control", "no-store")
  nativeCors(req.headers, res)
  if (req.method === "OPTIONS") {
    res.status(204).end()
    return
  }
  if (req.method !== "GET") {
    res.status(405).json({ error: "Méthode non autorisée." })
    return
  }
  const key = (env("VAPID_PUBLIC_KEY") || env("VITE_VAPID_PUBLIC_KEY") || "").trim()
  if (!key) {
    res.status(503).json({ error: "Clé VAPID publique non configurée." })
    return
  }
  res.status(200).json({ key })
}