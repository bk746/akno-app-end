/* AD-59 · Écran de lancement : fond noir Akno, wordmark blanc centré, spinner fin dans le tiers bas.
   <App /> se charge dessous pendant ce temps. Sortie en fondu dès que min 950 ms ET session/identité prêtes
   (plafond strict 1800 ms). Absent des pages publiques. */
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import { refreshArtisanIdentity } from "../../lib/artisanIdentity";
import "./LaunchSplash.css";

const MIN_MS = 950;
const MAX_MS = 1800;
const FADE_MS = 250;

const PUBLIC_PATHS = [/^\/r\//, /^\/reserver\//, /^\/accept\//, /^\/payer\//, /^\/cgv/, /^\/confidentialite/, /^\/mentions-legales/];

function isPublicPath(): boolean {
  if (typeof window === "undefined") return true;
  const p = window.location.pathname;
  return PUBLIC_PATHS.some((re) => re.test(p));
}

/** Session locale + identité (déjà lancées par preloadTabs, dédupliquées) : jamais bloquant. */
function firstLoad(): Promise<unknown> {
  return supabase.auth
    .getSession()
    .then(({ data: { session } }) => (session?.user ? refreshArtisanIdentity() : undefined))
    .catch(() => undefined);
}

export function LaunchSplash() {
  const [phase, setPhase] = useState<"show" | "out" | "gone">(() => (isPublicPath() ? "gone" : "show"));

  useEffect(() => {
    if (phase !== "show") return;
    let done = false;
    const start = performance.now();
    let timer: number | undefined;
    const leave = () => {
      if (done) return;
      done = true;
      setPhase("out");
    };
    const minTimer = window.setTimeout(() => {
      // Min atteint : on part dès que le chargement est prêt (ou au plafond).
      void firstLoad().then(() => {
        const wait = Math.max(0, MIN_MS - (performance.now() - start));
        timer = window.setTimeout(leave, wait);
      });
    }, MIN_MS);
    const capTimer = window.setTimeout(leave, MAX_MS);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(capTimer);
      if (timer) window.clearTimeout(timer);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "out") return;
    const t = window.setTimeout(() => setPhase("gone"), FADE_MS + 40);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") return null;

  return (
    <div
      className={`launch-splash${phase === "out" ? " launch-splash--out" : ""}`}
      role="presentation"
      aria-hidden="true"
    >
      <div className="launch-splash__logo">akno</div>
      <svg className="launch-splash__spinner" width="26" height="26" viewBox="0 0 26 26" fill="none">
        <circle cx="13" cy="13" r="10.5" stroke="rgba(255,255,255,0.18)" strokeWidth="2.25" />
        <path d="M13 2.5a10.5 10.5 0 0 1 10.5 10.5" stroke="#fff" strokeWidth="2.25" strokeLinecap="round" />
      </svg>
    </div>
  );
}
