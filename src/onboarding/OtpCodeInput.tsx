import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";

export type OtpCodeInputHandle = {
  focus: () => void;
  setDigitsFromClipboard: () => Promise<boolean>;
};

type OtpCodeInputProps = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
};

const LEN = 6;

function extractSixDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, LEN);
}

export const OtpCodeInput = forwardRef<OtpCodeInputHandle, OtpCodeInputProps>(
  function OtpCodeInput({ value, onChange, disabled = false }, ref) {
    const hiddenRef = useRef<HTMLInputElement>(null);
    const cells = value.padEnd(LEN, " ").split("").slice(0, LEN);

    const setDigits = useCallback(
      (raw: string) => {
        onChange(extractSixDigits(raw));
      },
      [onChange],
    );

    useImperativeHandle(ref, () => ({
      focus: () => {
        const el = hiddenRef.current;
        if (!el) return;
        try {
          el.focus({ preventScroll: true });
        } catch {
          el.focus();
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

    const onHiddenKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Backspace") {
        setDigits(value.slice(0, -1));
        e.preventDefault();
      }
    };

    const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
      const text = e.clipboardData.getData("text");
      if (text) {
        setDigits(text);
        e.preventDefault();
      }
    };

    return (
      <div
        className="onboarding__otp-wrap"
        onClick={() => hiddenRef.current?.focus({ preventScroll: true })}
      >
        <div className="onboarding__otp-row">
          {cells.map((ch, i) => (
            <div key={i} className="onboarding__otp-cell" aria-hidden>
              {ch.trim() ? ch : ""}
            </div>
          ))}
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
            onChange={(e) => setDigits(e.target.value)}
            onKeyDown={onHiddenKeyDown}
            onPaste={onPaste}
            aria-label="Code à six chiffres"
          />
        </div>
      </div>
    );
  },
);