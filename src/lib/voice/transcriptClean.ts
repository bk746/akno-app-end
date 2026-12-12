/** Parse et déduplique les transcriptions bridge (STT partiels + doublons). */

export type TranscriptSpeaker = "client" | "akno" | string;

export type TranscriptTurn = {
  speaker: TranscriptSpeaker;
  label: string;
  text: string;
};

const SPEAKER_LINE =
  /^(client|akno|assistant|agent|artisan|réceptionniste|receptionniste)\s*:\s*(.*)$/i;

function speakerLabel(speaker: TranscriptSpeaker): string {
  if (speaker === "akno") return "Akno";
  if (speaker === "client") return "Client";
  const s = String(speaker);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function normalizeSpeaker(raw: string): TranscriptSpeaker {
  const s = raw.toLowerCase();
  if (s === "akno" || s === "assistant" || s === "agent" || s === "artisan") return "akno";
  if (s === "client") return "client";
  return s;
}

function parseLine(line: string): { speaker: TranscriptSpeaker | null; text: string } {
  const m = line.match(SPEAKER_LINE);
  if (m) {
    return {
      speaker: normalizeSpeaker(m[1]),
      text: (m[2] ?? "").trim(),
    };
  }
  return { speaker: null, text: line.trim() };
}

export function normalizeTranscriptLine(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?…,;:]+$/g, "")
    .trim();
}

function compactTranscriptChars(s: string): string {
  return normalizeTranscriptLine(s).replace(/\s/g, "");
}

/** Ligne suivante = même contenu (casse / ponctuation finale / espaces). */
export function transcriptLinesAreDuplicate(a: string, b: string): boolean {
  return normalizeTranscriptLine(a) === normalizeTranscriptLine(b);
}

function tokenizeTranscript(s: string): string[] {
  return normalizeTranscriptLine(s)
    .split(/\s+/)
    .filter(Boolean);
}

/** `longer` prolonge `shorter` (STT incrémental, y compris épellation). */
export function transcriptLineIsExtension(shorter: string, longer: string): boolean {
  if (transcriptLinesAreDuplicate(shorter, longer)) return true;
  const ns = normalizeTranscriptLine(shorter);
  const nl = normalizeTranscriptLine(longer);
  if (!ns || !nl) return false;

  if (nl.length > ns.length && nl.startsWith(ns)) {
    const rest = nl.slice(ns.length);
    return rest.startsWith(" ") || /^[,;.]/.test(rest);
  }

  const cs = compactTranscriptChars(shorter);
  const cl = compactTranscriptChars(longer);
  if (cs.length >= 2 && cl.startsWith(cs) && cl.length > cs.length) return true;

  const ws = tokenizeTranscript(shorter);
  const wl = tokenizeTranscript(longer);
  if (ws.length === 0) return false;

  if (ws.length === wl.length && ws.length >= 2) {
    let mismatch = -1;
    for (let i = 0; i < ws.length; i++) {
      if (ws[i] !== wl[i]) {
        if (mismatch >= 0) {
          mismatch = -2;
          break;
        }
        mismatch = i;
      }
    }
    if (mismatch === ws.length - 1) return true;
  }

  if (wl.length <= ws.length) return false;

  const sharedPrefix = Math.min(ws.length, wl.length) - 1;
  if (sharedPrefix >= 1) {
    let prefixOk = true;
    for (let i = 0; i < sharedPrefix; i++) {
      if (ws[i] !== wl[i]) {
        prefixOk = false;
        break;
      }
    }
    if (prefixOk) {
      const lastS = ws[ws.length - 1] ?? "";
      const lastL = wl[ws.length - 1] ?? "";
      if (lastL.startsWith(lastS) && lastS.length < lastL.length) return true;
      if (sharedPrefix >= 2 && wl.length >= ws.length) return true;
      if (lastS.length <= 3 && wl.length > ws.length) return true;
    }
  }

  return false;
}

function mergeSameSpeakerTurns(turns: TranscriptTurn[]): TranscriptTurn[] {
  const out: TranscriptTurn[] = [];
  for (const turn of turns) {
    const last = out[out.length - 1];
    if (!last || last.speaker !== turn.speaker) {
      out.push({ ...turn });
      continue;
    }
    if (transcriptLinesAreDuplicate(last.text, turn.text)) continue;
    if (transcriptLineIsExtension(last.text, turn.text)) {
      last.text = turn.text;
      continue;
    }
    if (transcriptLineIsExtension(turn.text, last.text)) continue;
    out.push({ ...turn });
  }
  return out;
}

export function parseAndCleanTranscript(
  raw: string | null | undefined,
): TranscriptTurn[] {
  const lines = (raw ?? "")
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const rough: TranscriptTurn[] = [];
  let lastSpeaker: TranscriptSpeaker = "client";

  for (const line of lines) {
    const { speaker, text } = parseLine(line);
    if (!text) continue;
    const sp = speaker ?? lastSpeaker;
    lastSpeaker = sp;
    rough.push({ speaker: sp, label: speakerLabel(sp), text });
  }

  return mergeSameSpeakerTurns(rough);
}

export function transcriptToPlainText(raw: string | null | undefined): string {
  return parseAndCleanTranscript(raw)
    .map((t) => `${t.label}: ${t.text}`)
    .join("\n");
}

/** Exemples extraits des captures f_02 / f_03 (tests manuels). */
export const TRANSCRIPT_CLEAN_FIXTURES = {
  f02: `Client: J'ai une fuite de
Client: J'ai une fuite dans mes toilettes.
Client: J'ai une fuite dans mes toilettes.
Client: Non, j'écoute.
Client: Non, j'ai coupé l'eau.
Client: Non, j'ai coupé l'eau.
Client: Euh, c'est en
Client: Euh, c'est en dessous.
Client: Euh, c'est en dessous.
Akno: D'accord, je note.`,
  f03: `Client: Euh, Kariane
Client: Euh, Kariane Bouzerda.
Client: Euh, Kariane Bouzerda, 9 arrobase
Client: Euh, Kariane Bouzerda, 9 arrobase gmail point com.
Client: Euh, Kariane Bouzerda, 9 arrobase gmail point com.
Client: K E R
Client: K E R Y A N
Client: K E R Y A N B O U Z
Client: K E R Y A N B O U Z E R D A
Client: K E R Y A N B O U Z E R D A, 9 arrobase gmail point com.
Client: K E R Y A N B O U Z E R D A, 9 arrobase gmail point com.
Client: 17
Client: 17, allez, Paul Gauguin, 60
Client: 17, allez, Paul Gauguin, 74 006
Client: 17, allez, Paul Gauguin, 74 600`,
} as const;

export function runTranscriptCleanSelfTest(): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  const f02 = parseAndCleanTranscript(TRANSCRIPT_CLEAN_FIXTURES.f02);
  const f02ClientUtterances = f02
    .filter((t) => t.speaker === "client")
    .map((t) => normalizeTranscriptLine(t.text));
  if (f02.length !== 5) {
    errors.push(`f02: attendu 5 tours, obtenu ${f02.length}: ${f02.map((t) => t.text).join(" | ")}`);
  }
  if (!f02ClientUtterances.includes("j'ai une fuite dans mes toilettes")) {
    errors.push("f02: phrase fuite toilettes manquante");
  }
  const fuiteCount = f02ClientUtterances.filter((t) =>
    t.includes("fuite dans mes toilettes"),
  ).length;
  if (fuiteCount !== 1) errors.push(`f02: doublon fuite (${fuiteCount})`);

  const f03 = parseAndCleanTranscript(TRANSCRIPT_CLEAN_FIXTURES.f03);
  const f03Texts = f03.map((t) => t.text);
  const gmailDupes = f03Texts.filter((t) =>
    t.toLowerCase().includes("gmail point com"),
  ).length;
  if (gmailDupes > 2) {
    errors.push(`f03: trop de lignes gmail (${gmailDupes})`);
  }
  const hasFinalAddress = f03Texts.some((t) => t.includes("74 600"));
  if (!hasFinalAddress) errors.push("f03: adresse finale 74 600 manquante");
  const partial17 = f03Texts.filter(
    (t) => /allez,\s*paul gauguin/i.test(t) && !/74\s*600/.test(t),
  ).length;
  if (partial17 > 0) errors.push(`f03: lignes partielles adresse restantes (${partial17})`);

  for (let i = 1; i < f02.length; i++) {
    if (f02[i].speaker === f02[i - 1].speaker) {
      if (transcriptLinesAreDuplicate(f02[i].text, f02[i - 1].text)) {
        errors.push("f02: doublons consécutifs même locuteur");
        break;
      }
    }
  }

  return { ok: errors.length === 0, errors };
}