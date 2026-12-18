/* AD-51 · Écran de verrouillage réel (Face ID / code à 4 ou 6 chiffres), monté dans main.tsx au-dessus de l'app.
   Avant, l'interrupteur « Connexion avec Face ID » enregistrait une clé mais rien ne la demandait jamais.
   AD-136 · Écran noir façon Apple (pastilles + pavé numérique intégré), choix 4 ou 6 chiffres. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Delete, Lock, LockOpen, ScanFace } from "lucide-react";
import {
  anyLockOnDevice,
  checkCode,
  clearLock,
  getCodeLength,
  getLock,
  isMissingGestureError,
  lockConfigured,
  RELOCK_AFTER_MS,
  unlockBio,
} from "../lib/lock";
import { supabase } from "../lib/supabase";
import { signOutAndCleanup } from "../lib/sessionCleanup";
import "./LockScreen.css";
import { onLaunchIntroDone } from "../lib/launchIntro";

const KEYS: { d: string; l: string }[] = [
  { d: "1", l: "" },
  { d: "2", l: "ABC" },
  { d: "3", l: "DEF" },
  { d: "4", l: "GHI" },
  { d: "5", l: "JKL" },
  { d: "6", l: "MNO" },
  { d: "7", l: "PQRS" },
  { d: "8", l: "TUV" },
  { d: "9", l: "WXYZ" },
];

export function LockScreen({ uid, onUnlock }: { uid: string; onUnlock: () => void }) {
  const rec = getLock(uid);
  const hasBio = !!rec?.cred;
  const hasCode = !!rec?.hash;
  const codeLen = getCodeLength(uid);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(0);
  const [isError, setIsError] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [exiting, setExiting] = useState(false);
  const unlockingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const onUnlockRef = useRef(onUnlock);
  onUnlockRef.current = onUnlock;
  const autoTried = useRef(false);
  const checking = useRef(false);
  const codeRef = useRef("");
  const busyRef = useRef(false);
  busyRef.current = busy;

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.length = 0;
    };
  }, []);

  /** AD-137 · Déverrouillage réussi : cadenas ouvert (110 ms) puis sortie fluide (280 ms), onUnlock() à 400 ms. */
  const triggerUnlock = useCallback(() => {
    if (unlockingRef.current) return;
    unlockingRef.current = true;
    setUnlocked(true);
    setMsg(null);
    const reduce =
      typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setExiting(true);
      timersRef.current.push(window.setTimeout(() => onUnlockRef.current(), 160));
      return;
    }
    timersRef.current.push(window.setTimeout(() => setExiting(true), 110));
    timersRef.current.push(window.setTimeout(() => onUnlockRef.current(), 400));
  }, []);

  const leave = useCallback(async () => {
    clearLock(uid);
    await signOutAndCleanup();
  }, [uid]);

  const tryBio = useCallback(
    async (fromGesture: boolean) => {
      if (!hasBio || busy) return;
      setBusy(true);
      const started = performance.now();
      try {
        if (await unlockBio(uid)) {
          triggerUnlock();
          return;
        }
        if (fromGesture) {
          setIsError(false);
          setMsg(hasCode ? "Face ID n'a pas abouti. Saisis ton code." : "Face ID n'a pas abouti. Réessaie.");
        }
      } catch (err) {
        if (!isMissingGestureError(err, started, fromGesture)) {
          setIsError(false);
          setMsg(hasCode ? "Face ID annulé. Saisis ton code." : "Face ID annulé. Réessaie.");
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, hasBio, hasCode, triggerUnlock, uid],
  );

  useEffect(() => {
    if (autoTried.current || !hasBio) return;
    // Face ID automatique seulement une fois l'intro logo terminée (immédiat au reverrouillage).
    return onLaunchIntroDone(() => {
      if (autoTried.current) return;
      autoTried.current = true;
      void tryBio(false);
    });
  }, [hasBio, tryBio]);

  const submit = useCallback(
    (next: string) => {
      if (checking.current) return;
      checking.current = true;
      void (async () => {
        setBusy(true);
        const r = await checkCode(uid, next);
        setBusy(false);
        if (r === "ok") {
          triggerUnlock();
          return;
        }
        codeRef.current = "";
        setCode("");
        setShake((n) => n + 1);
        setIsError(true);
        checking.current = false;
        if (r === "locked") {
          setMsg("Trop d'essais. Reconnecte-toi avec ton e-mail et ton mot de passe.");
          window.setTimeout(() => void leave(), 1800);
          return;
        }
        setMsg("Code incorrect.");
      })();
    },
    [leave, triggerUnlock, uid],
  );

  const pushDigit = useCallback(
    (d: string) => {
      if (!hasCode || checking.current || busyRef.current || unlockingRef.current) return;
      const prev = codeRef.current;
      if (prev.length >= codeLen) return;
      const next = prev + d;
      codeRef.current = next;
      setCode(next);
      setMsg(null);
      setIsError(false);
      setShake(0);
      if (next.length === codeLen) submit(next);
    },
    [codeLen, hasCode, submit],
  );

  const popDigit = useCallback(() => {
    if (checking.current || unlockingRef.current) return;
    const next = codeRef.current.slice(0, -1);
    codeRef.current = next;
    setCode(next);
  }, []);

  useEffect(() => {
    if (!hasCode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        popDigit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasCode, popDigit, pushDigit]);

  const forgot = (
    <button type="button" className="akno-lock__forgot" onClick={() => void leave()}>
      {hasCode ? "Code oublié ? Se déconnecter" : "Se déconnecter"}
    </button>
  );

  if (!hasCode) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Akno est verrouillé" className={`akno-lock akno-lock--bio${exiting ? " akno-lock--exiting" : ""}`}>
        {unlocked ? (
          <LockOpen size={44} strokeWidth={1.5} color="#fff" className="akno-lock__bio-icon akno-lock__lock--open" aria-hidden />
        ) : (
          <ScanFace size={44} strokeWidth={1.5} color="#fff" className="akno-lock__bio-icon" aria-hidden />
        )}
        <h1 className="akno-lock__title">Akno est verrouillé</h1>
        <p className={`akno-lock__msg${isError ? " akno-lock__msg--error" : ""}`} role={msg ? "alert" : undefined}>
          {msg ?? (hasBio ? "Utilise Face ID pour continuer." : "")}
        </p>
        {hasBio ? (
          <button type="button" className="akno-lock__bio-btn" onClick={() => void tryBio(true)} disabled={busy || unlocked}>
            Utiliser Face ID
          </button>
        ) : null}
        {forgot}
      </div>
    );
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Akno est verrouillé" className={`akno-lock${exiting ? " akno-lock--exiting" : ""}`}>
      <div className="akno-lock__top">
        {unlocked ? (
          <LockOpen
            size={20}
            strokeWidth={1.8}
            color="rgba(255,255,255,0.85)"
            className="akno-lock__lock akno-lock__lock--open"
            aria-hidden
          />
        ) : (
          <Lock size={20} strokeWidth={1.8} color="rgba(255,255,255,0.85)" className="akno-lock__lock" aria-hidden />
        )}
        <h1 className="akno-lock__title">Saisis ton code</h1>
        <div
          key={shake}
          className={`akno-lock__dots${codeLen === 6 ? " akno-lock__dots--six" : ""}${shake ? " akno-lock__dots--shake" : ""}`}
          aria-label={`${code.length} chiffre${code.length > 1 ? "s" : ""} sur ${codeLen}`}
          role="status"
        >
          {Array.from({ length: codeLen }, (_, i) => (
            <span key={i} className={`akno-lock__dot${i < code.length ? " akno-lock__dot--on" : ""}`} aria-hidden />
          ))}
        </div>
        <p className={`akno-lock__msg${isError ? " akno-lock__msg--error" : ""}`} role={msg ? "alert" : undefined}>
          {msg ?? ""}
        </p>
      </div>

      <div className="akno-lock__pad" role="group" aria-label="Pavé numérique">
        {KEYS.map(({ d, l }) => (
          <button key={d} type="button" className="akno-lock__key" onClick={() => pushDigit(d)} aria-label={d}>
            <span className="akno-lock__digit">{d}</span>
            <span className="akno-lock__letters" aria-hidden>
              {l || "\u00a0"}
            </span>
          </button>
        ))}
        {hasBio ? (
          <button
            type="button"
            className="akno-lock__fn"
            onClick={() => void tryBio(true)}
            disabled={busy || unlocked}
            aria-label="Utiliser Face ID"
          >
            <ScanFace size={28} strokeWidth={1.6} aria-hidden />
          </button>
        ) : (
          <span className="akno-lock__spacer" aria-hidden />
        )}
        <button type="button" className="akno-lock__key" onClick={() => pushDigit("0")} aria-label="0">
          <span className="akno-lock__digit akno-lock__digit--solo">0</span>
        </button>
        <button
          type="button"
          className={`akno-lock__fn${code.length > 0 ? "" : " akno-lock__fn--hidden"}`}
          onClick={popDigit}
          aria-label="Effacer"
          aria-hidden={code.length === 0}
          tabIndex={code.length > 0 ? 0 : -1}
        >
          <Delete size={24} strokeWidth={1.6} aria-hidden />
        </button>
      </div>

      {forgot}
    </div>
  );
}

/** Faut-il reverrouiller au retour au premier plan ? (5 min ou plus en arrière-plan, verrou configuré pour ce compte) */
export function shouldRelock(hiddenAt: number | null, now: number, uid: string): boolean {
  if (hiddenAt == null || !uid) return false;
  return now - hiddenAt >= RELOCK_AFTER_MS && lockConfigured(uid);
}

/** Enveloppe l'app : affiche l'écran de verrouillage au lancement et après 5 min en arrière-plan. */
export function LockGate({ children }: { children: ReactNode }) {
  const [uid, setUid] = useState<string | null>(null);
  const [locked, setLocked] = useState(() => anyLockOnDevice());
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!alive) return;
      const id = session?.user?.id || "";
      setUid(id);
      if (!id || !lockConfigured(id)) setLocked(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const id = session?.user?.id || "";
      setUid(id);
      // Déconnexion : plus rien à protéger. (Une connexion fraîche par mot de passe n'active jamais le verrou.)
      if (event === "SIGNED_OUT" || !id) setLocked(false);
    });
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const since = hiddenAt.current;
      hiddenAt.current = null;
      if (since == null || Date.now() - since < RELOCK_AFTER_MS) return;
      const now = Date.now();
      void supabase.auth.getSession().then(({ data: { session } }) => {
        const id = session?.user?.id || "";
        if (shouldRelock(since, now, id)) {
          setUid(id);
          setLocked(true);
        }
      });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return (
    <>
      {children}
      {locked ? (
        uid ? (
          <LockScreen uid={uid} onUnlock={() => setLocked(false)} />
        ) : (
          <div aria-hidden style={{ position: "fixed", inset: 0, zIndex: 2147482000, background: "#000" }} />
        )
      ) : null}
    </>
  );
}
