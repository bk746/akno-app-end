import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import { ScanFace } from "lucide-react";
import { OnboardingScreen } from "./OnboardingScreen";
import { bioAvailable, enableBio, hasLock, setCode } from "../lib/lock";
import { lockCodeProblem } from "../components/TabBar/AccountSecurityScreen";
import "./OnboardingSecurity.css";

function formatBioHint(err: unknown): string {
  if (err instanceof Error) {
    const m = err.message;
    if (m === "annulé") return "Face ID annulé.";
    if (m === "FACE_ID_DENIED") return "Face ID indisponible. Essaie un code ou continue plus tard.";
    if (m === "FACE_ID_TIMEOUT") return "Face ID n'a pas répondu. Réessaie.";
    if (m === "CODE_REQUIRED") return "Définis d'abord un code de secours.";
  }
  if (err instanceof DOMException && err.name === "NotAllowedError") {
    return "Autorisation refusée.";
  }
  return "Face ID n'a pas abouti. Réessaie ou choisis un code.";
}

function PinDigits({
  len,
  value,
  onChange,
  disabled,
  invalidSignal,
  label,
}: {
  len: 4 | 6;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  invalidSignal?: number;
  label: string;
}) {
  const hiddenRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion() ?? false;
  const [shake, setShake] = useState(false);
  const focusIndex = value.length < len ? value.length : len - 1;

  const setDigits = useCallback(
    (raw: string) => {
      onChange(raw.replace(/\D/g, "").slice(0, len));
    },
    [len, onChange],
  );

  useLayoutEffect(() => {
    const el = hiddenRef.current;
    if (!el || disabled) return;
    const frame = requestAnimationFrame(() => {
      try {
        el.focus({ preventScroll: true });
      } catch {
        el.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [disabled, len]);

  useEffect(() => {
    if (!invalidSignal) return;
    setShake(true);
    const t = window.setTimeout(() => setShake(false), 420);
    return () => window.clearTimeout(t);
  }, [invalidSignal]);

  const digits = value.split("");

  return (
    <motion.div
      className="onboarding__otp-wrap"
      animate={
        shake && !reduceMotion ? { x: [0, -10, 10, -8, 8, -4, 4, 0] } : { x: 0 }
      }
      transition={{ duration: 0.4, ease: "easeInOut" }}
      onClick={() => hiddenRef.current?.focus({ preventScroll: true })}
    >
      <div
        className={
          len === 4
            ? "onboarding__otp-row onboarding__otp-row--pin4"
            : "onboarding__otp-row"
        }
      >
        {Array.from({ length: len }, (_, i) => {
          const ch = digits[i] ?? "";
          const isActive = !disabled && i === focusIndex;
          const showCursor = isActive && !ch;
          return (
            <div
              key={i}
              className={
                isActive
                  ? "onboarding__otp-cell onboarding__otp-cell--active"
                  : "onboarding__otp-cell"
              }
              aria-hidden
            >
              {ch ? (
                <span className="onboarding__otp-digit">{ch}</span>
              ) : showCursor ? (
                <span className="onboarding__otp-cursor" aria-hidden />
              ) : null}
            </div>
          );
        })}
        <input
          ref={hiddenRef}
          className="onboarding__otp-hidden"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={len}
          value={value}
          disabled={disabled}
          onChange={(e) => setDigits(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === "Backspace") {
              setDigits(value.slice(0, -1));
              e.preventDefault();
            }
          }}
          onPaste={(e: ClipboardEvent<HTMLInputElement>) => {
            const text = e.clipboardData.getData("text");
            if (text) {
              setDigits(text);
              e.preventDefault();
            }
          }}
          aria-label={label}
        />
      </div>
    </motion.div>
  );
}

export type OnboardingSecurityScreenProps = {
  direction: number;
  userId: string;
  userEmail: string;
  preventSubmitBlur: (e: PointerEvent) => void;
  onDone: () => void;
};

export const OnboardingSecurityScreen = memo(function OnboardingSecurityScreen({
  direction,
  userId,
  userEmail,
  preventSubmitBlur,
  onDone,
}: OnboardingSecurityScreenProps) {
  const [view, setView] = useState<"choice" | "pin">("choice");
  const [bioCanUse, setBioCanUse] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [bioHint, setBioHint] = useState<string | null>(null);
  const [codeLen, setCodeLen] = useState<4 | 6>(6);
  const [pinStep, setPinStep] = useState<"enter" | "confirm">("enter");
  const [code1, setCode1] = useState("");
  const [code2, setCode2] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [pinHint, setPinHint] = useState<string | null>(null);
  const [pinInvalid, setPinInvalid] = useState(0);
  const [pinForFaceId, setPinForFaceId] = useState(false);

  useEffect(() => {
    void bioAvailable().then(setBioCanUse);
  }, []);

  const resetPin = useCallback(() => {
    setCode1("");
    setCode2("");
    setPinStep("enter");
    setPinHint(null);
  }, []);

  const finishEnableFaceId = useCallback(() => {
    setBioBusy(true);
    return enableBio(userId, userEmail)
      .then(() => onDone())
      .catch((err) => setBioHint(formatBioHint(err)))
      .finally(() => setBioBusy(false));
  }, [onDone, userEmail, userId]);

  const onFaceId = useCallback(() => {
    if (bioBusy || pinBusy) return;
    setBioHint(null);
    if (!hasLock(userId)) {
      setPinForFaceId(true);
      resetPin();
      setView("pin");
      return;
    }
    void finishEnableFaceId();
  }, [bioBusy, finishEnableFaceId, pinBusy, resetPin, userId]);

  const goPinChoice = useCallback(() => {
    setPinForFaceId(false);
    resetPin();
    setView("pin");
  }, [resetPin]);

  const backToChoice = useCallback(() => {
    setPinForFaceId(false);
    resetPin();
    setView("choice");
    setBioHint(null);
  }, [resetPin]);

  useEffect(() => {
    if (view !== "pin" || pinStep !== "enter" || pinBusy) return;
    if (code1.length === codeLen) {
      setPinHint(null);
      setPinStep("confirm");
    }
  }, [code1, codeLen, pinBusy, pinStep, view]);

  useEffect(() => {
    if (view !== "pin" || pinStep !== "confirm" || pinBusy) return;
    if (code2.length < codeLen) return;
    const problem = lockCodeProblem(code1, code2, codeLen);
    if (problem) {
      setPinHint("Les deux codes ne correspondent pas.");
      setPinInvalid((n) => n + 1);
      setCode2("");
      return;
    }
    setPinBusy(true);
    setPinHint(null);
    void setCode(userId, code1)
      .then(() => {
        if (pinForFaceId) {
          setPinForFaceId(false);
          return finishEnableFaceId();
        }
        onDone();
      })
      .catch(() => {
        setPinHint("Impossible d'enregistrer le code. Réessaie.");
        resetPin();
      })
      .finally(() => setPinBusy(false));
  }, [
    code1,
    code2,
    codeLen,
    finishEnableFaceId,
    onDone,
    pinBusy,
    pinForFaceId,
    pinStep,
    resetPin,
    userId,
    view,
  ]);

  if (view === "choice") {
    return (
      <OnboardingScreen
        direction={direction}
        title="Protège ton espace"
        subtitle="Verrouille Akno sur cet appareil avec Face ID ou un code à 4 ou 6 chiffres."
        scrollBody
        footer={
          <>
            {bioCanUse ? (
              <>
                <button
                  type="button"
                  className={`ob-primary${bioBusy ? " ob-primary--busy" : ""}`}
                  disabled={bioBusy}
                  onPointerDown={preventSubmitBlur}
                  onClick={() => void onFaceId()}
                >
                  {bioBusy ? (
                    <span className="onboarding__spinner" aria-label="Face ID" />
                  ) : (
                    "Activer Face ID"
                  )}
                </button>
                {bioHint ? (
                  <p className="ob-security__hint ob-security__hint--error" role="status">
                    {bioHint}
                  </p>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              className="ob-security__code-btn"
              onPointerDown={preventSubmitBlur}
              onClick={goPinChoice}
              style={bioCanUse ? { marginTop: 10 } : undefined}
            >
              Définir un code
            </button>
            <button
              type="button"
              className="ob-link ob-link--active"
              style={{ marginTop: 16 }}
              onPointerDown={preventSubmitBlur}
              onClick={() => onDone()}
            >
              Plus tard
            </button>
          </>
        }
      >
        <div className="ob-security__icon" aria-hidden>
          <ScanFace size={48} strokeWidth={1.5} />
        </div>
      </OnboardingScreen>
    );
  }

  return (
    <OnboardingScreen
      direction={direction}
      title={
        pinForFaceId && pinStep === "enter"
          ? "Choisis un code de secours"
          : pinStep === "enter"
            ? "Choisis ton code"
            : "Confirme ton code"
      }
      subtitle={
        pinStep === "enter"
          ? pinForFaceId
            ? `${codeLen} chiffres pour déverrouiller Akno si Face ID échoue.`
            : `${codeLen} chiffres pour verrouiller Akno à l'ouverture.`
          : "Saisis à nouveau le même code."
      }
      scrollBody
      help={
        <button
          type="button"
          className="ob-help-btn"
          onPointerDown={preventSubmitBlur}
          onClick={backToChoice}
        >
          Autre option
        </button>
      }
      footer={
        pinStep === "enter" ? (
          <button
            type="button"
            className="ob-link ob-link--active"
            onPointerDown={preventSubmitBlur}
            onClick={backToChoice}
          >
            Retour
          </button>
        ) : (
          <button
            type="button"
            className="ob-link ob-link--active"
            onPointerDown={preventSubmitBlur}
            onClick={() => {
              setPinStep("enter");
              setCode2("");
              setPinHint(null);
            }}
          >
            Modifier le code
          </button>
        )
      }
    >
      <div className="ob-security-seg" role="tablist" aria-label="Longueur du code">
        {([4, 6] as const).map((n) => (
          <button
            key={n}
            type="button"
            role="tab"
            aria-selected={codeLen === n}
            className={
              codeLen === n
                ? "ob-security-seg__item ob-security-seg__item--on"
                : "ob-security-seg__item"
            }
            disabled={pinStep === "confirm" || pinBusy}
            onPointerDown={preventSubmitBlur}
            onClick={() => {
              if (codeLen === n) return;
              setCodeLen(n);
              resetPin();
            }}
          >
            {n} chiffres
          </button>
        ))}
      </div>
      <PinDigits
        len={codeLen}
        value={pinStep === "enter" ? code1 : code2}
        onChange={pinStep === "enter" ? setCode1 : setCode2}
        disabled={pinBusy}
        invalidSignal={pinInvalid}
        label={pinStep === "enter" ? "Code" : "Confirmation du code"}
      />
      {pinHint ? (
        <p className="ob-security__hint ob-security__hint--error" role="alert">
          {pinHint}
        </p>
      ) : null}
      {pinBusy ? (
        <p className="ob-security__hint" role="status">
          Enregistrement…
        </p>
      ) : null}
    </OnboardingScreen>
  );
});