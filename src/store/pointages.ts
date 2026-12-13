import { getAuthUser, supabase } from "../lib/supabase";
import { readChantierReglages } from "./chantierReglages";
import { fmtDate, fmtNumber } from "../lib/intlCache";

export type ChantierPointage = {
  id: string;
  chantierId: string;
  /** `null` = l'artisan (Moi). */
  employeId: string | null;
  jour: string;
  minutes: number;
  note: string;
};

export type PointageSaveInput = {
  employeId: string | null;
  jour: string;
  minutes: number;
  note: string;
};

export type PointageSaveResult =
  | { ok: true; pointage: ChantierPointage }
  | { ok: false };

export function formatPointageDuration(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

export function formatPointageDayShort(iso: string): string {
  return fmtDate(new Date(`${iso}T12:00:00`), "fr-FR", {
    day: "numeric",
    month: "short",
  });
}

function parseHourlyRate(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const n = Number.parseFloat(raw.replace(",", ".").trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function reglagesHaveAnyHourlyRate(
  membres: Record<string, { hourlyRate: string }> = readChantierReglages()
    .equipe.membres,
): boolean {
  return Object.values(membres).some((m) => parseHourlyRate(m.hourlyRate) !== null);
}

export type PointageSummary = {
  totalMinutes: number;
  totalLabel: string;
  costEur: number | null;
  costLabel: string | null;
  showCostExclusionNote: boolean;
};

export function summarizeChantierPointages(
  pointages: ChantierPointage[],
  membres: Record<string, { hourlyRate: string }> = readChantierReglages()
    .equipe.membres,
): PointageSummary {
  let totalMinutes = 0;
  let cost = 0;
  const anyRate = reglagesHaveAnyHourlyRate(membres);
  let excludedFromCost = false;

  for (const p of pointages) {
    totalMinutes += p.minutes;
    if (!anyRate) continue;
    if (p.employeId === null) {
      excludedFromCost = true;
      continue;
    }
    const rate = parseHourlyRate(membres[p.employeId]?.hourlyRate);
    if (rate === null) {
      excludedFromCost = true;
      continue;
    }
    cost += (p.minutes / 60) * rate;
  }

  const costLabel =
    anyRate && pointages.length > 0
      ? fmtNumber(cost, "fr-FR", {
          style: "currency",
          currency: "EUR",
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
      : null;

  return {
    totalMinutes,
    totalLabel: formatPointageDuration(totalMinutes),
    costEur: anyRate ? cost : null,
    costLabel,
    showCostExclusionNote: anyRate && excludedFromCost,
  };
}

function mapPointageRow(row: Record<string, unknown>): ChantierPointage {
  return {
    id: String(row.id),
    chantierId: String(row.chantier_id),
    employeId:
      row.employe_id === null || row.employe_id === undefined
        ? null
        : String(row.employe_id),
    jour: String(row.jour),
    minutes: Number(row.minutes) || 0,
    note: String(row.note ?? ""),
  };
}

export async function fetchChantierPointagesMap(
  artisanId: string,
  chantierIds: string[],
): Promise<Map<string, ChantierPointage[]>> {
  const map = new Map<string, ChantierPointage[]>();
  if (chantierIds.length === 0) return map;
  for (const id of chantierIds) map.set(id, []);

  const { data, error } = await supabase
    .from("chantier_pointages")
    .select("id, chantier_id, employe_id, jour, minutes, note")
    .eq("artisan_id", artisanId)
    .in("chantier_id", chantierIds)
    .order("jour", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("[pointages] fetch", error.message);
    return map;
  }
  for (const row of data ?? []) {
    const p = mapPointageRow(row as Record<string, unknown>);
    const list = map.get(p.chantierId);
    if (list) list.push(p);
  }
  return map;
}

export async function insertChantierPointage(
  chantierId: string,
  input: PointageSaveInput,
): Promise<PointageSaveResult> {
  const user = await getAuthUser();
  if (!user || input.minutes <= 0) return { ok: false };
  const { data, error } = await supabase
    .from("chantier_pointages")
    .insert({
      chantier_id: chantierId,
      artisan_id: user.id,
      employe_id: input.employeId,
      jour: input.jour,
      minutes: input.minutes,
      note: input.note.trim() || null,
    })
    .select("id, chantier_id, employe_id, jour, minutes, note")
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, pointage: mapPointageRow(data as Record<string, unknown>) };
}

export async function updateChantierPointage(
  chantierId: string,
  pointageId: string,
  input: PointageSaveInput,
): Promise<PointageSaveResult> {
  const user = await getAuthUser();
  if (!user || input.minutes <= 0) return { ok: false };
  const { data, error } = await supabase
    .from("chantier_pointages")
    .update({
      employe_id: input.employeId,
      jour: input.jour,
      minutes: input.minutes,
      note: input.note.trim() || null,
    })
    .eq("id", pointageId)
    .eq("chantier_id", chantierId)
    .eq("artisan_id", user.id)
    .select("id, chantier_id, employe_id, jour, minutes, note")
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, pointage: mapPointageRow(data as Record<string, unknown>) };
}

export async function deleteChantierPointageRemote(
  chantierId: string,
  pointageId: string,
): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  const { error } = await supabase
    .from("chantier_pointages")
    .delete()
    .eq("id", pointageId)
    .eq("chantier_id", chantierId)
    .eq("artisan_id", user.id);
  return !error;
}

export function newPointageId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `ptg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}