import { supabase } from "../../lib/supabase";
import { readReceptionConfigBlob } from "./agendaSetupSave";

export type ChantierRayonKm = 10 | 20 | 30 | 50;

export type ChantierSetupPrefs = {
  depot: string;
  rayon_km: ChantierRayonKm;
  done?: boolean;
};

const GEOCODE_TIMEOUT_MS = 8000;

export function chantierFromRaw(raw: unknown): ChantierSetupPrefs | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const chantier = (raw as Record<string, unknown>).chantier;
  if (!chantier || typeof chantier !== "object" || Array.isArray(chantier)) return null;
  const o = chantier as Record<string, unknown>;
  const rayon = Number(o.rayon_km);
  const validRayon =
    rayon === 10 || rayon === 20 || rayon === 30 || rayon === 50;
  const depot = typeof o.depot === "string" ? o.depot.trim() : "";
  if (!validRayon || !depot) return null;
  return {
    depot,
    rayon_km: rayon as ChantierRayonKm,
    done: o.done === true,
  };
}

export async function restoreChantierOnReceptionConfig(
  meta: ChantierSetupPrefs,
): Promise<void> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId || !meta.done) return;
  const prev = await readReceptionConfigBlob();
  await supabase
    .from("artisans")
    .update({ reception_config: { ...prev, chantier: meta } })
    .eq("id", userId);
}

export async function geocodeDepotAddress(
  address: string,
): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(null);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mk = (window as any).mapkit;
    if (!mk?.Geocoder) {
      resolve(null);
      return;
    }
    let done = false;
    const finish = (v: { lat: number; lng: number } | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      resolve(v);
    };
    const timer = window.setTimeout(() => finish(null), GEOCODE_TIMEOUT_MS);
    try {
      new mk.Geocoder({ language: "fr-FR" }).lookup(
        address,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (error: unknown, data: any) => {
          const coord = data?.results?.[0]?.coordinate;
          if (error || !coord) {
            finish(null);
            return;
          }
          finish({ lat: coord.latitude, lng: coord.longitude });
        },
      );
    } catch {
      finish(null);
    }
  });
}

export async function saveChantierSetup(input: {
  metierLabel: string;
  depot: string;
  rayonKm: ChantierRayonKm;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const userId = session?.user?.id;
  if (!userId) return { ok: false, error: "Non authentifié." };

  const prev = await readReceptionConfigBlob();
  const chantier: ChantierSetupPrefs = {
    depot: input.depot.trim(),
    rayon_km: input.rayonKm,
    done: true,
  };

  const { error } = await supabase
    .from("artisans")
    .update({
      entreprise_metier: input.metierLabel.trim() || null,
      reception_config: { ...prev, chantier },
    })
    .eq("id", userId);

  if (error) return { ok: false, error: error.message || "save_failed" };

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("akno-chantier-setup-saved", { detail: chantier }),
    );
  }

  return { ok: true };
}