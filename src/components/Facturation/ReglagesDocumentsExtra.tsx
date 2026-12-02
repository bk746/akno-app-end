import { useMemo, useState } from "react";
import {
  applyFacturationSettings,
  type FacturationSettings,
} from "../../store/facturationSettings";
import {
  readMentionsDefaults,
  writeMentionsDefaults,
  type DocumentMentionsDefaults,
} from "../../store/devis";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SettingsNavRow,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import { FileText, MessageSquare, StickyNote } from "lucide-react";

export function ReglagesConditionsPaiement({
  settings,
  onSettingsChange,
}: {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const [editing, setEditing] = useState(false);
  const [delayDays, setDelayDays] = useState(settings.factures.paymentDelayDays);
  const [mentions, setMentions] = useState(() => readMentionsDefaults());
  const [textDraft, setTextDraft] = useState(mentions.paymentConditions);
  const { scrollRef } = useReglagesScroll();

  const saveAll = () => {
    const nextSettings = applyFacturationSettings({
      ...settings,
      factures: { ...settings.factures, paymentDelayDays: delayDays },
    });
    onSettingsChange(nextSettings);
    const nextMentions = { ...mentions, paymentConditions: textDraft };
    setMentions(nextMentions);
    writeMentionsDefaults(nextMentions);
    setEditing(false);
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Conditions de paiement"
        onBack={() => nav.pop()}
        onOk={editing ? saveAll : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <ReglageChamp
            label="Délai"
            value={String(delayDays)}
            displayValue={`${delayDays} jours`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              setDelayDays(Number.parseInt(v, 10) || settings.factures.paymentDelayDays)
            }
          />
          <button
            type="button"
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              width: "100%",
              minHeight: 44,
              margin: 0,
              padding: "11px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              cursor: "pointer",
            }}
            onClick={() => {
              if (!editing) return;
              nav.push(
                `cond-text-${Date.now()}`,
                <ReglagesTextDraftPushed
                  title="Texte des conditions"
                  footnote="Ce texte est ajouté automatiquement sur vos devis et factures."
                  initial={textDraft}
                  onCommit={setTextDraft}
                />,
              );
            }}
          >
            <span style={{ flex: 1, fontSize: 17, color: "#000" }}>Texte</span>
            <span style={{ fontSize: 17, color: "rgba(60,60,67,0.6)" }}>
              {textDraft.trim() ? "Réglé" : "Vide"}
            </span>
          </button>
        </section>
        <p style={FOOTNOTE}>
          Le délai raccourcit l’affichage sur les listes ; le texte complet figure sur les documents.
        </p>
      </div>
    </div>
  );
}

export function ReglagesPenalitesRetard() {
  const nav = useReglagesNav();
  const [value, setValue] = useState(
    () => readMentionsDefaults().latePenalties,
  );

  return (
    <ReglagesTextEditorScreen
      title="Pénalités de retard"
      footnote="Mention légale ajoutée automatiquement sur vos factures."
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        const current = readMentionsDefaults();
        writeMentionsDefaults({ ...current, latePenalties: value });
        nav.pop();
      }}
    />
  );
}

export function ReglagesMentionsHub({
  settings,
  onSettingsChange,
}: {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [mentions, setMentions] = useState(() => readMentionsDefaults());

  const rows = useMemo(
    () => [
      {
        key: "devisMentions" as const,
        label: "Mentions du devis",
        footnote:
          "Bon pour accord, validité et autres mentions affichées sur le devis.",
        icon: <FileText size={17} strokeWidth={2.2} />,
        iconBg: "#007aff",
        summary: mentions.devisMentions.trim() ? "Réglé" : "Vide",
      },
      {
        key: "clientNote" as const,
        label: "Note au client",
        footnote: "Message affiché sur le devis ou la facture.",
        icon: <MessageSquare size={17} strokeWidth={2.2} />,
        iconBg: "#5856d6",
        summary: mentions.clientNote.trim() ? "Réglé" : "Vide",
      },
      {
        key: "footerText" as const,
        label: "Texte de bas de page",
        footnote: "Pied de page des devis.",
        icon: <StickyNote size={17} strokeWidth={2.2} />,
        iconBg: "#ff9500",
        summary: settings.devis.footerText.trim() ? "Réglé" : "Vide",
      },
    ],
    [mentions, settings.devis.footerText],
  );

  const openEditor = (
    key: "devisMentions" | "clientNote" | "footerText",
    title: string,
    footnote: string,
    initial: string,
    onCommit: (v: string) => void,
  ) => {
    nav.push(
      `mention-${key}-${Date.now()}`,
      <ReglagesTextDraftPushed
        title={title}
        footnote={footnote}
        initial={initial}
        onCommit={onCommit}
      />,
    );
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Mentions" onBack={() => nav.pop()} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          {rows.map((row, index) => (
            <SettingsNavRow
              key={row.key}
              label={row.label}
              summary={row.summary}
              icon={row.icon}
              iconBg={row.iconBg}
              onPress={() => {
                if (row.key === "footerText") {
                  openEditor(
                    row.key,
                    row.label,
                    row.footnote,
                    settings.devis.footerText,
                    (footerText) => {
                      const next = applyFacturationSettings({
                        ...settings,
                        devis: { ...settings.devis, footerText },
                      });
                      onSettingsChange(next);
                    },
                  );
                  return;
                }
                openEditor(
                  row.key,
                  row.label,
                  row.footnote,
                  mentions[row.key],
                  (v) => {
                    const next = { ...mentions, [row.key]: v };
                    setMentions(next);
                    writeMentionsDefaults(next);
                  },
                );
              }}
              last={index === rows.length - 1}
            />
          ))}
        </section>
        <p style={FOOTNOTE}>
          Trois blocs de texte distincts, injectés automatiquement sur vos devis.
        </p>
      </div>
    </div>
  );
}

function ReglagesTextDraftPushed({
  title,
  footnote,
  initial,
  onCommit,
}: {
  title: string;
  footnote: string;
  initial: string;
  onCommit: (v: string) => void;
}) {
  const nav = useReglagesNav();
  const [value, setValue] = useState(initial);
  return (
    <ReglagesTextEditorScreen
      title={title}
      footnote={footnote}
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        onCommit(value);
        nav.pop();
      }}
    />
  );
}

export function countMentionsSummary(
  settings: FacturationSettings,
): number {
  const m = readMentionsDefaults();
  let n = 0;
  if (m.devisMentions.trim()) n += 1;
  if (m.clientNote.trim()) n += 1;
  if (settings.devis.footerText.trim()) n += 1;
  return n;
}