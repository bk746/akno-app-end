import {
  applyFacturationSettings,
  persistFacturationSections,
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

export function ReglagesAssuranceScreen({
  settings,
  onSettingsChange,
}: FacturationReglagesProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const { editing, draft, setDraft, errors, setErrors, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.assurance);

  const save = () => {
    if (!draft.assureur.trim()) {
      setErrors(["Indique le nom de l'assureur."]);
      return;
    }
    setErrors([]);
    const next = applyFacturationSettings({
      ...settings,
      assurance: { ...draft },
    });
    onSettingsChange(next);
    void persistFacturationSections(["assurance"], next);
    endEdit();
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Assurance décennale"
        onBack={() => {
          cancelEdit();
          nav.pop();
        }}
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
    </div>
  );
}