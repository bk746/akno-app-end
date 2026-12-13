import { getAuthUser, supabase } from "../lib/supabase";
import { readChantierReglages } from "./chantierReglages";

export type ChantierChecklistItem = {
  id: string;
  chantierId: string;
  label: string;
  fait: boolean;
  position: number;
  faitAt: string | null;
};

export type ChecklistMutationResult = "ok" | "failed";

function mapChecklistRow(row: Record<string, unknown>): ChantierChecklistItem {
  return {
    id: String(row.id),
    chantierId: String(row.chantier_id),
    label: String(row.label ?? "").trim(),
    fait: Boolean(row.fait),
    position: Number(row.position) || 0,
    faitAt:
      row.fait_at === null || row.fait_at === undefined
        ? null
        : String(row.fait_at),
  };
}

export function checklistProgress(items: ChantierChecklistItem[]): {
  done: number;
  total: number;
} {
  const total = items.length;
  const done = items.filter((i) => i.fait).length;
  return { done, total };
}

/**
 * Avancement affiché partout (liste, fiche, historique) : même chiffre dans
 * toutes les vues. Checklist si elle existe, sinon progression par les dates.
 */
export function chantierAvancementPercent(chantier: {
  checklist?: ChantierChecklistItem[] | null;
  progress: number;
  status: string;
}): number {
  if (chantier.status === "Terminé") return 100;
  const { done, total } = checklistProgress(chantier.checklist ?? []);
  if (total > 0) return Math.round((done / total) * 100);
  const p = Number(chantier.progress);
  return Math.min(100, Math.max(0, Number.isFinite(p) ? p : 0));
}

export function uncheckedChecklistCount(items: ChantierChecklistItem[]): number {
  return items.filter((i) => !i.fait).length;
}

export async function fetchChantierChecklistMap(
  artisanId: string,
  chantierIds: string[],
): Promise<Map<string, ChantierChecklistItem[]>> {
  const map = new Map<string, ChantierChecklistItem[]>();
  if (chantierIds.length === 0) return map;
  for (const id of chantierIds) map.set(id, []);

  const { data, error } = await supabase
    .from("chantier_checklist")
    .select("id, chantier_id, label, fait, position, fait_at")
    .eq("artisan_id", artisanId)
    .in("chantier_id", chantierIds)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    console.warn("[checklist] fetch", error.message);
    return map;
  }
  for (const row of data ?? []) {
    const item = mapChecklistRow(row as Record<string, unknown>);
    const list = map.get(item.chantierId);
    if (list) list.push(item);
  }
  return map;
}

/** Préfixe des tâches affichées avant que Supabase ait renvoyé leurs vrais id. */
export const PENDING_CHECKLIST_ID_PREFIX = "pending-checklist-";

export function isPendingChecklistItemId(id: string): boolean {
  return id.startsWith(PENDING_CHECKLIST_ID_PREFIX);
}

/**
 * Checklist par défaut affichée tout de suite sur un nouveau chantier (même
 * contenu que celle que Supabase va créer), pour que la fiche s'ouvre complète.
 */
export function buildPendingDefaultChecklist(
  chantierId: string,
): ChantierChecklistItem[] {
  return defaultLabelsFromReglages().map((label, position) => ({
    id: `${PENDING_CHECKLIST_ID_PREFIX}${chantierId}-${position}`,
    chantierId,
    label,
    fait: false,
    position,
    faitAt: null,
  }));
}

function defaultLabelsFromReglages(): string[] {
  return readChantierReglages()
    .finChantier.checklist.map((c) => c.label.trim())
    .filter((label) => label.length > 0);
}

export async function seedDefaultChecklistForChantier(
  chantierId: string,
  artisanId: string,
): Promise<ChantierChecklistItem[] | null> {
  const labels = defaultLabelsFromReglages();
  if (labels.length === 0) return [];

  const { count, error: countErr } = await supabase
    .from("chantier_checklist")
    .select("id", { count: "exact", head: true })
    .eq("chantier_id", chantierId)
    .eq("artisan_id", artisanId);
  if (countErr) {
    console.warn("[checklist] seed count", countErr.message);
    return null;
  }
  if ((count ?? 0) > 0) return null;

  const rows = labels.map((label, position) => ({
    chantier_id: chantierId,
    artisan_id: artisanId,
    label,
    position,
    fait: false,
  }));
  const { data, error } = await supabase
    .from("chantier_checklist")
    .insert(rows)
    .select("id, chantier_id, label, fait, position, fait_at");
  if (error || !data) {
    console.warn("[checklist] seed insert", error?.message);
    return null;
  }
  return data.map((r) => mapChecklistRow(r as Record<string, unknown>));
}

export async function insertChecklistItem(
  chantierId: string,
  label: string,
  position: number,
): Promise<{ ok: true; item: ChantierChecklistItem } | { ok: false }> {
  const user = await getAuthUser();
  const trimmed = label.trim();
  if (!user || !trimmed) return { ok: false };
  const { data, error } = await supabase
    .from("chantier_checklist")
    .insert({
      chantier_id: chantierId,
      artisan_id: user.id,
      label: trimmed,
      position,
      fait: false,
    })
    .select("id, chantier_id, label, fait, position, fait_at")
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, item: mapChecklistRow(data as Record<string, unknown>) };
}

export async function updateChecklistItemDone(
  chantierId: string,
  itemId: string,
  fait: boolean,
): Promise<{ ok: true; item: ChantierChecklistItem } | { ok: false }> {
  const user = await getAuthUser();
  if (!user) return { ok: false };
  const fait_at = fait ? new Date().toISOString() : null;
  const { data, error } = await supabase
    .from("chantier_checklist")
    .update({ fait, fait_at })
    .eq("id", itemId)
    .eq("chantier_id", chantierId)
    .eq("artisan_id", user.id)
    .select("id, chantier_id, label, fait, position, fait_at")
    .single();
  if (error || !data) return { ok: false };
  return { ok: true, item: mapChecklistRow(data as Record<string, unknown>) };
}

export async function deleteChecklistItemRemote(
  chantierId: string,
  itemId: string,
): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  const { error } = await supabase
    .from("chantier_checklist")
    .delete()
    .eq("id", itemId)
    .eq("chantier_id", chantierId)
    .eq("artisan_id", user.id);
  return !error;
}