import { useState } from "react";
import { createPortal } from "react-dom";
import {
  applyFacturationSettings,
  formatVatRate,
  type DefaultVatRate,
  type DevisSettings,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { PushPage } from "../PushPage/PushPage";
import {
  CARD,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesLongTextPage,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";

export type ReglagesDevisProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

function VatSegmented({
  value,
  onChange,
  disabled,
}: {
  value: DefaultVatRate;
  onChange: (v: DefaultVatRate) => void;
  disabled?: boolean;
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
        opacity: disabled ? 0.45 : 1,
        pointerEvents: disabled ? "none" : "auto",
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

export function ReglagesDevis({
  settings,
  onSettingsChange,
}: ReglagesDevisProps) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [longField, setLongField] = useState<"paymentConditions" | "footerText" | null>(null);
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.devis);

  const patch = (partial: Partial<DevisSettings>) => {
    setDraft({ ...draft, ...partial });
  };

  const save = () => {
    const next = applyFacturationSettings({
      ...settings,
      devis: { ...draft },
    });
    onSettingsChange(next);
    endEdit();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Devis"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={startEdit}
        onCancel={cancelEdit}
        onSave={save}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Devis
        </ReglagesLargeTitle>
        <p style={SECTION_TITLE}>Numérotation</p>
        <section style={CARD}>
          <ReglageChamp
            label="Préfixe"
            value={draft.prefix}
            editing={editing}
            onChange={(v) => patch({ prefix: v })}
          />
          <ReglageChamp
            label="Prochain numéro"
            value={draft.nextNumber}
            editing={editing}
            onChange={(v) => patch({ nextNumber: v })}
            last
          />
        </section>
        <p style={SECTION_TITLE}>Paramètres</p>
        <section style={CARD}>
          <ReglageChamp
            label="Validité"
            value={String(draft.validityDays)}
            displayValue={`${draft.validityDays} jours`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) => patch({ validityDays: Number.parseInt(v, 10) || 0 })}
          />
          <div style={{ padding: "8px 16px 0", fontSize: 17, color: "#000" }}>
            TVA par défaut
          </div>
          <VatSegmented
            value={draft.defaultVat}
            disabled={!editing}
            onChange={(defaultVat) => patch({ defaultVat })}
          />
          <ReglageChamp
            label="Acompte demandé"
            value={String(draft.depositPercent)}
            displayValue={`${draft.depositPercent} %`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) => patch({ depositPercent: Number.parseInt(v, 10) || 0 })}
          />
          <ReglageChamp
            label="Conditions de paiement"
            value={draft.paymentConditions}
            editing={editing}
            multiline
            onOpenLongText={editing ? () => setLongField("paymentConditions") : undefined}
            onChange={(v) => patch({ paymentConditions: v })}
          />
          <SwitchRow
            label="Mention « Devis gratuit »"
            checked={draft.freeQuoteMention}
            onChange={(freeQuoteMention) => patch({ freeQuoteMention })}
            disabled={!editing}
          />
          <ReglageChamp
            label="Texte de bas de page"
            value={draft.footerText}
            editing={editing}
            multiline
            onOpenLongText={editing ? () => setLongField("footerText") : undefined}
            onChange={(v) => patch({ footerText: v })}
            last
          />
        </section>
      </div>
      {longField
        ? createPortal(
            <PushPage open onClose={() => setLongField(null)} title="" transparentHeader>
              <ReglagesLongTextPage
                title={longField === "paymentConditions" ? "Conditions de paiement" : "Texte de bas de page"}
                value={longField === "paymentConditions" ? draft.paymentConditions : draft.footerText}
                editing={editing}
                onChange={(v) =>
                  patch(
                    longField === "paymentConditions"
                      ? { paymentConditions: v }
                      : { footerText: v },
                  )
                }
                onClose={() => setLongField(null)}
              />
            </PushPage>,
            document.body,
          )
        : null}
    </div>
  );
}

export default ReglagesDevis;