import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronRight } from "lucide-react";
import {
  MESSAGE_TEMPLATES,
  MESSAGE_TONE_LABEL,
  formatDelayPill,
  formatHourRange,
  renderMessagePreview,
  type MessageTone,
  type RelanceSettings,
  type SendChannel,
} from "../../store/relanceSettings";

const BG = "#f2f2f7";
const NAV_TOP = "calc(env(safe-area-inset-top, 0px) + 6px)";
const NAV_H = 44;
const NAV_Z = 70;
const PUSH_BACK_GUTTER = 60;
const COLLAPSE_PX = 80;

const SHELL: CSSProperties = {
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

const SCROLL: CSSProperties = {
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

const SECTION_TITLE: CSSProperties = {
  margin: "0 0 6px 16px",
  padding: 0,
  color: "#6d6d72",
  fontSize: 13,
  fontWeight: 400,
  lineHeight: 1.2,
  letterSpacing: 0.01,
  textTransform: "uppercase",
};

const CARD: CSSProperties = {
  margin: "0 16px 20px",
  borderRadius: 10,
  background: "#fff",
  overflow: "hidden",
};

const FOOTNOTE: CSSProperties = {
  margin: "0 16px 8px",
  padding: "0 4px",
  color: "#8e8e93",
  fontSize: 13,
  lineHeight: 1.35,
};

const SEP: CSSProperties = {
  position: "absolute",
  right: 0,
  bottom: 0,
  left: 16,
  height: 0.5,
  background: "rgba(60, 60, 67, 0.12)",
};

const SWITCH_WRAPPER = "relance-reglages-switch";

const SWITCH_CSS = `
.${SWITCH_WRAPPER} {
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
.${SWITCH_WRAPPER}:disabled {
  opacity: 0.5;
  cursor: default;
}
.${SWITCH_WRAPPER}::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 27px;
  height: 27px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.18);
  transition: transform 0.25s ease;
}
.${SWITCH_WRAPPER}:checked {
  background: #34c759;
}
.${SWITCH_WRAPPER}:checked::after {
  transform: translateX(20px);
}
`;

function IoSSwitch({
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
      className={SWITCH_WRAPPER}
      checked={checked}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function RowShell({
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

function SwitchRow({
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

function ValueRow({
  label,
  value,
  last,
}: {
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <RowShell last={last}>
      <span style={{ flex: 1, color: "#000", fontSize: 17, lineHeight: 1.25 }}>
        {label}
      </span>
      <span
        style={{
          color: "rgba(60, 60, 67, 0.6)",
          fontSize: 17,
          lineHeight: 1.25,
          textAlign: "right",
        }}
      >
        {value}
      </span>
    </RowShell>
  );
}

function DelayPills({
  days,
  onChange,
  disabled,
}: {
  days: number[];
  onChange: (next: number[]) => void;
  disabled?: boolean;
}) {
  const editPill = (index: number) => {
    if (disabled) return;
    const raw = window.prompt(
      "Délai en jours après l'événement",
      String(days[index]),
    );
    if (raw === null) return;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 0 || n > 365) return;
    const next = [...days];
    next[index] = n;
    next.sort((a, b) => a - b);
    onChange(next);
  };

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        padding: "4px 16px 14px",
      }}
    >
      {days.map((d, i) => (
        <button
          key={`${d}-${i}`}
          type="button"
          disabled={disabled}
          onClick={() => editPill(i)}
          style={{
            margin: 0,
            padding: "6px 12px",
            border: "none",
            borderRadius: 14,
            background: "rgba(120, 120, 128, 0.16)",
            color: "#007aff",
            fontSize: 15,
            fontWeight: 600,
            cursor: disabled ? "default" : "pointer",
            opacity: disabled ? 0.45 : 1,
            WebkitTapHighlightColor: "transparent",
          }}
        >
          {formatDelayPill(d)}
        </button>
      ))}
    </div>
  );
}

function SegmentControl({
  value,
  options,
  onChange,
  disabled,
}: {
  value: SendChannel;
  options: { id: SendChannel; label: string }[];
  onChange: (c: SendChannel) => void;
  disabled?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: 4,
        margin: "4px 16px 14px",
        padding: 3,
        borderRadius: 9,
        background: "rgba(120, 120, 128, 0.16)",
        opacity: disabled ? 0.45 : 1,
        pointerEvents: disabled ? "none" : "auto",
      }}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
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
              WebkitTapHighlightColor: "transparent",
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function TopNav({ scrollProgress }: { scrollProgress: number }) {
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
            Relances
          </span>
        </div>
        <span style={{ width: 44, flexShrink: 0 }} aria-hidden />
      </div>
    </header>
  );
}

function MessagePreviewSheet({
  tone,
  onClose,
}: {
  tone: MessageTone;
  onClose: () => void;
}) {
  const template = MESSAGE_TEMPLATES[tone];
  const body = renderMessagePreview(template);
  return (
    <div
      role="dialog"
      aria-modal
      aria-label={`Aperçu ${MESSAGE_TONE_LABEL[tone]}`}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "center",
        background: "rgba(0, 0, 0, 0.35)",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          maxWidth: 480,
          margin: "0 8px 8px",
          padding: "20px 16px calc(env(safe-area-inset-bottom, 0px) + 16px)",
          borderRadius: 14,
          background: "#fff",
          boxSizing: "border-box",
        }}
      >
        <p
          style={{
            margin: "0 0 12px",
            fontSize: 17,
            fontWeight: 600,
            color: "#000",
          }}
        >
          {MESSAGE_TONE_LABEL[tone]}
        </p>
        <p
          style={{
            margin: "0 0 16px",
            fontSize: 15,
            lineHeight: 1.45,
            color: "#000",
          }}
        >
          {body}
        </p>
        <button
          type="button"
          onClick={onClose}
          style={{
            width: "100%",
            height: 50,
            margin: 0,
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Fermer
        </button>
      </div>
    </div>
  );
}

export type RelanceReglagesProps = {
  settings: RelanceSettings;
  onSettingsChange: (next: RelanceSettings) => void;
};

export function RelanceReglages({
  settings,
  onSettingsChange,
}: RelanceReglagesProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [previewTone, setPreviewTone] = useState<MessageTone | null>(null);

  const sectionsDisabled = !settings.automaticEnabled;

  const patch = (partial: Partial<RelanceSettings>) => {
    onSettingsChange({ ...settings, ...partial });
  };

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

  const sectionWrap = (children: ReactNode) => (
    <div
      style={{
        opacity: sectionsDisabled ? 0.42 : 1,
        pointerEvents: sectionsDisabled ? "none" : "auto",
        transition: "opacity 0.2s ease",
      }}
    >
      {children}
    </div>
  );

  return (
    <div style={SHELL}>
      <style>{SWITCH_CSS}</style>
      <TopNav scrollProgress={scrollProgress} />

      <div ref={scrollRef} style={SCROLL}>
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
          Relances
        </h1>

        <section style={CARD} aria-label="Relances automatiques">
          <SwitchRow
            label="Relances automatiques"
            checked={settings.automaticEnabled}
            onChange={(automaticEnabled) => patch({ automaticEnabled })}
            last
          />
        </section>

        {sectionWrap(
          <>
            <p style={SECTION_TITLE}>Devis</p>
            <section style={CARD} aria-label="Réglages devis">
              <SwitchRow
                label="Relancer les devis non signés"
                checked={settings.devis.enabled}
                disabled={sectionsDisabled}
                onChange={(enabled) =>
                  patch({ devis: { ...settings.devis, enabled } })
                }
              />
              <RowShell last>
                <span
                  style={{
                    flex: 1,
                    fontSize: 17,
                    color: "#000",
                  }}
                >
                  Délais
                </span>
              </RowShell>
              <DelayPills
                days={settings.devis.delayDays}
                disabled={sectionsDisabled || !settings.devis.enabled}
                onChange={(delayDays) =>
                  patch({ devis: { ...settings.devis, delayDays } })
                }
              />
              <ValueRow
                label="Marquer perdu après"
                value={`${settings.devis.markLostAfterDays} jours`}
                last
              />
            </section>

            <p style={SECTION_TITLE}>Impayés</p>
            <section style={CARD} aria-label="Réglages impayés">
              <SwitchRow
                label="Relancer les factures impayées"
                checked={settings.impayes.enabled}
                disabled={sectionsDisabled}
                onChange={(enabled) =>
                  patch({ impayes: { ...settings.impayes, enabled } })
                }
              />
              <RowShell>
                <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
                  Délais après échéance
                </span>
              </RowShell>
              <DelayPills
                days={settings.impayes.delayDaysAfterDue}
                disabled={sectionsDisabled || !settings.impayes.enabled}
                onChange={(delayDaysAfterDue) =>
                  patch({
                    impayes: { ...settings.impayes, delayDaysAfterDue },
                  })
                }
              />
              <ValueRow
                label="Mise en demeure à"
                value={formatDelayPill(settings.impayes.formalNoticeAtDay)}
              />
              <SwitchRow
                label="Pénalités et indemnité de 40 € (clients pros uniquement)"
                checked={settings.impayes.penaltiesPro40Enabled}
                disabled={sectionsDisabled || !settings.impayes.enabled}
                multiline
                onChange={(penaltiesPro40Enabled) =>
                  patch({
                    impayes: { ...settings.impayes, penaltiesPro40Enabled },
                  })
                }
                last
              />
            </section>

            <p style={SECTION_TITLE}>Envoi</p>
            <section style={CARD} aria-label="Réglages envoi">
              <RowShell>
                <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
                  Canal
                </span>
              </RowShell>
              <SegmentControl
                value={settings.envoi.channel}
                disabled={sectionsDisabled}
                options={[
                  { id: "sms", label: "SMS" },
                  { id: "email", label: "E-mail" },
                  { id: "both", label: "Les deux" },
                ]}
                onChange={(channel) =>
                  patch({ envoi: { ...settings.envoi, channel } })
                }
              />
              <SwitchRow
                label="Jours ouvrés uniquement"
                checked={settings.envoi.businessDaysOnly}
                disabled={sectionsDisabled}
                onChange={(businessDaysOnly) =>
                  patch({ envoi: { ...settings.envoi, businessDaysOnly } })
                }
              />
              <ValueRow
                label="Plage horaire"
                value={formatHourRange(
                  settings.envoi.hourStart,
                  settings.envoi.hourEnd,
                )}
                last
              />
            </section>

            <p style={SECTION_TITLE}>Messages</p>
            <section style={CARD} aria-label="Modèles de messages">
              {(
                Object.keys(MESSAGE_TONE_LABEL) as MessageTone[]
              ).map((tone, i, arr) => (
                <button
                  key={tone}
                  type="button"
                  disabled={sectionsDisabled}
                  onClick={() => setPreviewTone(tone)}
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
                    cursor: sectionsDisabled ? "default" : "pointer",
                    opacity: sectionsDisabled ? 0.45 : 1,
                    WebkitTapHighlightColor: "transparent",
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      fontSize: 17,
                      color: "#007aff",
                      lineHeight: 1.25,
                    }}
                  >
                    {MESSAGE_TONE_LABEL[tone]}
                  </span>
                  <ChevronRight
                    size={20}
                    strokeWidth={2}
                    color="rgba(60, 60, 67, 0.3)"
                    aria-hidden
                  />
                  {i < arr.length - 1 ? (
                    <span aria-hidden style={SEP} />
                  ) : null}
                </button>
              ))}
            </section>
          </>,
        )}

        <p style={SECTION_TITLE}>Arrêt automatique</p>
        <p style={FOOTNOTE}>
          Les relances s&apos;arrêtent dès que le devis est signé ou la facture
          payée.
        </p>
      </div>

      {previewTone ? (
        <MessagePreviewSheet
          tone={previewTone}
          onClose={() => setPreviewTone(null)}
        />
      ) : null}
    </div>
  );
}

export default RelanceReglages;