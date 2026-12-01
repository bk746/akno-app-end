import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  MESSAGE_TEMPLATES,
  MESSAGE_TONE_LABEL,
  formatDelayPill,
  formatHourRange,
  renderMessagePreview,
  type FacturationSettings,
  type MessageTone,
  type RelancesSettings,
  type SendChannel,
} from "../../store/facturationSettings";
import {
  CARD,
  FOOTNOTE,
  ReglagesLargeTitle,
  ReglagesSwitchStyles,
  ReglagesTopNav,
  RowShell,
  SCROLL,
  SECTION_TITLE,
  SEP,
  SHELL,
  SwitchRow,
  useReglagesScroll,
  ValueRow,
} from "./ReglagesDevis";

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

function MessagePreviewSheet({
  tone,
  onClose,
}: {
  tone: MessageTone;
  onClose: () => void;
}) {
  const body = renderMessagePreview(MESSAGE_TEMPLATES[tone]);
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

export type ReglagesRelancesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

export function ReglagesRelances({
  settings,
  onSettingsChange,
}: ReglagesRelancesProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [previewTone, setPreviewTone] = useState<MessageTone | null>(null);
  const relances = settings.relances;
  const sectionsDisabled = !relances.automaticEnabled;

  const patchRelances = (partial: Partial<RelancesSettings>) => {
    onSettingsChange({
      ...settings,
      relances: { ...settings.relances, ...partial },
    });
  };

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
      <ReglagesSwitchStyles />
      <ReglagesTopNav title="Relances" scrollProgress={scrollProgress} />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle>Relances</ReglagesLargeTitle>

        <section style={CARD} aria-label="Relances automatiques">
          <SwitchRow
            label="Relances automatiques"
            checked={relances.automaticEnabled}
            onChange={(automaticEnabled) => patchRelances({ automaticEnabled })}
            last
          />
        </section>

        {sectionWrap(
          <>
            <p style={SECTION_TITLE}>Devis</p>
            <section style={CARD} aria-label="Relances devis">
              <RowShell>
                <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
                  Délais
                </span>
              </RowShell>
              <DelayPills
                days={relances.devisDelayDays}
                onChange={(devisDelayDays) => patchRelances({ devisDelayDays })}
              />
              <ValueRow
                label="Marquer perdu après"
                value={`${relances.devisMarkLostAfterDays} jours`}
                last
              />
            </section>

            <p style={SECTION_TITLE}>Impayés</p>
            <section style={CARD} aria-label="Relances impayés">
              <RowShell>
                <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
                  Délais après échéance
                </span>
              </RowShell>
              <DelayPills
                days={relances.impayesDelayDays}
                onChange={(impayesDelayDays) =>
                  patchRelances({ impayesDelayDays })
                }
              />
              <ValueRow
                label="Mise en demeure à"
                value={formatDelayPill(relances.formalNoticeAtDay)}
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
                value={relances.channel}
                options={[
                  { id: "sms", label: "SMS" },
                  { id: "email", label: "E-mail" },
                  { id: "both", label: "Les deux" },
                ]}
                onChange={(channel) => patchRelances({ channel })}
              />
              <SwitchRow
                label="Jours ouvrés uniquement"
                checked={relances.businessDaysOnly}
                onChange={(businessDaysOnly) =>
                  patchRelances({ businessDaysOnly })
                }
              />
              <ValueRow
                label="Plage horaire"
                value={formatHourRange(
                  relances.hourStart,
                  relances.hourEnd,
                )}
                last
              />
            </section>

            <p style={SECTION_TITLE}>Messages</p>
            <section style={CARD} aria-label="Modèles de messages">
              {(Object.keys(MESSAGE_TONE_LABEL) as MessageTone[]).map(
                (tone, i, arr) => (
                  <button
                    key={tone}
                    type="button"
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
                      cursor: "pointer",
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
                ),
              )}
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

export default ReglagesRelances;