import { useState } from "react";
import {
  applyFacturationSettings,
  persistFacturationSections,
  readFacturationSettingsFromStorage,
  type FacturationSettings,
  type FacturesSettings,
} from "../../store/facturationSettings";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import { useLeaveSave } from "./useLeaveSave";

export type ReglagesFacturesProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

function TextDraftPushed({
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
  /* AD-97 · le texte saisi est gardé en revenant (flèche, glissement, fermeture). */
  const { leave, markSaved, sheet } = useLeaveSave({
    value,
    baseline: initial,
    save: () => onCommit(value),
  });
  return (
    <>
      <ReglagesTextEditorScreen
        title={title}
        footnote={footnote}
        value={value}
        onChange={setValue}
        onBack={leave}
        onOk={() => {
          onCommit(value);
          markSaved();
          nav.pop();
        }}
      />
      {sheet}
    </>
  );
}

export function ReglagesFactures({
  settings,
  onSettingsChange,
}: ReglagesFacturesProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.factures);

  const patch = (partial: Partial<FacturesSettings>) => {
    setDraft({ ...draft, ...partial });
  };

  const persist = () => {
    const next = applyFacturationSettings({
      ...readFacturationSettingsFromStorage(),
      factures: { ...draft },
    });
    onSettingsChange(next);
    void persistFacturationSections(["factures"], next);
  };

  /* AD-97 · quitter en mode Modifier enregistre les modifications (plus de perte silencieuse). */
  const { leave, markSaved, sheet } = useLeaveSave({
    value: draft,
    baseline: settings.factures,
    active: editing,
    save: persist,
    discard: cancelEdit,
  });

  const save = () => {
    persist();
    markSaved();
    nav.pop();
  };

  const openLongText = (
    key: string,
    title: string,
    footnote: string,
    value: string,
    onCommit: (v: string) => void,
  ) => {
    nav.push(
      `facture-text-${key}-${Date.now()}`,
      <TextDraftPushed
        title={title}
        footnote={footnote}
        initial={value}
        onCommit={onCommit}
      />,
    );
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Factures"
        onBack={leave}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <p style={SECTION_TITLE}>Pénalités et options</p>
        <section style={CARD}>
          <ReglageChamp
            label="Pénalités de retard"
            value={String(draft.latePenaltyRatePercent)}
            displayValue={`${draft.latePenaltyRatePercent} %`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patch({ latePenaltyRatePercent: Number.parseInt(v, 10) || 0 })
            }
          />
          <SwitchRow
            label="Indemnité forfaitaire 40 € (pros)"
            checked={draft.flatIndemnity40Pros}
            onChange={(flatIndemnity40Pros) => patch({ flatIndemnity40Pros })}
            disabled={!editing}
            multiline
          />
          <ReglageChamp
            label="Escompte"
            value={draft.discountText}
            displayValue={draft.discountText.trim() ? "Réglé" : "Vide"}
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "discount",
                      "Escompte",
                      "Mention d'escompte affichée sur les factures.",
                      draft.discountText,
                      (v) => patch({ discountText: v }),
                    )
                : undefined
            }
            onChange={(v) => patch({ discountText: v })}
          />
          <SwitchRow
            label="Retenue de garantie 5 %"
            checked={draft.retentionGuarantee5}
            onChange={(retentionGuarantee5) => patch({ retentionGuarantee5 })}
            disabled={!editing}
          />
          <SwitchRow
            label="Autoliquidation sous-traitance"
            checked={draft.subcontractingAutoliquidation}
            onChange={(subcontractingAutoliquidation) =>
              patch({ subcontractingAutoliquidation })
            }
            disabled={!editing}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Options légales et commerciales appliquées sur les factures.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 16 }}>Paiement</p>
        <section style={CARD}>
          <ReglageChamp
            label="Moyens de paiement"
            value={draft.acceptedPaymentMethods}
            displayValue={
              draft.acceptedPaymentMethods.trim() ? "Réglé" : "Vide"
            }
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "methods",
                      "Moyens de paiement",
                      "Liste des moyens de paiement acceptés sur les factures.",
                      draft.acceptedPaymentMethods,
                      (v) => patch({ acceptedPaymentMethods: v }),
                    )
                : undefined
            }
            onChange={(v) => patch({ acceptedPaymentMethods: v })}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Complète les conditions de paiement définies au niveau des documents.
        </p>
      </div>
      {sheet}
    </div>
  );
}

export default ReglagesFactures;