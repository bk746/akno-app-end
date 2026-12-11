import { useState } from "react";
import {
  applyFacturationSettings,
  persistFacturationSections,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { readMentionsDefaults, writeMentionsDefaults } from "../../store/devis";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SHELL,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";

export function reglagesTextFilledSummary(text: string): string {
  return text.trim() ? "Réglé" : "Vide";
}

export function ReglagesConditionsPaiement({
  settings,
  onSettingsChange,
}: {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [delayDays, setDelayDays] = useState(settings.factures.paymentDelayDays);
  const [value, setValue] = useState(
    () => readMentionsDefaults().paymentConditions,
  );

  const save = () => {
    const next = applyFacturationSettings({
      ...settings,
      factures: { ...settings.factures, paymentDelayDays: delayDays },
    });
    onSettingsChange(next);
    const current = readMentionsDefaults();
    writeMentionsDefaults({ ...current, paymentConditions: value });
    void persistFacturationSections(["factures", "mentions"], next, { paymentConditions: value });
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Conditions de paiement"
        onBack={() => nav.pop()}
        onOk={save}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <ReglageChamp
            label="Délai"
            value={String(delayDays)}
            displayValue={`${delayDays} jours`}
            editing
            inputMode="numeric"
            onChange={(v) =>
              setDelayDays(
                Number.parseInt(v, 10) || settings.factures.paymentDelayDays,
              )
            }
            last
          />
        </section>
        <section style={{ ...CARD, marginTop: 16 }}>
          <textarea
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={12}
            aria-label="Texte des conditions de paiement"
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
      footnote="Mention légale ajoutée automatiquement sur tes factures."
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        const current = readMentionsDefaults();
        writeMentionsDefaults({ ...current, latePenalties: value });
        void persistFacturationSections(["mentions"], undefined, { latePenalties: value });
        nav.pop();
      }}
    />
  );
}

export function ReglagesMentionsDevis() {
  const nav = useReglagesNav();
  const [value, setValue] = useState(
    () => readMentionsDefaults().devisMentions,
  );

  return (
    <ReglagesTextEditorScreen
      title="Mentions du devis"
      footnote="Bon pour accord, validité et autres mentions affichées sur le devis."
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        const current = readMentionsDefaults();
        writeMentionsDefaults({ ...current, devisMentions: value });
        void persistFacturationSections(["mentions"], undefined, { devisMentions: value });
        nav.pop();
      }}
    />
  );
}

export function ReglagesNoteClient() {
  const nav = useReglagesNav();
  const [value, setValue] = useState(() => readMentionsDefaults().clientNote);

  return (
    <ReglagesTextEditorScreen
      title="Note au client"
      footnote="Message affiché sur le devis ou la facture."
      value={value}
      onChange={setValue}
      onBack={() => nav.pop()}
      onOk={() => {
        const current = readMentionsDefaults();
        writeMentionsDefaults({ ...current, clientNote: value });
        void persistFacturationSections(["mentions"], undefined, { clientNote: value });
        nav.pop();
      }}
    />
  );
}