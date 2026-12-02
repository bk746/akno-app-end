import {
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Check,
  CircleDot,
  ListChecks,
  MessageSquareText,
  Mic,
  PhoneForwarded,
  Play,
  ShieldAlert,
  Voicemail,
} from "lucide-react";
import {
  applyReceptionnisteSettings,
  RECEPTION_MODE_LABEL,
  RECEPTION_RETENTION_LABEL,
  RECEPTION_URGENCE_LABEL,
  RECEPTION_VOICE_LABEL,
  RECEPTION_VOICES,
  readReceptionnisteSettings,
  textFilledSummary,
  type ReceptionMode,
  type ReceptionnisteSettings,
  type ReceptionRetentionDays,
  type ReceptionUrgenceAction,
  type ReceptionVoiceId,
} from "./store/receptionniste";
import { motionPopoverPhase, motionTransitionStandard } from "./lib/motion";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  ReglagesTextEditorScreen,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SettingsNavRow,
  SwitchRow,
  useReglagesScroll,
} from "./components/Facturation/ReglageChamp";
import {
  ReglagesInternalNavHost,
  ReglagesPushNav,
  useReglagesNav,
} from "./components/Facturation/ReglagesInternalNav";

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
          minWidth: 220,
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

function ReglagesVoixScreen({
  voiceId,
  onPick,
}: {
  voiceId: ReceptionVoiceId;
  onPick: (id: ReceptionVoiceId) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Voix" onBack={() => nav.pop()} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          {RECEPTION_VOICES.map((id, index) => {
            const selected = id === voiceId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onPick(id);
                  nav.pop();
                }}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  width: "100%",
                  minHeight: 44,
                  margin: 0,
                  padding: "11px 16px",
                  border: "none",
                  background: "transparent",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <span style={{ flex: 1, fontSize: 17, color: "#000" }}>
                  {RECEPTION_VOICE_LABEL[id]}
                </span>
                <span
                  role="img"
                  aria-label={`Écouter ${RECEPTION_VOICE_LABEL[id]} (bientôt)`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 32,
                    height: 32,
                    borderRadius: "50%",
                    background: "rgba(120, 120, 128, 0.16)",
                    color: "rgba(60,60,67,0.35)",
                    flexShrink: 0,
                  }}
                >
                  <Play size={16} fill="currentColor" aria-hidden />
                </span>
                {selected ? (
                  <Check size={20} strokeWidth={2.5} color="#007aff" aria-hidden />
                ) : (
                  <span style={{ width: 20 }} aria-hidden />
                )}
                {index < RECEPTION_VOICES.length - 1 ? (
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
          })}
        </section>
      </div>
    </div>
  );
}

function ReglagesCapacitesScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const { script } = settings;
  const patch = (partial: Partial<ReceptionnisteSettings["script"]>) => {
    onChange(
      applyReceptionnisteSettings({
        ...settings,
        script: { ...script, ...partial },
      }),
    );
  };
  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Ce qu'elle peut faire" onBack={() => nav.pop()} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <SwitchRow
            label="Prendre un RDV"
            checked={script.peutPrendreRdv}
            onChange={(peutPrendreRdv) => patch({ peutPrendreRdv })}
          />
          <SwitchRow
            label="Prendre un message"
            checked={script.peutPrendreMessage}
            onChange={(peutPrendreMessage) => patch({ peutPrendreMessage })}
          />
          <SwitchRow
            label="Donner un prix indicatif"
            checked={script.peutDonnerPrixIndicatif}
            onChange={(peutDonnerPrixIndicatif) =>
              patch({ peutDonnerPrixIndicatif })
            }
            last
          />
        </section>
      </div>
    </div>
  );
}

function ReglagesQuestionsScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => [...settings.script.questions]);
  const [newQ, setNewQ] = useState("");

  const save = () => {
    onChange(
      applyReceptionnisteSettings({
        ...settings,
        script: {
          ...settings.script,
          questions: draft.map((q) => q.trim()).filter(Boolean),
        },
      }),
    );
    setEditing(false);
    nav.pop();
  };

  const move = (from: number, dir: -1 | 1) => {
    const to = from + dir;
    if (to < 0 || to >= draft.length) return;
    const next = [...draft];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    setDraft(next);
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav
        title="Questions à poser"
        onBack={() => nav.pop()}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          {draft.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucune question.
            </p>
          ) : (
            draft.map((q, index) => (
              <div
                key={`${index}-${q}`}
                style={{
                  position: "relative",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 44,
                  padding: editing ? "6px 12px 6px 8px" : "11px 16px",
                }}
              >
                {editing ? (
                  <>
                    <button
                      type="button"
                      aria-label="Supprimer"
                      onClick={() =>
                        setDraft(draft.filter((_, i) => i !== index))
                      }
                      style={{
                        width: 28,
                        height: 28,
                        border: "none",
                        borderRadius: "50%",
                        background: "#ff3b30",
                        color: "#fff",
                        fontSize: 18,
                        lineHeight: 1,
                        cursor: "pointer",
                        flexShrink: 0,
                      }}
                    >
                      −
                    </button>
                    <input
                      value={q}
                      onChange={(e) => {
                        const next = [...draft];
                        next[index] = e.target.value;
                        setDraft(next);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        border: "none",
                        fontSize: 17,
                        fontFamily: "inherit",
                        background: "transparent",
                        outline: "none",
                      }}
                    />
                    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label="Monter"
                        onClick={() => move(index, -1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === 0 ? "default" : "pointer",
                          opacity: index === 0 ? 0.3 : 1,
                        }}
                      >
                        ▲
                      </button>
                      <button
                        type="button"
                        disabled={index === draft.length - 1}
                        aria-label="Descendre"
                        onClick={() => move(index, 1)}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#007aff",
                          fontSize: 12,
                          cursor: index === draft.length - 1 ? "default" : "pointer",
                          opacity: index === draft.length - 1 ? 0.3 : 1,
                        }}
                      >
                        ▼
                      </button>
                    </div>
                  </>
                ) : (
                  <span style={{ fontSize: 17, color: "#000" }}>{q}</span>
                )}
                {index < draft.length - 1 ? (
                  <span
                    aria-hidden
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: 0,
                      left: editing ? 44 : 16,
                      height: 0.5,
                      background: "rgba(60, 60, 67, 0.12)",
                    }}
                  />
                ) : null}
              </div>
            ))
          )}
        </section>
        {editing ? (
          <>
            <section style={{ ...CARD, marginTop: 16 }}>
              <ReglageChamp
                label="Nouvelle question"
                value={newQ}
                editing
                onChange={setNewQ}
                last
              />
            </section>
            <button
              type="button"
              onClick={() => {
                const t = newQ.trim();
                if (!t) return;
                setDraft([...draft, t]);
                setNewQ("");
              }}
              style={{
                display: "block",
                width: "calc(100% - 32px)",
                margin: "16px 16px 0",
                padding: "12px 16px",
                border: "none",
                borderRadius: 12,
                background: "#007aff",
                color: "#fff",
                fontSize: 17,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Ajouter
            </button>
          </>
        ) : null}
        <p style={FOOTNOTE}>
          L’assistante posera ces questions avant de prendre un message.
        </p>
      </div>
    </div>
  );
}

function ReglagesTransfertNumeroScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [editing, setEditing] = useState(false);
  const [numero, setNumero] = useState(settings.transfert.numero);

  const save = () => {
    onChange(
      applyReceptionnisteSettings({
        ...settings,
        transfert: { ...settings.transfert, numero },
      }),
    );
    setEditing(false);
    nav.pop();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav
        title="Numéro de transfert"
        onBack={() => nav.pop()}
        onOk={editing ? save : () => setEditing(true)}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <ReglageChamp
            label="Numéro"
            value={numero}
            editing={editing}
            inputMode="tel"
            onChange={setNumero}
            last
          />
        </section>
      </div>
    </div>
  );
}

function ReglagesRenvoiAppelScreen({
  settings,
  onChange,
}: {
  settings: ReceptionnisteSettings;
  onChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const actif = settings.transfert.renvoiAppelActif;
  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Renvoi d'appel" onBack={() => nav.pop()} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <section style={CARD}>
          <SwitchRow
            label="Renvoi d'appel"
            checked={actif}
            onChange={(renvoiAppelActif) =>
              onChange(
                applyReceptionnisteSettings({
                  ...settings,
                  transfert: { ...settings.transfert, renvoiAppelActif },
                }),
              )
            }
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Active le renvoi sur votre ligne mobile lorsque l’IA prend le relais ou hors horaires.
        </p>
      </div>
    </div>
  );
}

function CapacitesSummary(s: ReceptionnisteSettings["script"]): string {
  const n =
    (s.peutPrendreRdv ? 1 : 0) +
    (s.peutPrendreMessage ? 1 : 0) +
    (s.peutDonnerPrixIndicatif ? 1 : 0);
  return n > 0 ? `${n} activée${n > 1 ? "s" : ""}` : "Aucune";
}

function ReglagesHome({
  settings,
  onSettingsChange,
}: {
  settings: ReceptionnisteSettings;
  onSettingsChange: (next: ReceptionnisteSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const modePickRef = useRef<HTMLButtonElement>(null);
  const urgencePickRef = useRef<HTMLButtonElement>(null);
  const retentionPickRef = useRef<HTMLButtonElement>(null);
  const [modePick, setModePick] = useState<PickAnchor | null>(null);
  const [urgencePick, setUrgencePick] = useState<PickAnchor | null>(null);
  const [retentionPick, setRetentionPick] = useState<PickAnchor | null>(null);

  const open = (key: string, screen: ReactElement) => nav.push(key, screen);

  const patch = (partial: Partial<ReceptionnisteSettings>) => {
    onSettingsChange(applyReceptionnisteSettings({ ...settings, ...partial }));
  };

  const openModeMenu = () => {
    const el = modePickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setUrgencePick(null);
    setRetentionPick(null);
    setModePick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openUrgenceMenu = () => {
    const el = urgencePickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setModePick(null);
    setRetentionPick(null);
    setUrgencePick({ top: rect.top, left: rect.left, width: rect.width });
  };

  const openRetentionMenu = () => {
    const el = retentionPickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setModePick(null);
    setUrgencePick(null);
    setRetentionPick({ top: rect.top, left: rect.left, width: rect.width });
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Réglages"
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Réglages
        </ReglagesLargeTitle>

        <p style={SECTION_TITLE}>Statut</p>
        <section style={CARD}>
          <SwitchRow
            label="L'IA répond aux appels"
            checked={settings.statut.iaRepondAuxAppels}
            onChange={(iaRepondAuxAppels) =>
              patch({ statut: { ...settings.statut, iaRepondAuxAppels } })
            }
          />
          <button
            ref={modePickRef}
            type="button"
            onClick={openModeMenu}
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              gap: 12,
              width: "100%",
              minHeight: 44,
              margin: 0,
              padding: "7px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 29,
                height: 29,
                borderRadius: 7,
                background: "#ff9500",
                color: "#fff",
                flexShrink: 0,
              }}
            >
              <CircleDot size={17} strokeWidth={2.2} />
            </span>
            <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>Mode</span>
            <span
              style={{
                flex: "1 1 0",
                minWidth: 0,
                marginLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                textAlign: "right",
                fontSize: 17,
                color: "rgba(60,60,67,0.6)",
              }}
            >
              {RECEPTION_MODE_LABEL[settings.statut.mode]}
            </span>
          </button>
        </section>
        <p style={FOOTNOTE}>
          Hors horaires utilise les horaires de l&apos;Agenda.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Voix</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Voix"
            summary={RECEPTION_VOICE_LABEL[settings.voix.voiceId]}
            icon={<Mic size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "voix",
                <ReglagesVoixScreen
                  voiceId={settings.voix.voiceId}
                  onPick={(voiceId) =>
                    patch({ voix: { voiceId } })
                  }
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Script</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Message d'accueil"
            summary={textFilledSummary(settings.script.messageAccueil)}
            icon={<MessageSquareText size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "accueil",
                <TextDraftPushed
                  title="Message d'accueil"
                  footnote="Court = mieux. 1 à 2 phrases."
                  initial={settings.script.messageAccueil}
                  onCommit={(messageAccueil) =>
                    patch({ script: { ...settings.script, messageAccueil } })
                  }
                />,
              )
            }
          />
          <SettingsNavRow
            label="Ce qu'elle peut faire"
            summary={CapacitesSummary(settings.script)}
            icon={<ListChecks size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "capacites",
                <ReglagesCapacitesScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Questions à poser"
            summary={String(settings.script.questions.length)}
            icon={<Voicemail size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "questions",
                <ReglagesQuestionsScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <button
            ref={urgencePickRef}
            type="button"
            onClick={openUrgenceMenu}
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              gap: 12,
              width: "100%",
              minHeight: 44,
              margin: 0,
              padding: "7px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 29,
                height: 29,
                borderRadius: 7,
                background: "#ff3b30",
                color: "#fff",
                flexShrink: 0,
              }}
            >
              <ShieldAlert size={17} strokeWidth={2.2} />
            </span>
            <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>Urgences</span>
            <span
              style={{
                flex: "1 1 0",
                minWidth: 0,
                marginLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                textAlign: "right",
                fontSize: 17,
                color: "rgba(60,60,67,0.6)",
              }}
            >
              {RECEPTION_URGENCE_LABEL[settings.script.urgence]}
            </span>
          </button>
          <SettingsNavRow
            label="À ne jamais dire"
            summary={textFilledSummary(settings.script.neJamaisDire)}
            icon={<ShieldAlert size={17} strokeWidth={2.2} />}
            iconBg="#8e8e93"
            onPress={() =>
              open(
                "interdits",
                <TextDraftPushed
                  title="À ne jamais dire"
                  footnote="Consignes que l'IA ne doit jamais énoncer au client."
                  initial={settings.script.neJamaisDire}
                  onCommit={(neJamaisDire) =>
                    patch({ script: { ...settings.script, neJamaisDire } })
                  }
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Transfert</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Numéro de transfert"
            summary={settings.transfert.numero.trim() || "Vide"}
            icon={<PhoneForwarded size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "transfert-num",
                <ReglagesTransfertNumeroScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Renvoi d'appel"
            summary={settings.transfert.renvoiAppelActif ? "Activé" : "Désactivé"}
            icon={<PhoneForwarded size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "renvoi",
                <ReglagesRenvoiAppelScreen
                  settings={settings}
                  onChange={onSettingsChange}
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Notifications</p>
        <section style={CARD}>
          <SwitchRow
            label="Nouvel appel"
            checked={settings.notifications.nouvelAppel}
            onChange={(nouvelAppel) =>
              patch({
                notifications: { ...settings.notifications, nouvelAppel },
              })
            }
          />
          <SwitchRow
            label="Nouveau RDV"
            checked={settings.notifications.nouveauRdv}
            onChange={(nouveauRdv) =>
              patch({
                notifications: { ...settings.notifications, nouveauRdv },
              })
            }
            last
          />
        </section>
        <button
          type="button"
          onClick={() => {}}
          style={{
            display: "block",
            width: "100%",
            margin: "8px 0 0",
            padding: "12px 16px",
            border: "none",
            background: "transparent",
            color: "#007aff",
            fontSize: 17,
            textAlign: "center",
            cursor: "pointer",
          }}
        >
          Envoyer une notification test
        </button>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Enregistrement</p>
        <section style={CARD}>
          <SwitchRow
            label="Enregistrer les appels"
            checked={settings.enregistrement.actif}
            onChange={(actif) =>
              patch({
                enregistrement: { ...settings.enregistrement, actif },
              })
            }
          />
          <button
            ref={retentionPickRef}
            type="button"
            onClick={openRetentionMenu}
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              gap: 12,
              width: "100%",
              minHeight: 44,
              margin: 0,
              padding: "7px 16px",
              border: "none",
              background: "transparent",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <span
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 29,
                height: 29,
                borderRadius: 7,
                background: "#8e8e93",
                color: "#fff",
                flexShrink: 0,
              }}
            >
              <Bell size={17} strokeWidth={2.2} />
            </span>
            <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>
              Conservation
            </span>
            <span
              style={{
                flex: "1 1 0",
                minWidth: 0,
                marginLeft: 8,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                textAlign: "right",
                fontSize: 17,
                color: "rgba(60,60,67,0.6)",
              }}
            >
              {RECEPTION_RETENTION_LABEL[settings.enregistrement.conservationJours]}
            </span>
          </button>
        </section>
        <p style={FOOTNOTE}>
          Le client est prévenu que l&apos;appel est enregistré.
        </p>
      </div>

      {modePick ? (
        <ReglagesValuePickMenu
          anchor={modePick}
          options={(
            Object.entries(RECEPTION_MODE_LABEL) as [ReceptionMode, string][]
          ).map(([id, label]) => ({ id, label }))}
          onPick={(id) =>
            patch({
              statut: {
                ...settings.statut,
                mode: id as ReceptionMode,
              },
            })
          }
          onClose={() => setModePick(null)}
        />
      ) : null}
      {urgencePick ? (
        <ReglagesValuePickMenu
          anchor={urgencePick}
          options={(
            Object.entries(RECEPTION_URGENCE_LABEL) as [
              ReceptionUrgenceAction,
              string,
            ][]
          ).map(([id, label]) => ({ id, label }))}
          onPick={(id) =>
            patch({
              script: {
                ...settings.script,
                urgence: id as ReceptionUrgenceAction,
              },
            })
          }
          onClose={() => setUrgencePick(null)}
        />
      ) : null}
      {retentionPick ? (
        <ReglagesValuePickMenu
          anchor={retentionPick}
          options={(
            [30, 90, 365] as ReceptionRetentionDays[]
          ).map((id) => ({
            id: String(id),
            label: RECEPTION_RETENTION_LABEL[id],
          }))}
          onPick={(id) =>
            patch({
              enregistrement: {
                ...settings.enregistrement,
                conservationJours: Number(id) as ReceptionRetentionDays,
              },
            })
          }
          onClose={() => setRetentionPick(null)}
        />
      ) : null}
    </div>
  );
}

export function ReglagesReceptionniste() {
  const [settings, setSettings] = useState(() => readReceptionnisteSettings());
  return (
    <ReglagesInternalNavHost>
      <ReglagesHome settings={settings} onSettingsChange={setSettings} />
    </ReglagesInternalNavHost>
  );
}

export default ReglagesReceptionniste;