import {
  applyFacturationSettings,
  persistFacturationSections,
  readFacturationSettingsFromStorage,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import {
  CARD,
  ReglageChamp,
  ReglagesSwitchStyles,
  SCROLL,
  SHELL,
  ValidationErrors,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import type { FacturationReglagesProps } from "./FacturationReglages";
import { useLeaveSave } from "./useLeaveSave";

export function ReglagesAssuranceScreen({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const { editing, draft, setDraft, errors, setErrors, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.assurance);

  const persist = () => {
    setErrors([]);
    const next = applyFacturationSettings({
      ...readFacturationSettingsFromStorage(),
      assurance: { ...draft },
    });
    onSettingsChange(next);
    void persistFacturationSections(["assurance"], next);
  };
  const showMissingInsurer = () => setErrors(["Indique le nom de l'assureur."]);

  /* AD-97 · quitter en mode Modifier enregistre ; nom de l'assureur vide : feuille « Enregistrer les modifications ? ». */
  const { leave, markSaved, sheet } = useLeaveSave({
    value: draft,
    baseline: settings.assurance,
    active: editing,
    canSave: !!draft.assureur.trim(),
    save: persist,
    discard: cancelEdit,
    onInvalid: showMissingInsurer,
  });

  const save = () => {
    if (!draft.assureur.trim()) {
      showMissingInsurer();
      return;
    }
    persist();
    markSaved();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Assurance décennale"
        onBack={leave}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={errors} />
        <section style={CARD}>
          <ReglageChamp
            label="Assureur"
            value={draft.assureur}
            editing={editing}
            onChange={(v) => setDraft({ ...draft, assureur: v })}
          />
          <ReglageChamp
            label="N° de contrat"
            value={draft.numeroContrat}
            editing={editing}
            onChange={(v) => setDraft({ ...draft, numeroContrat: v })}
          />
          <ReglageChamp
            label="Zone couverte"
            value={draft.zoneCouverte}
            editing={editing}
            multiline
            onChange={(v) => setDraft({ ...draft, zoneCouverte: v })}
            last
          />
        </section>
      </div>
      {sheet}
    </div>
  );
}