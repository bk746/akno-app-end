import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronRight } from "lucide-react";
import {
  applyFacturationSettings,
  persistFacturationSections,
  readFacturationSettingsFromStorage,
  formatVatRate,
  type DefaultVatRate,
  type DevisSettings,
  FACTURATION_SETTINGS_EVENT,
  type FacturationSettings,
} from "../../store/facturationSettings";
import { CO, setCO } from "../../lib/devisDoc";
import { getAuthUser, supabase } from "../../lib/supabase";
import { createSyncedSaver, withArtisanWriteLock } from "../../lib/syncedSave";
import { useLeaveSave } from "./useLeaveSave";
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


/* AD-86 · couleur des documents (artisans.devis_couleur → CO.accent). La configuration
   initiale utilise le sélecteur de couleur natif (n'importe quelle couleur) : on propose ici
   une palette iOS, et la couleur actuelle est toujours affichée même si elle est personnalisée. */
const HEX_RE = /^#[0-9a-f]{6}$/i;
const DEFAULT_DOC_COLOR = "#0E8F8F";

const DOC_COLORS: { hex: string; name: string }[] = [
  { hex: "#0E8F8F", name: "Turquoise" },
  { hex: "#007AFF", name: "Bleu" },
  { hex: "#5856D6", name: "Indigo" },
  { hex: "#AF52DE", name: "Violet" },
  { hex: "#FF2D55", name: "Rose" },
  { hex: "#FF3B30", name: "Rouge" },
  { hex: "#FF9500", name: "Orange" },
  { hex: "#FFCC00", name: "Jaune" },
  { hex: "#34C759", name: "Vert" },
  { hex: "#30B0C7", name: "Cyan" },
  { hex: "#A2845E", name: "Brun" },
  { hex: "#1C1C1E", name: "Noir" },
];

function normalizeDocColor(v: unknown): string | null {
  const s = String(v ?? "").trim();
  return HEX_RE.test(s) ? s.toUpperCase() : null;
}

function currentDocColor(): string {
  return normalizeDocColor(CO.accent) ?? DEFAULT_DOC_COLOR;
}

function colorName(hex: string): string {
  return DOC_COLORS.find((c) => c.hex === hex)?.name ?? "Personnalisée";
}

/** Luminance relative : coche sombre sur les pastilles claires (jaune…). */
function isLightColor(hex: string): boolean {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.7;
}

async function saveDocColor(hex: string): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";
  const { error } = await withArtisanWriteLock(() =>
    Promise.resolve(
      supabase
        .from("artisans")
        .update({ devis_couleur: hex })
        .eq("id", user.id),
    ),
  );
  if (error) return "Enregistrement impossible, réessaie.";
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(FACTURATION_SETTINGS_EVENT));
    window.dispatchEvent(new Event("akno-refresh"));
  }
  return null;
}

/* AD-97 · la couleur choisie reste affichée et appliquée même si l'enregistrement échoue :
   message d'erreur puis nouvel essai automatique (avant : retour silencieux à l'ancienne couleur). */
const docColorSaver = createSyncedSaver<string>({
  id: "doc-color",
  save: (hex) => saveDocColor(hex),
  errorText: "Couleur des documents pas encore enregistrée. Nouvel essai automatique.",
  delayMs: 0,
});

function DocColorSwatch({ color, size = 28 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden
      style={{
        flexShrink: 0,
        display: "block",
        width: size,
        height: size,
        borderRadius: size / 2,
        background: color,
        boxShadow: "inset 0 0 0 0.5px rgba(0, 0, 0, 0.16)",
      }}
    />
  );
}

function DocColorPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (hex: string) => void;
}) {
  const inPalette = DOC_COLORS.some((c) => c.hex === value);
  const cell = (key: string, selected: boolean, label: string, content: ReactNode, onPress: () => void) => (
    <button
      key={key}
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      onClick={onPress}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: "100%",
        minWidth: 0,
        height: 48,
        margin: 0,
        padding: 0,
        border: "none",
        background: "transparent",
        cursor: "pointer",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 42,
          height: 42,
          borderRadius: 21,
          boxSizing: "border-box",
          border: selected ? `2px solid ${value}` : "2px solid transparent",
          transition: "border-color 0.15s ease",
        }}
      >
        {content}
      </span>
    </button>
  );

  const dot = (hex: string, selected: boolean) => (
    <span
      aria-hidden
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 30,
        height: 30,
        borderRadius: 15,
        background: hex,
        boxShadow: "inset 0 0 0 0.5px rgba(0, 0, 0, 0.16)",
      }}
    >
      {selected ? (
        <Check size={17} strokeWidth={3} color={isLightColor(hex) ? "#000" : "#fff"} aria-hidden />
      ) : null}
    </span>
  );

  return (
    <div style={{ position: "relative" }}>
      <div
        aria-hidden
        style={{ position: "absolute", top: 0, right: 0, left: 16, height: 0.5, background: "rgba(60, 60, 67, 0.12)" }}
      />
      <div
        role="radiogroup"
        aria-label="Couleur des documents"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
          rowGap: 4,
          padding: "10px 8px",
        }}
      >
        {DOC_COLORS.map((c) => {
          const selected = c.hex === value;
          return cell(c.hex, selected, c.name, dot(c.hex, selected), () => onChange(c.hex));
        })}
      </div>
      <div style={{ position: "relative" }}>
        <div
          aria-hidden
          style={{ position: "absolute", top: 0, right: 0, left: 16, height: 0.5, background: "rgba(60, 60, 67, 0.12)" }}
        />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            minHeight: 44,
            padding: "11px 16px",
            boxSizing: "border-box",
          }}
        >
          <span style={{ flex: 1, minWidth: 0, fontSize: 17, color: "#000" }}>Personnalisée</span>
          <span
            aria-hidden
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              width: 34,
              height: 34,
              borderRadius: 17,
              boxSizing: "border-box",
              border: !inPalette ? `2px solid ${value}` : "2px solid transparent",
            }}
          >
            <span
              style={{
                display: "block",
                width: 24,
                height: 24,
                borderRadius: 12,
                background: !inPalette
                  ? value
                  : "conic-gradient(#ff3b30, #ff9500, #ffcc00, #34c759, #30b0c7, #007aff, #5856d6, #af52de, #ff2d55, #ff3b30)",
                boxShadow: "inset 0 0 0 0.5px rgba(0, 0, 0, 0.16)",
              }}
            />
          </span>
          <input
            type="color"
            aria-label="Couleur personnalisée"
            value={value.toLowerCase()}
            onChange={(e) => {
              const hex = normalizeDocColor(e.target.value);
              if (hex) onChange(hex);
            }}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              margin: 0,
              padding: 0,
              border: "none",
              opacity: 0,
              cursor: "pointer",
              WebkitTapHighlightColor: "transparent",
            }}
          />
        </div>
      </div>
    </div>
  );
}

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

  /* AD-86 · couleur des documents : lue dans CO.accent (chargé depuis artisans.devis_couleur),
     puis relue en base à l'ouverture pour afficher la valeur réellement enregistrée. */
  const [savedColor, setSavedColor] = useState(currentDocColor);
  const [draftColor, setDraftColor] = useState(savedColor);
  const editingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const user = await getAuthUser();
      if (!user) return;
      const { data, error } = await supabase
        .from("artisans")
        .select("devis_couleur")
        .eq("id", user.id)
        .maybeSingle();
      if (!alive || error) return;
      /* Une couleur attend d'être écrite : la base n'est pas encore à jour. */
      if (docColorSaver.busy()) return;
      const hex = normalizeDocColor((data as { devis_couleur?: unknown } | null)?.devis_couleur);
      if (!hex) return;
      if (hex !== normalizeDocColor(CO.accent)) setCO({ devis_couleur: hex });
      setSavedColor(hex);
      if (!editingRef.current) setDraftColor(hex);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(settings.devis);
  editingRef.current = editing;

  const beginEdit = () => {
    setDraftColor(savedColor);
    startEdit();
  };

  const discardEdit = () => {
    setDraftColor(savedColor);
    cancelEdit();
  };

  const patch = (partial: Partial<DevisSettings>) => {
    setDraft({ ...draft, ...partial });
  };

  const persist = () => {
    const next = applyFacturationSettings({
      ...readFacturationSettingsFromStorage(),
      devis: { ...draft },
    });
    onSettingsChange(next);
    void persistFacturationSections(["devis"], next);
    if (draftColor !== savedColor) {
      const chosen = draftColor;
      // Aperçu, PDF, pages publiques et e-mails lisent CO.accent : mise à jour immédiate.
      setCO({ devis_couleur: chosen });
      setSavedColor(chosen);
      docColorSaver.schedule(chosen);
    }
  };

  /* AD-97 · quitter en mode Modifier enregistre les modifications (avant : la flèche retour les jetait). */
  const { leave, markSaved, sheet } = useLeaveSave({
    value: { draft, draftColor },
    baseline: { draft: settings.devis, draftColor: savedColor },
    active: editing,
    save: persist,
    discard: discardEdit,
  });

  const save = () => {
    persist();
    markSaved();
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

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Devis"
        onBack={leave}
        onOk={editing ? save : beginEdit}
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

        <p style={{ ...SECTION_TITLE, marginTop: 16 }}>Couleur des documents</p>
        <section style={CARD}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              minHeight: 44,
              padding: "11px 16px",
              boxSizing: "border-box",
            }}
          >
            <span style={{ flex: 1, minWidth: 0, fontSize: 17, color: "#000" }}>Couleur</span>
            <span style={{ fontSize: 17, color: "rgba(60,60,67,0.6)" }}>
              {colorName(editing ? draftColor : savedColor)}
            </span>
            <DocColorSwatch color={editing ? draftColor : savedColor} />
          </div>
          {editing ? <DocColorPicker value={draftColor} onChange={setDraftColor} /> : null}
        </section>
        <p style={FOOTNOTE}>Appliquée à tes devis, factures, PDF et e-mails.</p>

        <p style={{ ...SECTION_TITLE, marginTop: 16 }}>Options</p>
        <section style={CARD}>
          <SwitchRow
            label="Mention « Devis gratuit »"
            checked={draft.freeQuoteMention}
            onChange={(freeQuoteMention) => patch({ freeQuoteMention })}
            disabled={!editing}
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
                    nav.push(
                      `devis-footer-${Date.now()}`,
                      <TextDraftPushed
                        title="Texte de bas de page"
                        footnote="Pied de page des devis générés."
                        initial={draft.footerText}
                        onCommit={(footerText) => patch({ footerText })}
                      />,
                    )
                : undefined
            }
            onChange={(v) => patch({ footerText: v })}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Les mentions communes se règlent dans le groupe Documents de l’accueil.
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
      {sheet}
    </div>
  );
}

export default ReglagesDevis;