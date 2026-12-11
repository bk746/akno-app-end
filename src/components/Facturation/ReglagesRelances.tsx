import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import {
  MESSAGE_TEMPLATES,
  MESSAGE_TONE_LABEL,
  applyFacturationSettings,
  saveRelancesSettingsToArtisans,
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
  ValidationErrors,
  ReglagesSwitchStyles,
  RowShell,
  SCROLL,
  SECTION_TITLE,
  SEP,
  SHELL,
  SwitchRow,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";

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
    const raw = window.prompt("Délai en jours", String(days[index]));
    if (raw === null) return;
    const n = Number.parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 0 || n > 365) return;
    const next = [...days];
    next[index] = n;
    next.sort((a, b) => a - b);
    onChange(next);
  };

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "4px 16px 14px" }}>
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
  onChange,
  disabled,
}: {
  value: SendChannel;
  onChange: (c: SendChannel) => void;
  disabled?: boolean;
}) {
  const options: { id: SendChannel; label: string }[] = [
    { id: "sms", label: "SMS" },
    { id: "email", label: "E-mail" },
    { id: "both", label: "Les deux" },
  ];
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
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          disabled={disabled}
          onClick={() => onChange(opt.id)}
          style={{
            flex: 1,
            margin: 0,
            padding: "6px 4px",
            border: "none",
            borderRadius: 7,
            background: value === opt.id ? "#fff" : "transparent",
            boxShadow: value === opt.id ? "0 1px 3px rgba(0,0,0,0.08)" : "none",
            fontSize: 13,
            fontWeight: value === opt.id ? 600 : 400,
            cursor: "pointer",
          }}
        >
          {opt.label}
        </button>
      ))}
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
  return (
    <div
      role="dialog"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 300,
        display: "flex",
        alignItems: "flex-end",
        background: "rgba(0,0,0,0.35)",
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%",
          margin: "0 8px 8px",
          padding: "20px 16px calc(env(safe-area-inset-bottom) + 16px)",
          borderRadius: 14,
          background: "#fff",
        }}
      >
        <p style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 600 }}>
          {MESSAGE_TONE_LABEL[tone]}
        </p>
        <p style={{ margin: "0 0 16px", fontSize: 15, lineHeight: 1.45 }}>
          {renderMessagePreview(MESSAGE_TEMPLATES[tone])}
        </p>
        <button
          type="button"
          onClick={onClose}
          style={{
            width: "100%",
            height: 50,
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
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
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [previewTone, setPreviewTone] = useState<MessageTone | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.relances);

  const sectionsDisabled = !draft.automaticEnabled || !editing;
  const patch = (partial: Partial<RelancesSettings>) =>
    setDraft({ ...draft, ...partial });

  const save = () => {
    const relances = {
      ...draft,
      devisDelayDays: [...draft.devisDelayDays],
      impayesDelayDays: [...draft.impayesDelayDays],
    };
    void (async () => {
      const err = await saveRelancesSettingsToArtisans(relances);
      if (err) {
        setSaveError(err);
        return;
      }
      setSaveError(null);
      const next = applyFacturationSettings({
        ...settings,
        relances,
      });
      onSettingsChange(next);
      endEdit();
      nav.pop();
    })();
  };

  const sectionWrap = (children: ReactNode) => (
    <div
      style={{
        opacity: !draft.automaticEnabled ? 0.42 : 1,
        pointerEvents: !draft.automaticEnabled ? "none" : "auto",
      }}
    >
      {children}
    </div>
  );

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Relances"
        onBack={() => {
          cancelEdit();
          setSaveError(null);
          nav.pop();
        }}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        {saveError ? <ValidationErrors messages={[saveError]} /> : null}
        <section style={CARD}>
          <SwitchRow
            label="Relances automatiques"
            checked={draft.automaticEnabled}
            onChange={(automaticEnabled) => patch({ automaticEnabled })}
            disabled={!editing}
            last
          />
        </section>
        {sectionWrap(
          <>
            <p style={SECTION_TITLE}>Devis</p>
            <section style={CARD}>
              <RowShell>
                <span style={{ flex: 1, fontSize: 17 }}>Délais</span>
              </RowShell>
              <DelayPills
                days={draft.devisDelayDays}
                disabled={sectionsDisabled}
                onChange={(devisDelayDays) => patch({ devisDelayDays })}
              />
              <div style={{ padding: "0 16px 11px", fontSize: 17, color: "rgba(60,60,67,0.6)" }}>
                Marquer perdu après {draft.devisMarkLostAfterDays} jours
              </div>
            </section>
            <p style={SECTION_TITLE}>Impayés</p>
            <section style={CARD}>
              <RowShell>
                <span style={{ flex: 1, fontSize: 17 }}>Délais après échéance</span>
              </RowShell>
              <DelayPills
                days={draft.impayesDelayDays}
                disabled={sectionsDisabled}
                onChange={(impayesDelayDays) => patch({ impayesDelayDays })}
              />
              <div style={{ padding: "11px 16px", fontSize: 17, color: "rgba(60,60,67,0.6)" }}>
                Mise en demeure à {formatDelayPill(draft.formalNoticeAtDay)}
              </div>
            </section>
            <p style={SECTION_TITLE}>Envoi</p>
            <section style={CARD}>
              <RowShell>
                <span style={{ flex: 1, fontSize: 17 }}>Canal</span>
              </RowShell>
              <SegmentControl
                value={draft.channel}
                disabled={sectionsDisabled}
                onChange={(channel) => patch({ channel })}
              />
              <SwitchRow
                label="Jours ouvrés uniquement"
                checked={draft.businessDaysOnly}
                onChange={(businessDaysOnly) => patch({ businessDaysOnly })}
                disabled={sectionsDisabled}
              />
              <div style={{ padding: "11px 16px", fontSize: 17, color: "rgba(60,60,67,0.6)" }}>
                Plage horaire {formatHourRange(draft.hourStart, draft.hourEnd)}
              </div>
            </section>
            <p style={SECTION_TITLE}>Messages</p>
            <section style={CARD}>
              {(Object.keys(MESSAGE_TONE_LABEL) as MessageTone[]).map((tone, i, arr) => (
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
                  }}
                >
                  <span style={{ flex: 1, fontSize: 17, color: "#007aff" }}>
                    {MESSAGE_TONE_LABEL[tone]}
                  </span>
                  <ChevronRight size={18} color="rgba(60,60,67,0.3)" aria-hidden />
                  {i < arr.length - 1 ? <span aria-hidden style={SEP} /> : null}
                </button>
              ))}
            </section>
          </>,
        )}
        <p style={SECTION_TITLE}>Arrêt automatique</p>
        <p style={FOOTNOTE}>
          Les relances s&apos;arrêtent dès que le devis est signé ou la facture payée.
        </p>
      </div>
      {previewTone ? (
        <MessagePreviewSheet tone={previewTone} onClose={() => setPreviewTone(null)} />
      ) : null}
    </div>
  );
}

export default ReglagesRelances;