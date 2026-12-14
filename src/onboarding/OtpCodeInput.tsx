import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { motion, useReducedMotion } from "motion/react";

export type OtpCodeInputHandle = {
  focus: () => void;
  setDigitsFromClipboard: () => Promise<boolean>;
};

type OtpCodeInputProps = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  /** Bloque la saisie sans retirer le focus ni fermer le clavier.
      AD-103 · plus de readOnly : sur iOS, passer le champ actif en lecture seule masque le clavier, qui se
      rouvrait ensuite sur « Crée ton mot de passe ». Le blocage se fait dans setDigits / onKeyDown / onPaste. */
  inputLocked?: boolean;
  invalidSignal?: number;
};

const LEN = 6;

function extractSixDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, LEN);
}

function hapticOtpError() {
  try {
    navigator.vibrate?.([12, 36, 12, 36, 12]);
  } catch {
    /* ignore */
  }
}

export const OtpCodeInput = forwardRef<OtpCodeInputHandle, OtpCodeInputProps>(
  function OtpCodeInput(
    { value, onChange, disabled = false, inputLocked = false, invalidSignal = 0 },
    ref,
  ) {
    const hiddenRef = useRef<HTMLInputElement>(null);
    const reduceMotion = useReducedMotion() ?? false;
    const [shake, setShake] = useState(false);
    const focusIndex =
      value.length < LEN ? value.length : LEN - 1;

    const setDigits = useCallback(
      (raw: string) => {
        if (inputLocked) return;
        onChange(extractSixDigits(raw));
      },
      [inputLocked, onChange],
    );

    useImperativeHandle(ref, () => ({
      focus: () => {
        const el = hiddenRef.current;
        if (!el) return;
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus({ preventScroll: true });
        }
      },
      setDigitsFromClipboard: async () => {
        try {
          const text = await navigator.clipboard.readText();
          const digits = extractSixDigits(text);
          if (digits.length !== LEN) return false;
          onChange(digits);
          return true;
        } catch {
          return false;
        }
      },
    }));

    useLayoutEffect(() => {
      const el = hiddenRef.current;
      if (!el) return;
      const frame = requestAnimationFrame(() => {
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus({ preventScroll: true });
        }
      });
      return () => cancelAnimationFrame(frame);
    }, []);

    useEffect(() => {
      if (invalidSignal <= 0) return;
      hapticOtpError();
      setShake(true);
      const t = window.setTimeout(() => setShake(false), 420);
      return () => window.clearTimeout(t);
    }, [invalidSignal]);

    const onHiddenKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (inputLocked) return;
      if (e.key === "Backspace") {
        setDigits(value.slice(0, -1));
        e.preventDefault();
      }
    };

    const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
      if (inputLocked) return;
      const text = e.clipboardData.getData("text");
      if (text) {
        setDigits(text);
        e.preventDefault();
      }
    };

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
        <div className="onboarding__otp-row">
          {Array.from({ length: LEN }, (_, i) => {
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
                  <motion.span
                    className="onboarding__otp-digit"
                    initial={
                      reduceMotion ? { opacity: 0 } : { scale: 0.55, opacity: 0 }
                    }
                    animate={{ scale: 1, opacity: 1 }}
                    transition={
                      reduceMotion
                        ? { duration: 0.12, ease: "easeOut" }
                        : {
                            scale: { type: "spring", visualDuration: 0.26, bounce: 0.32 },
                            opacity: { duration: 0.12, ease: "easeOut" },
                          }
                    }
                  >
                    {ch}
                  </motion.span>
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
            name="one-time-code"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            enterKeyHint="done"
            maxLength={LEN}
            value={value}
            disabled={disabled}
            aria-busy={inputLocked || undefined}
            onChange={(e) => setDigits(e.target.value)}
            onKeyDown={onHiddenKeyDown}
            onPaste={onPaste}
            aria-label="Code à six chiffres"
          />
        </div>
      </motion.div>
    );
  },
);