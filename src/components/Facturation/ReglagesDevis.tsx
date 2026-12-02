import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";
import {
  applyFacturationSettings,
  formatVatRate,
  type DefaultVatRate,
  type DevisSettings,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { motionPopoverPhase, motionTransitionStandard } from "../../lib/motion";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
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

const VALIDITY_DAYS = [15, 30, 60, 90] as const;
const VAT_OPTIONS: DefaultVatRate[] = [20, 10, 5.5];

export type ReglagesDevisProps = {
  settings: FacturationSettings;
  onSettingsChange: (next: FacturationSettings) => void;
};

type PickAnchor = { top: number; left: number; width: number };

function ReglagesValuePickMenu({
  anchor,
  options,
  onPick,
  onClose,
}: {
  anchor: PickAnchor;
  options: { id: string; label: string }[];
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const transition = motionTransitionStandard(reduceMotion);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: anchor.top + 8, left: anchor.left, originY: 0 });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const margin = 12;
    let top = anchor.top + 8;
    let originY = 0;
    let left = Math.min(anchor.left + anchor.width - w, window.innerWidth - w - margin);
    left = Math.max(margin, left);
    if (top + h > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - h - 8);
      originY = 1;
    }
    setPos({ top, left, originY });
  }, [anchor.left, anchor.top, anchor.width]);

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="pick-veil"
        role="presentation"
        style={{ position: "fixed", inset: 0, zIndex: 28200 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={transition}
        onClick={onClose}
      />
      <motion.div
        ref={menuRef}
        role="menu"
        style={{
          position: "fixed",
          zIndex: 28201,
          top: pos.top,
          left: pos.left,
          minWidth: 200,
          borderRadius: 14,
          overflow: "hidden",
          background: "rgba(255,255,255,0.98)",
          boxShadow: "0 8px 24px rgba(0,0,0,0.16)",
          transformOrigin: `${pos.originY === 1 ? "bottom" : "top"} right`,
        }}
        initial={motionPopoverPhase(reduceMotion, "initial")}
        animate={motionPopoverPhase(reduceMotion, "animate")}
        exit={motionPopoverPhase(reduceMotion, "exit")}
        transition={transition}
        onClick={(e) => e.stopPropagation()}
      >
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            style={{
              display: "block",
              width: "100%",
              margin: 0,
              padding: "12px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              fontSize: 17,
              color: "#007aff",
              cursor: "pointer",
            }}
            onClick={() => {
              onClose();
              onPick(opt.id);
            }}
          >
            {opt.label}
          </button>
        ))}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

function PickRow({
  label,
  value,
  editing,
  rowRef,
  onPress,
  last,
}: {
  label: string;
  value: string;
  editing: boolean;
  rowRef: RefObject<HTMLButtonElement | null>;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <button
      ref={rowRef}
      type="button"
      disabled={!editing}
      onClick={() => editing && onPress()}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 8,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: "11px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: editing ? "pointer" : "default",
        opacity: editing ? 1 : 1,
      }}
    >
      <span style={{ flex: 1, minWidth: 0, fontSize: 17, color: "#000" }}>{label}</span>
      <span
        style={{
          flexShrink: 0,
          whiteSpace: "nowrap",
          fontSize: 17,
          color: "rgba(60,60,67,0.6)",
        }}
      >
        {value}
      </span>
      {editing ? (
        <ChevronRight size={18} strokeWidth={2} color="rgba(60,60,67,0.3)" aria-hidden />
      ) : null}
      {!last ? (
        <span
          aria-hidden
          style={{
            position: "absolute",
            right: 0,
            bottom: 0,
            left: 16,
            height: 0.5,
            background: "rgba(60, 60, 67, 0.12)",
          }}
        />
      ) : null}
    </button>
  );
}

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

export function ReglagesDevis({
  settings,
  onSettingsChange,
}: ReglagesDevisProps) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const validityRowRef = useRef<HTMLButtonElement>(null);
  const vatRowRef = useRef<HTMLButtonElement>(null);
  const [validityPick, setValidityPick] = useState<PickAnchor | null>(null);
  const [vatPick, setVatPick] = useState<PickAnchor | null>(null);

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
    nav.pop();
  };

  const openValidityMenu = () => {
    const el = validityRowRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setVatPick(null);
    setValidityPick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openVatMenu = () => {
    const el = vatRowRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setValidityPick(null);
    setVatPick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openLongText = (
    key: string,
    title: string,
    footnote: string,
    value: string,
    onCommit: (v: string) => void,
  ) => {
    nav.push(
      `devis-text-${key}-${Date.now()}`,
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
        title="Devis"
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
          <PickRow
            rowRef={validityRowRef}
            label="Validité"
            value={`${draft.validityDays} jours`}
            editing={editing}
            onPress={openValidityMenu}
          />
          <PickRow
            rowRef={vatRowRef}
            label="TVA par défaut"
            value={formatVatRate(draft.defaultVat)}
            editing={editing}
            onPress={openVatMenu}
          />
          <ReglageChamp
            label="Acompte demandé"
            value={String(draft.depositPercent)}
            displayValue={`${draft.depositPercent} %`}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patch({ depositPercent: Number.parseInt(v, 10) || 0 })
            }
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Valeurs proposées par défaut sur chaque nouveau devis.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 16 }}>Options</p>
        <section style={CARD}>
          <SwitchRow
            label="Mention « Devis gratuit »"
            checked={draft.freeQuoteMention}
            onChange={(freeQuoteMention) => patch({ freeQuoteMention })}
            disabled={!editing}
          />
          <ReglageChamp
            label="Conditions de paiement"
            value={draft.paymentConditions}
            displayValue={draft.paymentConditions.trim() ? "Réglé" : "Vide"}
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "payment",
                      "Conditions de paiement",
                      "Texte ajouté sur le devis lorsque les conditions sont personnalisées.",
                      draft.paymentConditions,
                      (v) => patch({ paymentConditions: v }),
                    )
                : undefined
            }
            onChange={(v) => patch({ paymentConditions: v })}
          />
          <ReglageChamp
            label="Texte de bas de page"
            value={draft.footerText}
            displayValue={draft.footerText.trim() ? "Réglé" : "Vide"}
            editing={editing}
            multiline
            onOpenLongText={
              editing
                ? () =>
                    openLongText(
                      "footer",
                      "Texte de bas de page",
                      "Pied de page des devis générés.",
                      draft.footerText,
                      (v) => patch({ footerText: v }),
                    )
                : undefined
            }
            onChange={(v) => patch({ footerText: v })}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Options et textes propres au document devis.
        </p>
      </div>

      {validityPick ? (
        <ReglagesValuePickMenu
          anchor={validityPick}
          options={VALIDITY_DAYS.map((d) => ({
            id: String(d),
            label: `${d} jours`,
          }))}
          onPick={(id) =>
            patch({ validityDays: Number.parseInt(id, 10) || draft.validityDays })
          }
          onClose={() => setValidityPick(null)}
        />
      ) : null}
      {vatPick ? (
        <ReglagesValuePickMenu
          anchor={vatPick}
          options={VAT_OPTIONS.map((r) => ({
            id: String(r),
            label: formatVatRate(r),
          }))}
          onPick={(id) => {
            const r = Number(id) as DefaultVatRate;
            if (VAT_OPTIONS.includes(r)) patch({ defaultVat: r });
          }}
          onClose={() => setVatPick(null)}
        />
      ) : null}
    </div>
  );
}

export default ReglagesDevis;