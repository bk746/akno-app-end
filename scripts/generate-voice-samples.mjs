/**
 * Génère public/voices/<id>.mp3 pour chaque voix de src/lib/voice/receptionist.ts.
 * Même appel que api/account.ts voicePreview : POST https://api.x.ai/v1/tts
 * Clé : process.env.XAI_API_KEY, sinon .env.local (jamais en dur).
 * Ne pas déployer ce script.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const TEXT =
  "Bonjour, vous êtes bien chez Dupont Rénovation. Monsieur Dupont est sur un chantier, je prends votre message.";

function loadEnvLocal() {
  const path = resolve(".env.local");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const name = trimmed.slice(0, eq).trim();
    if (process.env[name]) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[name] = value;
  }
}

function voiceIds() {
  const src = readFileSync(
    resolve("src/lib/voice/receptionist.ts"),
    "utf8",
  );
  const block = src.slice(src.indexOf("export const VOICES"), src.indexOf("export const DEFAULT_VOICE"));
  return [...block.matchAll(/id:\s*"([^"]+)"/g)].map((m) => m[1]);
}

async function synthesize(key, voiceId) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch("https://api.x.ai/v1/tts", {
      method: "POST",
      signal: ctl.signal,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: TEXT,
        voice_id: voiceId,
        language: "fr",
        speed: 1,
        output_format: { codec: "mp3", sample_rate: 24000, bit_rate: 64000 },
      }),
    });
    if (!r.ok) {
      const detail = await r.text();
      throw new Error(`xAI ${r.status} ${detail.slice(0, 180)}`);
    }
    return Buffer.from(await r.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

loadEnvLocal();
const key = process.env.XAI_API_KEY;
if (!key) {
  console.error("XAI_API_KEY absente (process.env ou .env.local).");
  process.exit(1);
}

const ids = voiceIds();
if (ids.length === 0) {
  console.error("Aucune voix trouvée dans receptionist.ts");
  process.exit(1);
}

const outDir = resolve("public/voices");
mkdirSync(outDir, { recursive: true });

let failed = 0;
for (const id of ids) {
  try {
    const bytes = await synthesize(key, id);
    if (bytes.length < 800) throw new Error(`fichier trop court (${bytes.length} o)`);
    writeFileSync(resolve(outDir, `${id}.mp3`), bytes);
    console.log(`${id}.mp3 ${bytes.length}`);
  } catch (error) {
    failed += 1;
    console.error(`${id} échec: ${error instanceof Error ? error.message : error}`);
  }
}

if (failed) process.exit(1);
console.log(`${ids.length} échantillons dans public/voices`);
