import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import { ReglagesPushNav } from "./ReglagesInternalNav";

export const BG = "#f2f2f7";
export const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
export const NAV_H = 44;
export const NAV_Z = 70;
export const PUSH_BACK_GUTTER = 60;
export const COLLAPSE_PX = 96;

export const SHELL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: 0,
  height: "100%",
  maxHeight: "100%",
  background: BG,
  /* AD-85 · l'app est en color-scheme: dark (index.html) : sans couleur explicite, le texte
     et les champs héritaient du blanc sur les cartes blanches. Les réglages sont en clair. */
  color: "#000",
  colorScheme: "light",
  position: "relative",
  boxSizing: "border-box",
  WebkitFontSmoothing: "antialiased",
};

export const SCROLL: CSSProperties = {
  flex: "1 1 auto",
  width: "100%",
  height: "100%",
  maxHeight: "100%",
  minHeight: 0,
  overflowY: "auto",
  overflowX: "hidden",
  WebkitOverflowScrolling: "touch",
  overscrollBehavior: "contain",
  touchAction: "pan-y",
  background: BG,
  paddingTop: `calc(${NAV_TOP} + ${NAV_H}px + 8px)`,
  paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 32px)",
  boxSizing: "border-box",
  position: "relative",
  zIndex: 0,
};

export const SECTION_TITLE: CSSProperties = {
  margin: "0 0 6px 16px",
  padding: 0,
  color: "#8e8e93",
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0.01,
  textTransform: "uppercase",
};

export const CARD: CSSProperties = {
  margin: "0 16px 8px",
  borderRadius: 10,
  background: "#fff",
  overflow: "hidden",
};

export const FOOTNOTE: CSSProperties = {
  margin: "0 16px 8px",
  padding: "0 4px",
  color: "#8e8e93",
  fontSize: 13,
  lineHeight: 1.35,
};

export const SEP: CSSProperties = {
  position: "absolute",
  right: 0,
  bottom: 0,
  left: 16,
  height: 0.5,
  background: "rgba(60, 60, 67, 0.12)",
};

const SWITCH_CLASS = "facturation-reglages-switch";

const SWITCH_CSS = `
.${SWITCH_CLASS} {
  position: relative;
  flex: none;
  appearance: none;
  width: 51px;
  height: 31px;
  margin: 0;
  border: none;
  border-radius: 16px;
  background: rgba(120, 120, 128, 0.16);
  cursor: pointer;
  transition: background 0.25s ease;
}
.${SWITCH_CLASS}:disabled { opacity: 0.5; cursor: default; }
.${SWITCH_CLASS}::after {
  content: "";
  position: absolute;
  top: 2px; left: 2px;
  width: 27px; height: 27px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.18);
  transition: transform 0.25s ease;
}
.${SWITCH_CLASS}:checked { background: #34c759; }
.${SWITCH_CLASS}:checked::after { transform: translateX(20px); }
`;

export function ReglagesSwitchStyles() {
  return <style>{SWITCH_CSS}</style>;
}

export function IoSSwitch({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <input
      type="checkbox"
      className={SWITCH_CLASS}
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

export function useReglagesScroll() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const p = Math.min(1, Math.max(0, el.scrollTop / COLLAPSE_PX));
      setScrollProgress(p);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, []);
  return { scrollRef, scrollProgress };
}

export function ReglagesLargeTitle({
  children,
  opacity = 1,
}: {
  children: ReactNode;
  opacity?: number;
}) {
  return (
    <h1
      style={{
        margin: "4px 16px 16px",
        padding: 0,
        fontSize: 34,
        fontWeight: 700,
        letterSpacing: -0.02,
        lineHeight: 1.1,
        color: "#000",
        opacity,
        transition: "opacity 0.15s ease",
      }}
    >
      {children}
    </h1>
  );
}

const NAV_BTN: CSSProperties = {
  margin: 0,
  padding: "0 4px",
  border: "none",
  background: "transparent",
  color: "#007aff",
  fontSize: 17,
  fontWeight: 400,
  cursor: "pointer",
  pointerEvents: "auto",
  WebkitTapHighlightColor: "transparent",
};

export function ReglagesSubNav({
  title,
  scrollProgress,
  editing,
  onEdit,
  onCancel,
  onSave,
  showEditControls = true,
}: {
  title: string;
  scrollProgress: number;
  editing: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  showEditControls?: boolean;
}) {
  const navScrolled = scrollProgress > 0.001;
  return (
    <header
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        zIndex: NAV_Z,
        paddingTop: NAV_TOP,
        pointerEvents: "none",
        background: navScrolled ? "rgba(242, 242, 247, 0.8)" : "transparent",
        backdropFilter: navScrolled ? "saturate(180%) blur(20px)" : "none",
        WebkitBackdropFilter: navScrolled ? "saturate(180%) blur(20px)" : "none",
        borderBottom: navScrolled
          ? "0.5px solid rgba(60, 60, 67, 0.12)"
          : "0.5px solid transparent",
        transition:
          "background 0.15s ease, border-color 0.15s ease, backdrop-filter 0.15s ease",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          height: NAV_H,
          padding: "0 8px",
          boxSizing: "border-box",
        }}
      >
        <span style={{ width: PUSH_BACK_GUTTER, flexShrink: 0 }} aria-hidden />
        {editing ? (
          <button type="button" style={{ ...NAV_BTN, minWidth: 72, textAlign: "left" }} onClick={onCancel}>
            Annuler
          </button>
        ) : (
          <span style={{ minWidth: 72 }} aria-hidden />
        )}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            padding: "0 8px",
            textAlign: "center",
            opacity: navScrolled ? scrollProgress : 0,
            pointerEvents: "none",
            transition: "opacity 0.15s ease",
          }}
        >
          <span
            style={{
              display: "block",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontSize: 17,
              fontWeight: 600,
              color: "#000",
              lineHeight: `${NAV_H}px`,
            }}
          >
            {title}
          </span>
        </div>
        {showEditControls ? (
          editing ? (
            <button
              type="button"
              style={{ ...NAV_BTN, minWidth: 44, fontWeight: 600 }}
              onClick={onSave}
            >
              OK
            </button>
          ) : (
            <button
              type="button"
              style={{ ...NAV_BTN, minWidth: 72, textAlign: "right" }}
              onClick={onEdit}
            >
              Modifier
            </button>
          )
        ) : (
          <span style={{ width: 44, flexShrink: 0 }} aria-hidden />
        )}
      </div>
    </header>
  );
}

export function ValidationErrors({ messages }: { messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div
      style={{
        margin: "0 16px 12px",
        padding: "10px 12px",
        borderRadius: 10,
        background: "rgba(255, 59, 48, 0.08)",
      }}
    >
      {messages.map((m) => (
        <p
          key={m}
          style={{
            margin: "0 0 4px",
            color: "#ff3b30",
            fontSize: 13,
            lineHeight: 1.35,
          }}
        >
          {m}
        </p>
      ))}
    </div>
  );
}

export type ChampInputMode = "text" | "numeric" | "email" | "tel" | "url";

export type ReglageChampProps = {
  label: string;
  value: string;
  editing: boolean;
  onChange?: (value: string) => void;
  inputMode?: ChampInputMode;
  placeholder?: string;
  last?: boolean;
  multiline?: boolean;
  onOpenLongText?: () => void;
  error?: string | null;
  displayValue?: string;
};

export function ReglageChamp({
  label,
  value,
  editing,
  onChange,
  inputMode = "text",
  placeholder,
  last,
  multiline,
  onOpenLongText,
  error,
  displayValue,
}: ReglageChampProps) {
  const shown = displayValue ?? value;
  const canOpenLong = Boolean(multiline && !editing && onOpenLongText);

  const row = (
    <>
      <span
        style={{
          flexShrink: 0,
          maxWidth: "42%",
          color: "#000",
          fontSize: 17,
          lineHeight: 1.25,
        }}
      >
        {label}
      </span>
      {editing && !multiline ? (
        <input
          type={inputMode === "email" ? "email" : inputMode === "url" ? "url" : "text"}
          inputMode={
            inputMode === "numeric"
              ? "numeric"
              : inputMode === "tel"
                ? "tel"
                : inputMode === "email"
                  ? "email"
                  : "text"
          }
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange?.(e.target.value)}
          style={{
            flex: 1,
            minWidth: 0,
            margin: 0,
            padding: 0,
            border: "none",
            background: "transparent",
            color: "#000",
            fontSize: 17,
            textAlign: "right",
            outline: "none",
          }}
        />
      ) : (
        <span
          style={{
            flex: 1,
            minWidth: 0,
            color: editing ? "#000" : "rgba(60, 60, 67, 0.6)",
            fontSize: 17,
            lineHeight: 1.25,
            textAlign: "right",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {shown || (editing ? "" : "—")}
        </span>
      )}
      {canOpenLong ? (
        <ChevronRight size={18} strokeWidth={2} color="rgba(60,60,67,0.3)" aria-hidden />
      ) : null}
    </>
  );

  const shellStyle: CSSProperties = {
    position: "relative",
    display: "flex",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    padding: "11px 16px",
    boxSizing: "border-box",
    width: "100%",
  };

  if (canOpenLong) {
    return (
      <button
        type="button"
        onClick={onOpenLongText}
        style={{
          ...shellStyle,
          margin: 0,
          border: "none",
          background: "transparent",
          textAlign: "left",
          cursor: "pointer",
        }}
      >
        {row}
        {!last ? <span aria-hidden style={SEP} /> : null}
      </button>
    );
  }

  return (
    <div style={shellStyle}>
      {row}
      {!last ? <span aria-hidden style={SEP} /> : null}
      {error ? (
        <span
          style={{
            position: "absolute",
            right: 16,
            bottom: 2,
            fontSize: 11,
            color: "#ff3b30",
          }}
        >
          {error}
        </span>
      ) : null}
    </div>
  );
}

export function RowShell({
  children,
  last,
}: {
  children: ReactNode;
  last?: boolean;
}) {
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        minHeight: 44,
        padding: "11px 16px",
        boxSizing: "border-box",
        color: "#000",
      }}
    >
      {children}
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

export function SwitchRow({
  label,
  checked,
  onChange,
  disabled,
  last,
  multiline,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  last?: boolean;
  multiline?: boolean;
}) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 12, minHeight: 44, padding: "11px 16px" }}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 17, lineHeight: multiline ? 1.3 : 1.25, color: "#000" }}>{label}</span>
      <IoSSwitch checked={checked} onChange={onChange} disabled={disabled} ariaLabel={label} />
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

export function SettingsNavRow({
  label,
  summary,
  icon,
  iconBg,
  onPress,
  last,
}: {
  label: string;
  summary: string;
  icon: ReactNode;
  iconBg: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "7px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 29,
          height: 29,
          borderRadius: 7,
          background: iconBg,
          color: "#fff",
          flexShrink: 0,
        }}
      >
        {icon}
      </span>
      <span
        style={{
          flexShrink: 0,
          fontSize: 17,
          lineHeight: 1.25,
          color: "#000",
        }}
      >
        {label}
      </span>
      <span
        style={{
          flex: "1 1 0",
          minWidth: 0,
          marginLeft: 8,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          textAlign: "right",
          fontSize: 17,
          lineHeight: 1.25,
          color: "rgba(60,60,67,0.6)",
        }}
      >
        {summary}
      </span>
      <ChevronRight size={18} strokeWidth={2} color="rgba(60,60,67,0.3)" aria-hidden />
      {!last ? <span aria-hidden style={SEP} /> : null}
    </button>
  );
}

export function ReglagesTextEditorScreen({
  title,
  footnote,
  value,
  onChange,
  onOk,
  onBack,
}: {
  title: string;
  footnote: string;
  value: string;
  onChange: (v: string) => void;
  onOk: () => void;
  onBack: () => void;
}) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div style={{ ...SHELL, height: "100%" }}>
      <ReglagesPushNav title={title} onBack={onBack} onOk={onOk} />
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          padding: "8px 0 24px",
          boxSizing: "border-box",
        }}
      >
        <section style={{ ...CARD, marginTop: 8 }}>
          <textarea
            ref={inputRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={12}
            style={{
              display: "block",
              width: "100%",
              minHeight: 220,
              margin: 0,
              padding: "12px 16px",
              border: "none",
              resize: "vertical",
              fontSize: 17,
              lineHeight: 1.35,
              fontFamily: "inherit",
              boxSizing: "border-box",
              background: "#fff",
              color: "#000",
              outline: "none",
            }}
          />
        </section>
        <p style={{ ...FOOTNOTE, marginTop: 8 }}>{footnote}</p>
      </div>
    </div>
  );
}

export function ReglagesLongTextPage({
  title,
  value,
  editing,
  onChange,
  onClose,
}: {
  title: string;
  value: string;
  editing: boolean;
  onChange: (v: string) => void;
  onClose: () => void;
}) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  return (
    <div style={SHELL}>
      <ReglagesSubNav
        title={title}
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={onClose}
        onSave={onClose}
      />
      <label style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}>
        {title}
      </label>
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={1 - scrollProgress * 0.5}>{title}</ReglagesLargeTitle>
        <section style={{ ...CARD, marginBottom: 20 }}>
          <textarea
            readOnly={!editing}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            style={{
              display: "block",
              width: "100%",
              minHeight: 200,
              margin: 0,
              padding: "14px 16px",
              border: "none",
              resize: "vertical",
              fontSize: 17,
              lineHeight: 1.45,
              fontFamily: "inherit",
              boxSizing: "border-box",
              background: "#fff",
              color: "#000",
            }}
          />
        </section>
      </div>
    </div>
  );
}

export function useReglagesEditDraft<T>(source: T) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(source);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    if (!editing) setDraft(source);
  }, [source, editing]);

  const startEdit = () => {
    setDraft(source);
    setErrors([]);
    setEditing(true);
  };

  const cancelEdit = () => {
    setDraft(source);
    setErrors([]);
    setEditing(false);
  };

  return {
    editing,
    draft,
    setDraft,
    errors,
    setErrors,
    startEdit,
    cancelEdit,
    endEdit: () => setEditing(false),
  };
}