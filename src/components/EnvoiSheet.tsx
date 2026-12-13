import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ModalSheet } from "./ModalSheet/ModalSheet";
import { supabase } from "../lib/supabase";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { openAbonnement } from "../lib/accountApi";
import { checkFactureClientPro, flushFacturePersist, refreshFactureFromSupabase } from "../store/factures";
import { ensureDocumentCoFromArtisans } from "../store/facturationSettings";
import { MOTION_CHECK_DRAW, MOTION_FADE, MOTION_SPRING_STANDARD } from "../lib/motion";
import { PLAN_LIMITS, normalizePlanId, type PlanId } from "../onboarding/plans";
import "./EnvoiSheet.css";

export type EnvoisQuota = {
  used: number;
  limit: number | null;
  plan: PlanId | null;
};

type SendChannel = "email" | "sms";
type SendPhase = "idle" | "sending" | "success";

export type EnvoiSheetProps = {
  open: boolean;
  onClose: () => void;
  /** Ex. « Envoyer le devis » */
  title: string;
  /** Ex. numéro D-… / F-… */
  subtitle?: string;
  kind: "devis" | "facture";
  documentId: string;
  defaultEmail?: string;
  defaultPhone?: string;
  buildPdfPayload: () => Promise<{
    pdfBase64: string;
    filename: string;
  } | null>;
  onSendSuccess: (channel: SendChannel, destination: string) => void;
};

/** Évite que ModalSheet laisse `.root` / html en état « recess » (fond noir sur Réception). */
function useClearRootAfterModalSheet(active: boolean) {
  useEffect(() => {
    if (!active) return;
    return () => {
      const appRoot = document.querySelector<HTMLElement>(".root");
      appRoot?.style.removeProperty("transform");
      appRoot?.style.removeProperty("border-radius");
      appRoot?.style.removeProperty("transform-origin");
      appRoot?.style.removeProperty("overflow");
      appRoot?.style.removeProperty("transition");
      document.documentElement.classList.remove("modal-sheet-open");
    };
  }, [active]);
}

function useEnvoiSheetBodyFlag(active: boolean) {
  useEffect(() => {
    if (active) {
      document.body.dataset.aknoFacturationEnvoiSheet = "1";
    } else {
      delete document.body.dataset.aknoFacturationEnvoiSheet;
    }
    return () => {
      delete document.body.dataset.aknoFacturationEnvoiSheet;
    };
  }, [active]);
}

/**
 * Clavier iOS (PWA) : le clavier se superpose à la page sans la redimensionner et iOS fait « monter »
 * le document pour montrer le champ, ce qui découvrait le fond noir de html sous la feuille et cachait le
 * bouton « Envoyer ». On verrouille donc le document (comme Nouveau devis / facture : défilement épinglé à 0),
 * on mesure le clavier via visualViewport et on remonte la feuille de cette hauteur : fond blanc jusqu'au bord
 * du clavier, bouton toujours visible. Le décalage passe par la propriété `translate` (indépendante du
 * `transform` géré par ModalSheet) animée en Web Animations pour rester fluide.
 */
function useEnvoiKeyboardLift(
  active: boolean,
  rootRef: { current: HTMLDivElement | null },
): number {
  const keyboardHeight = useKeyboardInset(active);
  const appliedRef = useRef(0);

  useEffect(() => {
    const sheet = rootRef.current?.closest<HTMLElement>(".modal-sheet");
    if (!sheet) return;
    const from = appliedRef.current;
    const to = active ? keyboardHeight : 0;
    if (from === to) return;
    appliedRef.current = to;
    sheet.style.translate = to > 0 ? `0 ${-to}px` : "";
    try {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        sheet.animate(
          [{ translate: `0 ${-from}px` }, { translate: `0 ${-to}px` }],
          { duration: 260, easing: KEYBOARD_LIFT_EASING },
        );
      }
    } catch {
      /* animation non supportée : le décalage est déjà appliqué */
    }
  }, [active, keyboardHeight, rootRef]);

  useEffect(
    () => () => {
      appliedRef.current = 0;
    },
    [],
  );

  return active ? keyboardHeight : 0;
}

/** AD-51 · Ouvre Compte › Abonnement (choix Standard / Pro) sans renvoyer l'artisan dans l'onboarding. */
async function openAknoForfaits() {
  openAbonnement();
}

export function envoisLimitTitle(limit: number | null): string {
  if (limit == null) return "Limite du forfait Lite";
  return `Tu as utilisé tes ${limit} envois du mois`;
}

export function isLiteEnvoisBlocked(quota: EnvoisQuota | null): boolean {
  if (!quota || quota.plan !== "lite" || quota.limit == null) return false;
  return quota.used >= quota.limit;
}

function sendErrorMessage(
  kind: "devis" | "facture",
  status: number,
  err?: string,
): string {
  if (err) return err;
  if (status === 404) {
    return kind === "devis"
      ? "Ce devis n'est pas encore enregistré. Enregistre-le avant de l'envoyer."
      : "Cette facture n'est pas encore enregistrée. Enregistre-la avant de l'envoyer.";
  }
  if (status === 401) return "Reconnecte-toi pour envoyer.";
  return "L'envoi a échoué. Réessaie.";
}

async function fetchEnvoisQuota(): Promise<EnvoisQuota | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return null;
  try {
    const res = await fetch("/api/devis", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json().catch(() => ({}))) as {
      used?: number;
      limit?: number | null;
      plan?: PlanId | null;
    };
    if (!res.ok) return null;
    const used = typeof body.used === "number" ? body.used : 0;
    const limit =
      body.limit === null || typeof body.limit === "number"
        ? (body.limit ?? null)
        : null;
    const plan = normalizePlanId(body.plan);
    return { used, limit, plan };
  } catch {
    return null;
  }
}

type ApiSendResult = {
  ok: boolean;
  status: number;
  error?: string;
  limiteEnvois?: boolean;
  used?: number;
  limit?: number | null;
};

const MIN_PDF_BYTES = 1024;

/** Durée d'affichage de la validation « Devis envoyé » avant fermeture de la feuille. */
const SUCCESS_VISIBLE_MS = 1200;

/** Filet de sécurité : si la fermeture animée de ModalSheet ne se termine pas, on ferme quand même. */
const CLOSE_FALLBACK_MS = 700;

const KEYBOARD_LIFT_EASING = "cubic-bezier(0.32, 0.72, 0, 1)";

function successHaptic() {
  try {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      navigator.vibrate?.([12, 60, 18]);
    }
  } catch {
    /* */
  }
}

/** Validation iOS dans la feuille : pastille verte, coche dessinée, « Devis envoyé ». */
export function EnvoiSuccessView({
  kind,
  channel,
  destination,
  title,
  subtitle,
}: {
  kind: "devis" | "facture";
  channel?: SendChannel;
  destination?: string;
  /** AD-95 · libellés personnalisés (ex. « Devis créé » + numéro) ; sans eux, rendu d'envoi inchangé. */
  title?: string;
  subtitle?: ReactNode;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  return (
    <motion.div
      className="envoi-sheet__success"
      role="status"
      aria-live="assertive"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={MOTION_FADE}
    >
      <motion.div
        className="envoi-sheet__success-badge"
        initial={reduceMotion ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
        animate={reduceMotion ? { opacity: 1 } : { scale: 1, opacity: 1 }}
        transition={reduceMotion ? MOTION_FADE : { ...MOTION_SPRING_STANDARD, damping: 22 }}
      >
        <svg width={40} height={40} viewBox="0 0 44 44" fill="none" aria-hidden>
          <motion.path
            d="M12 22.5 L19.5 30 L32 14"
            stroke="#fff"
            strokeWidth={3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={
              reduceMotion
                ? { duration: 0.15 }
                : { ...MOTION_CHECK_DRAW, delay: 0.12 }
            }
          />
        </svg>
      </motion.div>
      <motion.p
        className="envoi-sheet__success-title"
        initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...MOTION_FADE, delay: reduceMotion ? 0 : 0.15 }}
      >
        {title ?? (kind === "devis" ? "Devis envoyé" : "Facture envoyée")}
      </motion.p>
      <motion.p
        className="envoi-sheet__success-subtitle"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ ...MOTION_FADE, delay: reduceMotion ? 0 : 0.22 }}
      >
        {subtitle ??
          `${channel === "email" ? "Par e-mail à " : "Par SMS au "}${destination ?? ""}`}
      </motion.p>
    </motion.div>
  );
}

function stripPdfBase64Client(raw: string): string {
  let s = raw.trim();
  const m = /^data:application\/pdf(?:;[^,]*)?;base64,/i.exec(s);
  if (m) s = s.slice(m[0].length);
  else if (/^data:/i.test(s) && s.includes("base64,")) {
    s = s.slice(s.indexOf("base64,") + 7);
  }
  return s.replace(/\s+/g, "");
}

const MAX_PDF_BASE64_CHARS = 4_000_000;

function validatePdfBase64BeforeSend(b64: string): string | null {
  const clean = stripPdfBase64Client(b64);
  if (!clean) {
    return "Impossible de préparer le PDF. Ouvre la fiche et vérifie le bouton PDF.";
  }
  try {
    const head = atob(clean.slice(0, 12));
    if (!head.startsWith("%PDF-")) {
      return "Le PDF n'a pas pu être préparé. Ouvre l'aperçu PDF puis réessaie.";
    }
  } catch {
    return "Le PDF n'a pas pu être préparé. Ouvre l'aperçu PDF puis réessaie.";
  }
  const approxBytes = Math.floor((clean.length * 3) / 4);
  if (approxBytes < MIN_PDF_BYTES) {
    return "Le PDF est vide ou trop petit pour être envoyé. Complète le devis puis réessaie.";
  }
  /* Le serveur (Vercel) refuse les requêtes de plus de 4,5 Mo : le PDF en base64 doit rester sous ~4 Mo. */
  if (clean.length > MAX_PDF_BASE64_CHARS) {
    return "Le PDF est trop lourd pour être envoyé (photos trop nombreuses ou trop grandes). Retire quelques photos puis réessaie.";
  }
  return null;
}

async function postDevisApi(
  body: Record<string, unknown>,
): Promise<ApiSendResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) {
    return { ok: false, status: 401, error: "Reconnecte-toi pour envoyer." };
  }
  try {
    const res = await fetch("/api/devis", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (payload.error === "limite_envois") {
      return {
        ok: false,
        status: res.status,
        limiteEnvois: true,
        used: typeof payload.used === "number" ? payload.used : undefined,
        limit:
          payload.limit === null || typeof payload.limit === "number"
            ? (payload.limit as number | null)
            : undefined,
      };
    }
    const err =
      typeof payload.error === "string"
        ? payload.error
        : typeof payload.message === "string"
          ? payload.message
          : undefined;
    const ok = res.ok && payload.ok !== false;
    return {
      ok,
      status: res.status,
      error: ok ? undefined : err,
    };
  } catch {
    return { ok: false, status: 0, error: "Connexion impossible." };
  }
}

function EnvoiPrimaryButton({
  phase,
  disabled,
  onClick,
}: {
  phase: SendPhase;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`envoi-sheet__primary${phase === "success" ? " envoi-sheet__primary--success" : ""}`}
      aria-busy={phase === "sending"}
      data-tour="mission-envoi-send"
      disabled={disabled}
      onClick={onClick}
    >
      {phase === "sending" ? (
        <span
          className="envoi-sheet__spinner"
          aria-label="Envoi en cours"
        />
      ) : phase === "success" ? (
        <svg
          className="envoi-sheet__check"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden
        >
          <path
            d="M6 12.5l4 4 8-9"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        "Envoyer"
      )}
    </button>
  );
}

function DestinationField({
  channel,
  email,
  phone,
  error,
  onEmailChange,
  onPhoneChange,
  onClear,
}: {
  channel: SendChannel;
  email: string;
  phone: string;
  error: string | null;
  onEmailChange: (v: string) => void;
  onPhoneChange: (v: string) => void;
  onClear: () => void;
}) {
  const value = channel === "email" ? email : phone;
  const showClear = value.trim().length > 0;

  return (
    <div className="envoi-sheet__field-block">
      <div className="envoi-sheet__field-wrap">
        {channel === "email" ? (
          <input
            className="envoi-sheet__field"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="E-mail du client"
            value={email}
            onChange={(e) => onEmailChange(e.target.value)}
          />
        ) : (
          <input
            className="envoi-sheet__field"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="Téléphone du client"
            value={phone}
            onChange={(e) => onPhoneChange(e.target.value)}
          />
        )}
        {showClear ? (
          <button
            type="button"
            className="envoi-sheet__clear"
            aria-label="Effacer"
            onClick={onClear}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden>
              <circle cx="8" cy="8" r="7" fill="#c7c7cc" />
              <path
                d="M5.5 5.5l5 5M10.5 5.5l-5 5"
                stroke="#fff"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        ) : null}
      </div>
      <p className="envoi-sheet__error" role="alert">
        {error ?? ""}
      </p>
    </div>
  );
}

function LiteEnvoisLimitSheet({
  open,
  onClose,
  limit,
}: {
  open: boolean;
  onClose: () => void;
  limit: number | null;
}) {
  const resolvedLimit = limit ?? PLAN_LIMITS.lite.envoisParMois ?? null;

  return (
    <ModalSheet open={open} onClose={onClose} title={envoisLimitTitle(resolvedLimit)}>
      <div className="envoi-sheet envoi-sheet--lite-limit akno-lite-envois-limit">
        <p className="akno-lite-envois-limit__message">
          Passe en Standard pour continuer à envoyer tes devis et factures par
          e-mail ou SMS.
        </p>
        <button
          type="button"
          className="akno-lite-envois-limit__primary"
          onClick={() => {
            void openAknoForfaits();
            onClose();
          }}
        >
          Passer en Standard
        </button>
        <button
          type="button"
          className="akno-lite-envois-limit__secondary"
          onClick={onClose}
        >
          Plus tard
        </button>
      </div>
    </ModalSheet>
  );
}

export function EnvoiSheet({
  open,
  onClose,
  title,
  subtitle,
  kind,
  documentId,
  defaultEmail = "",
  defaultPhone = "",
  buildPdfPayload,
  onSendSuccess,
}: EnvoiSheetProps) {
  const [channel, setChannel] = useState<SendChannel>("email");
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState(defaultPhone);
  const [sendPhase, setSendPhase] = useState<SendPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [quota, setQuota] = useState<EnvoisQuota | null>(null);
  const [limitSheetOpen, setLimitSheetOpen] = useState(false);
  const [limitForSheet, setLimitForSheet] = useState<number | null>(null);
  const [sentTo, setSentTo] = useState<{ channel: SendChannel; destination: string } | null>(null);
  const sendingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  /* onClose STABLE pour ModalSheet : ses effets (animation d'ouverture, geste, fond) dépendent de cette
     fonction. Avec la fonction inline des fiches, chaque re-rendu de la fiche (ex. après l'envoi, quand
     le statut passe à « Envoyé ») relançait l'animation d'ouverture de la feuille en plein envoi. */
  const handleModalClose = useCallback(() => onCloseRef.current(), []);
  const handleLimitClose = useCallback(() => setLimitSheetOpen(false), []);

  const clearCloseTimers = useCallback(() => {
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (fallbackTimerRef.current != null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearCloseTimers, [clearCloseTimers]);

  /* Fermeture après la validation : on déclenche la fermeture animée de ModalSheet (même chemin que la croix),
     puis un filet de sécurité ferme quand même si l'animation ne se termine pas. */
  const dismissAfterSuccess = useCallback(() => {
    const closeBtn = rootRef.current
      ?.closest(".modal-sheet")
      ?.querySelector<HTMLButtonElement>(".modal-sheet-close");
    if (!closeBtn) {
      onCloseRef.current();
      return;
    }
    closeBtn.click();
    fallbackTimerRef.current = window.setTimeout(() => {
      fallbackTimerRef.current = null;
      if (openRef.current) onCloseRef.current();
    }, CLOSE_FALLBACK_MS);
  }, []);

  const sheetRaised = open || limitSheetOpen;
  useClearRootAfterModalSheet(sheetRaised);
  useEnvoiSheetBodyFlag(sheetRaised);
  const keyboardHeight = useEnvoiKeyboardLift(open, rootRef);

  const refreshQuota = useCallback(async () => {
    const q = await fetchEnvoisQuota();
    setQuota(q);
    return q;
  }, []);

  /* Réinitialise uniquement à l'ouverture : après l'envoi, la fiche met à jour l'e-mail /
     le téléphone du client (defaultEmail change) et cela ne doit pas effacer la validation. */
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const justOpened = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    if (!justOpened) return;
    clearCloseTimers();
    setChannel("email");
    setEmail(defaultEmail);
    setPhone(defaultPhone);
    setError(null);
    setSendPhase("idle");
    setSentTo(null);
    sendingRef.current = false;
    setLimitSheetOpen(false);
    void refreshQuota();
  }, [open, defaultEmail, defaultPhone, refreshQuota, clearCloseTimers]);

  const showLimitSheet = (limit: number | null) => {
    setLimitForSheet(limit);
    setLimitSheetOpen(true);
    setError(null);
  };

  const handleSend = async () => {
    /* Bloque le double tap : un seul envoi à la fois, jusqu'à la réponse du serveur. */
    if (sendingRef.current) return;
    sendingRef.current = true;
    try {
      await runSend();
    } finally {
      sendingRef.current = false;
    }
  };

  const runSend = async () => {
    setError(null);
    if (!documentId.trim()) {
      setError(
        kind === "devis"
          ? "Ce devis n'est pas encore enregistré. Enregistre-le avant de l'envoyer."
          : "Cette facture n'est pas encore enregistrée. Enregistre-la avant de l'envoyer.",
      );
      return;
    }

    const q = quota ?? (await refreshQuota());
    if (isLiteEnvoisBlocked(q)) {
      showLimitSheet(q?.limit ?? PLAN_LIMITS.lite.envoisParMois);
      return;
    }

    setSendPhase("sending");
    /* Ferme le clavier : la feuille redescend et la validation reste bien visible. */
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    try {
      if (kind === "facture") {
        /* Client professionnel : le SIREN (9 chiffres) est obligatoire sur la facture, sinon l'émission est refusée. */
        const proProblem = await checkFactureClientPro(documentId);
        if (proProblem) {
          setError(proProblem);
          setSendPhase("idle");
          return;
        }
        /* La dernière version du brouillon doit être en base avant l'émission (numéro + empreinte). */
        const saved = await flushFacturePersist(documentId);
        if (!saved) {
          setError("La facture n'a pas pu être enregistrée. Vérifie ta connexion puis réessaie.");
          setSendPhase("idle");
          return;
        }
        const emitResult = await postDevisApi({
          action: "facture_emit",
          facture_id: documentId,
        });
        if (!emitResult.ok) {
          setError(emitResult.error || "Émission impossible.");
          setSendPhase("idle");
          return;
        }
        await refreshFactureFromSupabase(documentId);
      }

      await ensureDocumentCoFromArtisans();
      const pdfPayload = await buildPdfPayload();
      if (!pdfPayload) {
        setError("Impossible de préparer le PDF.");
        setSendPhase("idle");
        return;
      }
      const pdfCheck = validatePdfBase64BeforeSend(pdfPayload.pdfBase64);
      if (pdfCheck) {
        setError(pdfCheck);
        setSendPhase("idle");
        return;
      }

      const body: Record<string, unknown> = {
        pdf_base64: stripPdfBase64Client(pdfPayload.pdfBase64),
        filename: pdfPayload.filename,
      };

      if (kind === "devis") {
        body.devis_id = documentId;
        if (channel === "email") {
          body.action = "send";
          body.email = email.trim();
        } else {
          body.action = "send_sms";
          body.phone = phone.trim();
        }
      } else {
        body.facture_id = documentId;
        if (channel === "email") {
          body.action = "facture_send";
          body.email = email.trim();
        } else {
          body.action = "facture_send_sms";
          body.phone = phone.trim();
        }
      }

      const result = await postDevisApi(body);
      if (result.limiteEnvois) {
        const lim =
          result.limit ?? q?.limit ?? PLAN_LIMITS.lite.envoisParMois ?? null;
        if (typeof result.used === "number" && q) {
          setQuota({ ...q, used: result.used, limit: lim });
        }
        setSendPhase("idle");
        showLimitSheet(lim);
        return;
      }
      if (!result.ok) {
        setError(sendErrorMessage(kind, result.status, result.error));
        setSendPhase("idle");
        return;
      }

      if (kind === "facture") {
        await refreshFactureFromSupabase(documentId);
      }
      const destination = channel === "email" ? email.trim() : phone.trim();
      /* La validation passe AVANT la mise à jour de la fiche : sending -> success d'un seul rendu (jamais
         « Envoyer » entre le spinner et la coche), et une erreur dans la fiche ne peut plus annuler la validation. */
      setSentTo({ channel, destination });
      setSendPhase("success");
      successHaptic();
      clearCloseTimers();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        dismissAfterSuccess();
      }, SUCCESS_VISIBLE_MS);
      try {
        onSendSuccess(channel, destination);
      } catch {
        /* le courrier est parti : la validation reste affichée */
      }
    } catch {
      setError("Connexion impossible.");
      setSendPhase("idle");
    }
  };

  const destinationValue = channel === "email" ? email : phone;
  const destinationInvalid =
    channel === "email"
      ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      : phone.replace(/\D/g, "").length < 9;

  const sendDisabled =
    sendPhase !== "idle" ||
    destinationInvalid ||
    !destinationValue.trim();

  const quotaLine =
    quota?.plan === "lite" && quota.limit != null ? (
      <p className="envoi-sheet__quota" aria-live="polite">
        {quota.used}/{quota.limit} envois ce mois-ci
      </p>
    ) : null;

  return (
    <>
      <ModalSheet open={open} onClose={handleModalClose} title={title}>
        <div
          ref={rootRef}
          className={`envoi-sheet${sendPhase === "success" ? " envoi-sheet--sent" : ""}${keyboardHeight > 0 ? " envoi-sheet--keyboard" : ""}`}
        >
          <AnimatePresence>
            {sendPhase === "success" && sentTo ? (
              <EnvoiSuccessView
                key="envoi-success"
                kind={kind}
                channel={sentTo.channel}
                destination={sentTo.destination}
              />
            ) : null}
          </AnimatePresence>
          {subtitle ? (
            <p className="envoi-sheet__doc-subtitle">{subtitle}</p>
          ) : null}
          <div className="envoi-sheet__segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={channel === "email"}
              className={`envoi-sheet__segment${channel === "email" ? " envoi-sheet__segment--active" : ""}`}
              onClick={() => {
                setChannel("email");
                setError(null);
              }}
            >
              E-mail
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={channel === "sms"}
              className={`envoi-sheet__segment${channel === "sms" ? " envoi-sheet__segment--active" : ""}`}
              onClick={() => {
                setChannel("sms");
                setError(null);
              }}
            >
              SMS
            </button>
          </div>
          <DestinationField
            channel={channel}
            email={email}
            phone={phone}
            error={error}
            onEmailChange={(v) => {
              setEmail(v);
              setError(null);
            }}
            onPhoneChange={(v) => {
              setPhone(v);
              setError(null);
            }}
            onClear={() => {
              if (channel === "email") setEmail("");
              else setPhone("");
              setError(null);
            }}
          />
          <EnvoiPrimaryButton
            phase={sendPhase}
            disabled={sendDisabled}
            onClick={() => void handleSend()}
          />
          {quotaLine}
        </div>
      </ModalSheet>
      <LiteEnvoisLimitSheet
        open={limitSheetOpen}
        onClose={handleLimitClose}
        limit={limitForSheet}
      />
    </>
  );
}