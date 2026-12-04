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
};

type OtpCodeInputProps = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
};

const LEN = 6;

export const OtpCodeInput = forwardRef<OtpCodeInputHandle, OtpCodeInputProps>(
  function OtpCodeInput({ value, onChange, disabled = false }, ref) {
    const hiddenRef = useRef<HTMLInputElement>(null);
    const cells = value.padEnd(LEN, " ").split("").slice(0, LEN);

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
    }));

    const setDigits = useCallback(
      (raw: string) => {
        const digits = raw.replace(/\D/g, "").slice(0, LEN);
        onChange(digits);
      },
      [onChange],
    );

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
        className="onboarding__otp-row"
        onClick={() => hiddenRef.current?.focus({ preventScroll: true })}
      >
        {cells.map((ch, i) => (
          <div key={i} className="onboarding__otp-cell" aria-hidden>
            {ch.trim() ? ch : ""}
          </div>
        ))}
        <input
          ref={hiddenRef}
          className="onboarding__otp-hidden"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          value={value}
          disabled={disabled}
          onChange={(e) => setDigits(e.target.value)}
          onKeyDown={onHiddenKeyDown}
          onPaste={onPaste}
          aria-label="Code à six chiffres"
        />
      </div>
    );
  },
);