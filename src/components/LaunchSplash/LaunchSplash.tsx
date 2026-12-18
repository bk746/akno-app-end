/* AD-74 · Lancement rapide : le splash statique de index.html (petit « akno ») est relayé par celui-ci.
   Intro motion design · le bot réceptionniste arrive seul au centre, puis glisse à la place du « o »
   pendant que « a », « k », « n » se révèlent en cascade ; clignement + halo discret, sortie cinématique.
   Sortie dès MIN_MS si la partie Réception est prête, sinon au plus tard MAX_MS.
   L'app (rendue tout de suite avec la session locale) est déjà affichée dessous. Absent des pages publiques. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { runBootPreload } from "../../lib/preloadTabs";
import { IntroBot } from "./IntroBot";
import { markLaunchIntroDone } from "../../lib/launchIntro";
import "./LaunchSplash.css";

const MIN_MS = 1560;
const MAX_MS = 2100;
const FADE_MS = 320;

const PUBLIC_PATHS = [/^\/r\//, /^\/reserver\//, /^\/accept\//, /^\/payer\//, /^\/cgv/, /^\/confidentialite/, /^\/mentions-legales/];

function isPublicPath(): boolean {
  if (typeof window === "undefined") return true;
  const p = window.location.pathname;
  return PUBLIC_PATHS.some((re) => re.test(p));
}

/** Préchargement Réception (déjà lancé par main.tsx, dédupliqué) : ne rejette jamais, plafonné. */
function firstLoad(): Promise<unknown> {
  return runBootPreload().catch(() => undefined);
}

/* Proportions de repli (em) : hauteur d'x du « o » en SF Pro Display Bold ≈ 0,53 em. */
const X_HEIGHT = 0.53;
const BOT_RATIO = 0.54;

type BotBox = { left: number; top: number; size: number; dx: number; dy: number };

type GlyphInk = { left: number; right: number; ascent: number; descent: number };

/** Bornes réelles (px) du tracé d'un glyphe, relatives à son origine et à sa ligne de base. */
function measureGlyphInk(ch: string, cs: CSSStyleDeclaration): GlyphInk | null {
  try {
    const fs = parseFloat(cs.fontSize) || 64;
    const pad = Math.ceil(fs);
    const c = document.createElement("canvas");
    c.width = pad * 4;
    c.height = pad * 4;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(ch, pad, pad * 2);
    const { data } = ctx.getImageData(0, 0, c.width, c.height);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        if (data[(y * c.width + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (!isFinite(x0) || !isFinite(y0)) return null;
    return { left: x0 - pad, right: x1 + 1 - pad, ascent: pad * 2 - y0, descent: y1 + 1 - pad * 2 };
  } catch {
    return null;
  }
}

export function LaunchSplash() {
  const [phase, setPhase] = useState<"show" | "out" | "gone">(() => (isPublicPath() ? "gone" : "show"));
  const logoRef = useRef<HTMLDivElement>(null);
  const oRef = useRef<HTMLSpanElement>(null);
  const probeRef = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState<BotBox | null>(null);

  useLayoutEffect(() => {
    const logo = logoRef.current;
    const oEl = oRef.current;
    const probe = probeRef.current;
    if (!logo || !oEl || !probe) return;
    const fs = parseFloat(getComputedStyle(logo).fontSize) || 64;
    const lr = logo.getBoundingClientRect();
    const o = oEl.getBoundingClientRect();
    // Ligne de base : bas d'un inline-block vide de hauteur 0, aligné sur la ligne de base.
    const baseline = probe.getBoundingClientRect().bottom;
    // Centre optique du « o » : tracé réel du « o » relevé dans un canvas (même police), pour poser le bot
    // exactement sur le « o », quelle que soit la police (SF Pro sur iPhone).
    let cx = o.left + o.width / 2;
    let cy = baseline - fs * X_HEIGHT * 0.5;
    let d = fs * BOT_RATIO;
    const ink = measureGlyphInk("o", getComputedStyle(logo));
    if (ink) {
      // Le « o » est la dernière lettre : le bord droit de sa boîte coïncide avec le bord droit de son tracé.
      const originX = o.right - ink.right;
      cx = originX + (ink.left + ink.right) / 2;
      cy = baseline - (ink.ascent - ink.descent) / 2;
      d = Math.max(ink.right - ink.left, ink.ascent + ink.descent);
    }
    // Décalage pour que le bot parte du centre exact de l'écran (phase 1), puis revienne à sa place (phase 2).
    const dx = window.innerWidth / 2 - cx;
    const dy = window.innerHeight / 2 - cy;
    setBox({ left: cx - lr.left - d / 2, top: cy - lr.top - d / 2, size: d, dx, dy });
  }, []);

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
    // Fin de l'intro : l'écran de verrouillage (déjà dessous, même fond noir) peut lancer Face ID.
    markLaunchIntroDone();
    const t = window.setTimeout(() => setPhase("gone"), FADE_MS + 40);
    return () => window.clearTimeout(t);
  }, [phase]);

  if (phase === "gone") {
    markLaunchIntroDone();
    return null;
  }

  return (
    <div
      className={`launch-splash${phase === "out" ? " launch-splash--out" : ""}${box ? " launch-splash--ready" : ""}`}
      role="presentation"
      aria-hidden="true"
    >
      <div className="launch-splash__stage">
        <div ref={logoRef} className="launch-splash__logo">
          <span className="launch-splash__word">
            <span className="launch-splash__clip launch-splash__clip--1"><span className="launch-splash__letter">a</span></span>
            <span className="launch-splash__clip launch-splash__clip--2"><span className="launch-splash__letter">k</span></span>
            <span className="launch-splash__clip launch-splash__clip--3"><span className="launch-splash__letter">n</span></span>
            <span ref={oRef} className="launch-splash__o">o</span>
            <span ref={probeRef} className="launch-splash__probe" />
          </span>
          {box && (
            <>
              <span
                className="launch-splash__mover launch-splash__mover--halo"
                style={{ left: box.left, top: box.top, width: box.size, height: box.size, "--dx": `${box.dx}px`, "--dy": `${box.dy}px` } as CSSProperties}
              >
                <span className="launch-splash__halo" />
              </span>
              <span
                className="launch-splash__mover"
                style={{ left: box.left, top: box.top, width: box.size, height: box.size, "--dx": `${box.dx}px`, "--dy": `${box.dy}px` } as CSSProperties}
              >
                <span className="launch-splash__halo-near" />
                <span className="launch-splash__pop">
                  <IntroBot size={box.size} />
                </span>
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
