import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import {
  type DevisSettings,
  type DefaultVatRate,
  type FacturationSettings,
  formatVatRate,
} from "../../store/facturationSettings";

export const BG = "#f2f2f7";
export const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
export const NAV_H = 44;
export const NAV_Z = 70;
export const PUSH_BACK_GUTTER = 60;
export const COLLAPSE_PX = 80;

export const SHELL: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flex: 1,
  width: "100%",
  minHeight: 0,
  height: "100%",
  maxHeight: "100%",
  background: BG,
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
  color: "#6d6d72",
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0.01,
  textTransform: "uppercase",
};

export const CARD: CSSProperties = {
  margin: "0 16px 20px",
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
    <RowShell last={last}>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: "#000",
          fontSize: 17,
          lineHeight: multiline ? 1.3 : 1.25,
        }}
      >
        {label}
      </span>
      <IoSSwitch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        ariaLabel={label}
      />
    </RowShell>
  );
}

export function ValueRow({
  label,
  value,
  last,
  onPress,
}: {
  label: string;
  value: string;
  last?: boolean;
  onPress?: () => void;
}) {
  const body = (
    <>
      <span style={{ flex: 1, color: "#000", fontSize: 17, lineHeight: 1.25 }}>
        {label}
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          color: "rgba(60, 60, 67, 0.6)",
          fontSize: 17,
          lineHeight: 1.25,
          textAlign: "right",
        }}
      >
        {value}
      </span>
    </>
  );
  if (!onPress) {
    return <RowShell last={last}>{body}</RowShell>;
  }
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
        padding: "11px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      {body}
      {!last ? <span aria-hidden style={SEP} /> : null}
    </button>
  );
}

export function ChevronNavRow({
  label,
  onPress,
  last,
}: {
  label: string;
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
        gap: 8,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "11px 12px 11px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{ flex: 1, fontSize: 17, color: "#000", lineHeight: 1.25 }}>
        {label}
      </span>
      <ChevronRight
        size={20}
        strokeWidth={2}
        color="rgba(60, 60, 67, 0.3)"
        aria-hidden
      />
      {!last ? <span aria-hidden style={SEP} /> : null}
    </button>
  );
}

export function ReglagesTopNav({
  title,
  scrollProgress,
}: {
  title: string;
  scrollProgress: number;
}) {
  return (
    <header
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        zIndex: NAV_Z,
        paddingTop: NAV_TOP,
        pointerEvents: "none",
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
        <div
          style={{
            flex: 1,
            minWidth: 0,
            padding: "0 8px",
            textAlign: "center",
            opacity: scrollProgress,
            pointerEvents: "none",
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
        <span style={{ width: 44, flexShrink: 0 }} aria-hidden />
      </div>
    </header>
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

export function ReglagesLargeTitle({ children }: { children: ReactNode }) {
  return (
    <h1
      style={{
        margin: "8px 16px 20px",
        padding: 0,
        fontSize: 34,
        fontWeight: 700,
        letterSpacing: -0.02,
        lineHeight: 1.1,
        color: "#000",
      }}
    >
      {children}
    </h1>
  );
}

function VatSegmented({
  value,
  onChange,
}: {
  value: DefaultVatRate;
  onChange: (v: DefaultVatRate) => void;
}) {
  const options: DefaultVatRate[] = [20, 10, 5.5];
  return (
    <div
      style={{
        display: "flex",
        gap: 4,
        margin: "4px 16px 14px",
        padding: 3,
        borderRadius: 9,
        background: "rgba(120, 120, 128, 0.16)",
      }}
    >
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            style={{
              flex: 1,
              margin: 0,
              padding: "6px 4px",
              border: "none",
              borderRadius: 7,
              background: active ? "#fff" : "transparent",
              boxShadow: active ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
              color: "#000",
              fontSize: 13,
              fontWeight: active ? 600 : 400,
              cursor: "pointer",
            }}
          >
            {formatVatRate(opt)}
          </button>
        );
      })}
    </div>
  );
}

function MultilineValueRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <div
      style={{
        position: "relative",
        padding: "11px 16px",
        boxSizing: "border-box",
      }}
    >
      <p style={{ margin: "0 0 4px", fontSize: 17, color: "#000" }}>{label}</p>
      <p
        style={{
          margin: 0,
          fontSize: 15,
          lineHeight: 1.4,
          color: "rgba(60, 60, 67, 0.6)",
        }}
      >
        {value}
      </p>
      {!last ? <span aria-hidden style={{ ...SEP, left: 16 }} /> : null}
    </div>
  );
}

export type ReglagesDevisProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function ReglagesDevis({
  settings,
  onSettingsChange,
}: ReglagesDevisProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const devis = settings.devis;

  const patch = (partial: Partial<DevisSettings>) => {
    onSettingsChange({
      ...settings,
      devis: { ...settings.devis, ...partial },
    });
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesTopNav title="Devis" scrollProgress={scrollProgress} />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle>Devis</ReglagesLargeTitle>
        <section style={CARD} aria-label="Numérotation devis">
          <ValueRow label="Préfixe" value={devis.prefix} />
          <ValueRow label="Prochain numéro" value={devis.nextNumber} last />
        </section>
        <section style={CARD} aria-label="Paramètres devis">
          <ValueRow
            label="Durée de validité"
            value={`${devis.validityDays} jours`}
          />
          <RowShell>
            <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
              TVA par défaut
            </span>
          </RowShell>
          <VatSegmented
            value={devis.defaultVat}
            onChange={(defaultVat) => patch({ defaultVat })}
          />
          <ValueRow
            label="Acompte demandé"
            value={`${devis.depositPercent} %`}
          />
          <MultilineValueRow
            label="Conditions de paiement"
            value={devis.paymentConditions}
          />
          <SwitchRow
            label="Mention « Devis gratuit »"
            checked={devis.freeQuoteMention}
            onChange={(freeQuoteMention) => patch({ freeQuoteMention })}
          />
          <MultilineValueRow
            label="Texte de bas de page"
            value={devis.footerText}
            last
          />
        </section>
      </div>
    </div>
  );
}

export default ReglagesDevis;