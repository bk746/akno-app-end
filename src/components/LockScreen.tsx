/* AD-51 · Écran de verrouillage réel (Face ID / code à 6 chiffres), monté dans main.tsx au-dessus de l'app.
   Avant, l'interrupteur « Connexion avec Face ID » enregistrait une clé mais rien ne la demandait jamais. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import {
  anyLockOnDevice,
  checkCode,
  clearLock,
  getLock,
  isMissingGestureError,
  lockConfigured,
  RELOCK_AFTER_MS,
  unlockBio,
} from "../lib/lock";
import { supabase } from "../lib/supabase";
import { signOutAndCleanup } from "../lib/sessionCleanup";

export function LockScreen({ uid, onUnlock }: { uid: string; onUnlock: () => void }) {
  const rec = getLock(uid);
  const hasBio = !!rec?.cred;
  const hasCode = !!rec?.hash;
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoTried = useRef(false);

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
          onUnlock();
          return;
        }
        if (fromGesture) setMsg(hasCode ? "Face ID n'a pas abouti. Saisis ton code." : "Face ID n'a pas abouti. Réessaie.");
      } catch (err) {
        if (!isMissingGestureError(err, started, fromGesture)) {
          setMsg(hasCode ? "Face ID annulé. Saisis ton code." : "Face ID annulé. Réessaie.");
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, hasBio, hasCode, onUnlock, uid],
  );

  useEffect(() => {
    if (autoTried.current) return;
    autoTried.current = true;
    if (hasBio) void tryBio(false);
  }, [hasBio, tryBio]);

  const onCode = useCallback(
    (raw: string) => {
      const next = raw.replace(/\D/g, "").slice(0, 6);
      setCode(next);
      setMsg(null);
      if (next.length < 6) return;
      void (async () => {
        setBusy(true);
        const r = await checkCode(uid, next);
        setBusy(false);
        if (r === "ok") {
          onUnlock();
          return;
        }
        setCode("");
        if (r === "locked") {
          setMsg("Trop d'essais. Reconnecte-toi avec ton e-mail et ton mot de passe.");
          window.setTimeout(() => void leave(), 1800);
          return;
        }
        setMsg("Code incorrect.");
      })();
    },
    [leave, onUnlock, uid],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Akno est verrouillé"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147482000,
        background: "#f2f2f7",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        padding: "calc(env(safe-area-inset-top, 0px) + 24px) 32px calc(env(safe-area-inset-bottom, 0px) + 24px)",
        boxSizing: "border-box",
        textAlign: "center",
      }}
    >
      <Lock size={40} strokeWidth={1.8} color="#000" aria-hidden />
      <h1 style={{ margin: "16px 0 6px", fontSize: 22, lineHeight: "28px", fontWeight: 600, color: "#000" }}>
        Akno est verrouillé
      </h1>
      <p style={{ margin: 0, fontSize: 15, lineHeight: "20px", color: "#8e8e93" }}>
        {hasBio && hasCode ? "Utilise Face ID ou ton code." : hasBio ? "Utilise Face ID pour continuer." : "Saisis ton code à 6 chiffres."}
      </p>
      {hasCode ? (
        <input
          aria-label="Code à 6 chiffres"
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          maxLength={6}
          autoFocus={!hasBio}
          value={code}
          disabled={busy}
          onChange={(e) => onCode(e.target.value)}
          style={{
            marginTop: 28,
            width: 220,
            height: 50,
            borderRadius: 14,
            border: "none",
            background: "#fff",
            fontSize: 28,
            letterSpacing: 14,
            textAlign: "center",
            outline: "none",
            color: "#000",
          }}
        />
      ) : null}
      {msg ? (
        <p role="alert" style={{ margin: "12px 0 0", fontSize: 15, lineHeight: "20px", color: "#ff3b30" }}>
          {msg}
        </p>
      ) : null}
      {hasBio ? (
        <button
          type="button"
          onClick={() => void tryBio(true)}
          disabled={busy}
          style={{
            marginTop: 28,
            minHeight: 50,
            width: "100%",
            maxWidth: 320,
            border: "none",
            borderRadius: 14,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Utiliser Face ID
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => void leave()}
        style={{
          marginTop: 16,
          minHeight: 44,
          border: "none",
          background: "transparent",
          color: "#007aff",
          fontSize: 15,
          cursor: "pointer",
        }}
      >
        {hasCode ? "Code oublié ? Se déconnecter" : "Se déconnecter"}
      </button>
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
          <div aria-hidden style={{ position: "fixed", inset: 0, zIndex: 2147482000, background: "#f2f2f7" }} />
        )
      ) : null}
    </>
  );
}
