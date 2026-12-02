import {
  applyFacturationSettings,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import {
  CARD,
  ReglageChamp,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesScroll,
} from "./ReglageChamp";
import { useState } from "react";

export function ReglagesNumerotation({
  settings,
  onSettingsChange,
}: {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const { editing, draftDevis, draftFactures, setDraftDevis, setDraftFactures, startEdit, cancelEdit, endEdit } =
    useNumerotationDrafts(settings);

  const save = () => {
    const next = applyFacturationSettings({
      ...settings,
      devis: { ...settings.devis, ...draftDevis },
      factures: { ...settings.factures, ...draftFactures },
    });
    onSettingsChange(next);
    endEdit();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Numérotation"
        onBack={() => {
          cancelEdit();
          nav.pop();
        }}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <p style={SECTION_TITLE}>Devis</p>
        <section style={CARD}>
          <ReglageChamp
            label="Préfixe"
            value={draftDevis.prefix}
            editing={editing}
            onChange={(prefix) => setDraftDevis({ ...draftDevis, prefix })}
          />
          <ReglageChamp
            label="Prochain numéro"
            value={draftDevis.nextNumber}
            editing={editing}
            onChange={(nextNumber) => setDraftDevis({ ...draftDevis, nextNumber })}
            last
          />
        </section>
        <p style={SECTION_TITLE}>Factures</p>
        <section style={CARD}>
          <ReglageChamp
            label="Préfixe"
            value={draftFactures.prefix}
            editing={editing}
            onChange={(prefix) => setDraftFactures({ ...draftFactures, prefix })}
          />
          <ReglageChamp
            label="Prochain numéro"
            value={draftFactures.nextNumber}
            editing={editing}
            onChange={(nextNumber) =>
              setDraftFactures({ ...draftFactures, nextNumber })
            }
          />
          <SwitchRow
            label="Numérotation continue"
            checked={draftFactures.continuousNumbering}
            onChange={(continuousNumbering) =>
              setDraftFactures({ ...draftFactures, continuousNumbering })
            }
            disabled={!editing}
            last
          />
        </section>
      </div>
    </div>
  );
}

function useNumerotationDrafts(settings: FacturationSettings) {
  const [editing, setEditing] = useState(false);
  const [draftDevis, setDraftDevis] = useState(() => ({
    prefix: settings.devis.prefix,
    nextNumber: settings.devis.nextNumber,
  }));
  const [draftFactures, setDraftFactures] = useState(() => ({
    prefix: settings.factures.prefix,
    nextNumber: settings.factures.nextNumber,
    continuousNumbering: settings.factures.continuousNumbering,
  }));

  const reset = () => {
    setDraftDevis({
      prefix: settings.devis.prefix,
      nextNumber: settings.devis.nextNumber,
    });
    setDraftFactures({
      prefix: settings.factures.prefix,
      nextNumber: settings.factures.nextNumber,
      continuousNumbering: settings.factures.continuousNumbering,
    });
  };

  const startEdit = () => {
    reset();
    setEditing(true);
  };

  const cancelEdit = () => {
    reset();
    setEditing(false);
  };

  return {
    editing,
    draftDevis,
    draftFactures,
    setDraftDevis,
    setDraftFactures,
    startEdit,
    cancelEdit,
    endEdit: () => setEditing(false),
  };
}