/** Liens iOS de la fiche chantier : itinéraire (Plans, Waze, Google Maps), appel, SMS. */

export type ItineraryApp = "plans" | "waze" | "google";

export type ItineraryTarget = {
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
};

function coords(t: ItineraryTarget): { lat: number; lng: number } | null {
  const lat = Number(t.lat);
  const lng = Number(t.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function hasItineraryTarget(t: ItineraryTarget): boolean {
  return Boolean(t.address?.trim()) || coords(t) !== null;
}

export function itineraryUrl(app: ItineraryApp, t: ItineraryTarget): string | null {
  const address = (t.address ?? "").trim();
  const c = coords(t);
  if (!address && !c) return null;
  const q = encodeURIComponent(address);
  if (app === "plans") {
    return c
      ? `https://maps.apple.com/?daddr=${c.lat},${c.lng}${address ? `&q=${q}` : ""}`
      : `https://maps.apple.com/?daddr=${q}`;
  }
  if (app === "waze") {
    return c
      ? `https://waze.com/ul?ll=${c.lat},${c.lng}&navigate=yes`
      : `https://waze.com/ul?q=${q}&navigate=yes`;
  }
  const dest = c ? `${c.lat},${c.lng}` : q;
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
}

export function openItinerary(app: ItineraryApp, t: ItineraryTarget): void {
  const url = itineraryUrl(app, t);
  if (!url) return;
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Numéro composable : chiffres et « + » de tête uniquement. */
export function dialableNumber(phone: string | null | undefined): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  const plus = raw.startsWith("+") ? "+" : "";
  const digits = raw.replace(/\D/g, "");
  return digits ? `${plus}${digits}` : "";
}

export function telHref(phone: string | null | undefined): string | null {
  const n = dialableNumber(phone);
  return n ? `tel:${n}` : null;
}

export function smsHref(phone: string | null | undefined): string | null {
  const n = dialableNumber(phone);
  return n ? `sms:${n}` : null;
}

export function openSms(phone: string | null | undefined): void {
  const href = smsHref(phone);
  if (href) window.location.href = href;
}
