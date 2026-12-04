import {
  useCallback,
  useEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";

type OtpCodeInputProps = {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
};

const LEN = 6;

export function OtpCodeInput({
  value,
  onChange,
  disabled = false,
}: OtpCodeInputProps) {
  const hiddenRef = useRef<HTMLInputElement>(null);
  const cells = value.padEnd(LEN, " ").split("").slice(0, LEN);

  const setDigits = useCallback(
    (raw: string) => {
      const digits = raw.replace(/\D/g, "").slice(0, LEN);
      onChange(digits);
    },
    [onChange],
  );

  useEffect(() => {
    hiddenRef.current?.focus();
  }, []);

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
      style={{ position: "relative" }}
      onClick={() => hiddenRef.current?.focus()}
    >
      {cells.map((ch, i) => (
        <div key={i} className="onboarding__otp-cell" aria-hidden>
          {ch.trim() ? ch : ""}
        </div>
      ))}
      <input
        ref={hiddenRef}
        className="onboarding__otp-hidden"
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0,
          pointerEvents: disabled ? "none" : "auto",
        }}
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
}