import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Camera,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  Users,
} from "lucide-react";
import {
  applyChantierReglages,
  cloneChantierReglages,
  defaultMemberPrefs,
  DEFAULT_CHANTIER_REGLAGES,
  GARANTIE_NOTIFY_LABEL,
  MEMBER_ROLE_LABEL,
  newChecklistItemId,
  newStatutId,
  PHOTO_QUALITY_LABEL,
  STATUS_COLOR_PRESETS,
  useChantierReglages,
  type ChantierMemberRole,
  type ChantierReglages,
  type ChantierStatusItem,
  type ChecklistItem,
  type GarantieNotify,
  type PhotoQuality,
} from "./store/chantierReglages";
import {
  memberFullName,
  memberInitials,
  useTeam,
  type TeamMember,
} from "./store/team";
import { motionPopoverPhase, motionTransitionStandard } from "./lib/motion";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SettingsNavRow,
  SwitchRow,
  useReglagesScroll,
  ValidationErrors,
} from "./components/Facturation/ReglageChamp";
import {
  ReglagesInternalNavHost,
  ReglagesPushNav,
  useReglagesNav,
} from "./components/Facturation/ReglagesInternalNav";

type PickAnchor = { top: number; left: number; width: number };

const SWIPE_DELETE_W = 76;
const SAVE_ERROR = "Enregistrement impossible, réessaie.";

type ConfirmChantierReglagesSave = (
  next: ChantierReglages,
) => Promise<boolean>;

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
          maxHeight: "min(320px, 50vh)",
          overflowY: "auto",
          borderRadius: 14,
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

function MenuNavRow({
  label,
  summary,
  icon,
  iconBg,
  rowRef,
  onPress,
  last,
}: {
  label: string;
  summary: string;
  icon?: ReactElement;
  iconBg?: string;
  rowRef: RefObject<HTMLButtonElement | null>;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <button
      ref={rowRef}
      type="button"
      onClick={onPress}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        minHeight: 44,
        margin: 0,
        padding: icon ? "7px 16px" : "11px 16px",
        border: "none",
        background: "transparent",
        textAlign: "left",
        cursor: "pointer",
      }}
    >
      {icon ? (
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 29,
            height: 29,
            borderRadius: 7,
            background: iconBg,
            color: "#fff",
            flexShrink: 0,
          }}
        >
          {icon}
        </span>
      ) : null}
      <span style={{ flexShrink: 0, fontSize: 17, color: "#000" }}>{label}</span>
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
        {summary}
      </span>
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

function SwipeToDeleteRow({
  children,
  onDelete,
  last,
}: {
  children: React.ReactNode;
  onDelete: () => void;
  last?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const start = useRef<{ x: number; open: boolean } | null>(null);

  const onTouchStart = (e: ReactTouchEvent) => {
    const x = e.touches[0]?.clientX ?? 0;
    start.current = { x, open: offset < -SWIPE_DELETE_W / 2 };
  };

  const onTouchMove = (e: ReactTouchEvent) => {
    if (!start.current) return;
    const x = e.touches[0]?.clientX ?? 0;
    const dx = x - start.current.x;
    const base = start.current.open ? -SWIPE_DELETE_W : 0;
    const next = Math.min(0, Math.max(-SWIPE_DELETE_W, base + dx));
    setOffset(next);
  };

  const onTouchEnd = () => {
    start.current = null;
    setOffset((o) => (o < -SWIPE_DELETE_W / 2 ? -SWIPE_DELETE_W : 0));
  };

  return (
    <div
      style={{ position: "relative", overflow: "hidden" }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      <button
        type="button"
        aria-label="Supprimer"
        onClick={onDelete}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          width: SWIPE_DELETE_W,
          margin: 0,
          border: "none",
          background: "#ff3b30",
          color: "#fff",
          fontSize: 15,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        Suppr.
      </button>
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "11px 16px",
          background: "#fff",
          transform: `translateX(${offset}px)`,
          transition: start.current ? "none" : "transform 0.2s ease",
        }}
      >
        {children}
      </div>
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
            pointerEvents: "none",
          }}
        />
      ) : null}
    </div>
  );
}

function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const j = index + dir;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  const tmp = next[index]!;
  next[index] = next[j]!;
  next[j] = tmp;
  return next;
}

function StatusDot({ color, name }: { color: string; name: string }) {
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}
    >
      <span
        aria-hidden
        style={{
          width: 12,
          height: 12,
          borderRadius: "50%",
          background: color,
          flexShrink: 0,
          boxShadow: "inset 0 0 0 0.5px rgba(0,0,0,0.12)",
        }}
      />
      <span
        style={{
          fontSize: 17,
          color: "#000",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {name || "Sans nom"}
      </span>
    </span>
  );
}

function ReglagesStatutsScreen({
  settings,
  onConfirmSave,
}: {
  settings: ChantierReglages;
  onConfirmSave: ConfirmChantierReglagesSave;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [statuts, setStatuts] = useState<ChantierStatusItem[]>(() =>
    settings.suivi.statuts.map((s) => ({ ...s })),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [colorPick, setColorPick] = useState<{
    anchor: PickAnchor;
    id: string;
  } | null>(null);

  const save = () => {
    void (async () => {
      setSaveError(null);
      const filtered = statuts.filter((s) => s.name.trim());
      const ok = await onConfirmSave({
        ...settings,
        suivi: {
          ...settings.suivi,
          statuts: filtered.length ? filtered : statuts,
        },
      });
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return;
      }
      nav.pop();
    })();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Statuts" onBack={() => nav.pop()} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={saveError ? [saveError] : []} />
        <section style={CARD}>
          {statuts.map((s, index) => (
            <SwipeToDeleteRow
              key={s.id}
              last={index === statuts.length - 1}
              onDelete={() => setStatuts(statuts.filter((x) => x.id !== s.id))}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                    <button
                      type="button"
                      aria-label="Monter"
                      disabled={index === 0}
                      onClick={() => setStatuts(moveItem(statuts, index, -1))}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        opacity: index === 0 ? 0.3 : 1,
                        cursor: index === 0 ? "default" : "pointer",
                      }}
                    >
                      <ChevronUp size={18} color="#8e8e93" />
                    </button>
                    <button
                      type="button"
                      aria-label="Descendre"
                      disabled={index === statuts.length - 1}
                      onClick={() => setStatuts(moveItem(statuts, index, 1))}
                      style={{
                        border: "none",
                        background: "transparent",
                        padding: 0,
                        opacity: index === statuts.length - 1 ? 0.3 : 1,
                        cursor: index === statuts.length - 1 ? "default" : "pointer",
                      }}
                    >
                      <ChevronDown size={18} color="#8e8e93" />
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={`Couleur pour ${s.name}`}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setColorPick({
                        id: s.id,
                        anchor: { top: rect.top, left: rect.left, width: rect.width },
                      });
                    }}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 10,
                      flex: 1,
                      minWidth: 0,
                      margin: 0,
                      padding: 0,
                      border: "none",
                      background: "transparent",
                      textAlign: "left",
                      cursor: "pointer",
                    }}
                  >
                    <StatusDot color={s.color} name={s.name} />
                  </button>
                </div>
                <input
                  type="text"
                  value={s.name}
                  onChange={(e) => {
                    setStatuts(
                      statuts.map((x) =>
                        x.id === s.id ? { ...x, name: e.target.value } : x,
                      ),
                    );
                  }}
                  style={{
                    width: "100%",
                    margin: 0,
                    padding: "8px 12px",
                    border: "none",
                    borderRadius: 8,
                    background: "rgba(120, 120, 128, 0.12)",
                    fontSize: 17,
                  }}
                  placeholder="Nom du statut"
                />
              </div>
            </SwipeToDeleteRow>
          ))}
        </section>
        <button
          type="button"
          onClick={() =>
            setStatuts([
              ...statuts,
              {
                id: newStatutId(),
                name: "Nouveau statut",
                color: STATUS_COLOR_PRESETS[statuts.length % STATUS_COLOR_PRESETS.length]!,
              },
            ])
          }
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
          Ajouter un statut
        </button>
      </div>
      {colorPick ? (
        <ReglagesValuePickMenu
          anchor={colorPick.anchor}
          options={STATUS_COLOR_PRESETS.map((c) => ({
            id: c,
            label: `●  ${c}`,
          }))}
          onPick={(color) => {
            setStatuts(
              statuts.map((x) => (x.id === colorPick.id ? { ...x, color } : x)),
            );
            setColorPick(null);
          }}
          onClose={() => setColorPick(null)}
        />
      ) : null}
    </div>
  );
}

function ReglagesMembresScreen({
  settings,
  members,
  onOpenMember,
  onConfirmSave,
}: {
  settings: ChantierReglages;
  members: TeamMember[];
  onOpenMember: (member: TeamMember) => void;
  onConfirmSave: ConfirmChantierReglagesSave;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = () => {
    void (async () => {
      setSaveError(null);
      const ok = await onConfirmSave(settings);
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return;
      }
      nav.pop();
    })();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Membres" onBack={() => nav.pop()} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={saveError ? [saveError] : []} />
        <section style={CARD}>
          {members.length === 0 ? (
            <p style={{ margin: 0, padding: "12px 16px", color: "#8e8e93", fontSize: 15 }}>
              Aucun membre dans l&apos;équipe.
            </p>
          ) : (
            members.map((m, index) => {
              const prefs =
                settings.equipe.membres[m.id] ??
                defaultMemberPrefs(m.role, m.hourlyRate);
              return (
                <SettingsNavRow
                  key={m.id}
                  label={memberFullName(m)}
                  summary={MEMBER_ROLE_LABEL[prefs.role]}
                  icon={
                    <span style={{ fontSize: 13, fontWeight: 600 }}>
                      {memberInitials(m)}
                    </span>
                  }
                  iconBg={m.color}
                  onPress={() => onOpenMember(m)}
                  last={index === members.length - 1}
                />
              );
            })
          )}
        </section>
        <p style={FOOTNOTE}>
          Liste issue de l&apos;équipe. Le rôle chantier et le taux horaire sont enregistrés ici.
        </p>
      </div>
    </div>
  );
}

function ReglagesMembreScreen({
  settings,
  onConfirmSave,
  member,
}: {
  settings: ChantierReglages;
  onConfirmSave: ConfirmChantierReglagesSave;
  member: TeamMember;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const initial =
    settings.equipe.membres[member.id] ??
    defaultMemberPrefs(member.role, member.hourlyRate);
  const [role, setRole] = useState<ChantierMemberRole>(initial.role);
  const [hourlyRate, setHourlyRate] = useState(initial.hourlyRate);
  const roleRef = useRef<HTMLButtonElement>(null);
  const [pick, setPick] = useState<PickAnchor | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = () => {
    void (async () => {
      setSaveError(null);
      const ok = await onConfirmSave({
        ...settings,
        equipe: {
          membres: {
            ...settings.equipe.membres,
            [member.id]: { role, hourlyRate: hourlyRate.trim() },
          },
        },
      });
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return;
      }
      nav.pop();
    })();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title={memberFullName(member)} onBack={() => nav.pop()} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={saveError ? [saveError] : []} />
        <section style={CARD}>
          <MenuNavRow
            rowRef={roleRef}
            label="Rôle"
            summary={MEMBER_ROLE_LABEL[role]}
            onPress={() => {
              const el = roleRef.current;
              if (!el) return;
              const rect = el.getBoundingClientRect();
              setPick({ top: rect.top, left: rect.left, width: rect.width });
            }}
          />
          <ReglageChamp
            label="Taux horaire"
            value={hourlyRate}
            editing
            onChange={setHourlyRate}
            inputMode="numeric"
            placeholder="€ / h"
            last
          />
        </section>
      </div>
      {pick ? (
        <ReglagesValuePickMenu
          anchor={pick}
          options={(Object.keys(MEMBER_ROLE_LABEL) as ChantierMemberRole[]).map((id) => ({
            id,
            label: MEMBER_ROLE_LABEL[id],
          }))}
          onPick={(id) => {
            setRole(id as ChantierMemberRole);
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      ) : null}
    </div>
  );
}

function ReglagesRapportContenuScreen({
  settings,
  onConfirmSave,
}: {
  settings: ChantierReglages;
  onConfirmSave: ConfirmChantierReglagesSave;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [contenu, setContenu] = useState(() => ({
    ...settings.finChantier.rapportContenu,
  }));
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = () => {
    void (async () => {
      setSaveError(null);
      const ok = await onConfirmSave({
        ...settings,
        finChantier: { ...settings.finChantier, rapportContenu: contenu },
      });
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return;
      }
      nav.pop();
    })();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Contenu du rapport" onBack={() => nav.pop()} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={saveError ? [saveError] : []} />
        <section style={CARD}>
          <SwitchRow
            label="Photos"
            checked={contenu.photos}
            onChange={(photos) => setContenu({ ...contenu, photos })}
          />
          <SwitchRow
            label="Heures"
            checked={contenu.heures}
            onChange={(heures) => setContenu({ ...contenu, heures })}
          />
          <SwitchRow
            label="Notes"
            checked={contenu.notes}
            onChange={(notes) => setContenu({ ...contenu, notes })}
            last
          />
        </section>
      </div>
    </div>
  );
}

function ReglagesChecklistScreen({
  settings,
  onConfirmSave,
}: {
  settings: ChantierReglages;
  onConfirmSave: ConfirmChantierReglagesSave;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [items, setItems] = useState<ChecklistItem[]>(() =>
    settings.finChantier.checklist.map((c) => ({ ...c })),
  );
  const [draft, setDraft] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);

  const save = () => {
    void (async () => {
      setSaveError(null);
      const ok = await onConfirmSave({
        ...settings,
        finChantier: {
          ...settings.finChantier,
          checklist: items.filter((i) => i.label.trim()),
        },
      });
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return;
      }
      nav.pop();
    })();
  };

  return (
    <div style={SHELL}>
      <ReglagesPushNav title="Checklist par défaut" onBack={() => nav.pop()} onOk={save} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <ValidationErrors messages={saveError ? [saveError] : []} />
        <section style={CARD}>
          {items.map((item, index) => (
            <SwipeToDeleteRow
              key={item.id}
              last={index === items.length - 1}
              onDelete={() => setItems(items.filter((x) => x.id !== item.id))}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <button
                    type="button"
                    aria-label="Monter"
                    disabled={index === 0}
                    onClick={() => setItems(moveItem(items, index, -1))}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      opacity: index === 0 ? 0.3 : 1,
                    }}
                  >
                    <ChevronUp size={18} color="#8e8e93" />
                  </button>
                  <button
                    type="button"
                    aria-label="Descendre"
                    disabled={index === items.length - 1}
                    onClick={() => setItems(moveItem(items, index, 1))}
                    style={{
                      border: "none",
                      background: "transparent",
                      padding: 0,
                      opacity: index === items.length - 1 ? 0.3 : 1,
                    }}
                  >
                    <ChevronDown size={18} color="#8e8e93" />
                  </button>
                </div>
                <input
                  type="text"
                  value={item.label}
                  onChange={(e) =>
                    setItems(
                      items.map((x) =>
                        x.id === item.id ? { ...x, label: e.target.value } : x,
                      ),
                    )
                  }
                  style={{
                    flex: 1,
                    margin: 0,
                    padding: "8px 12px",
                    border: "none",
                    borderRadius: 8,
                    background: "rgba(120, 120, 128, 0.12)",
                    fontSize: 17,
                  }}
                />
              </div>
            </SwipeToDeleteRow>
          ))}
        </section>
        <section style={{ ...CARD, marginTop: 16 }}>
          <ReglageChamp
            label="Nouvel item"
            value={draft}
            editing
            onChange={setDraft}
            last
          />
        </section>
        <button
          type="button"
          onClick={() => {
            const t = draft.trim();
            if (!t) return;
            setItems([...items, { id: newChecklistItemId(), label: t }]);
            setDraft("");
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
      </div>
    </div>
  );
}

function ReglagesHome({
  settings,
  onSettingsChange,
  onCancel,
  onSave,
  onConfirmSave,
  saveError,
}: {
  settings: ChantierReglages;
  onSettingsChange: (next: ChantierReglages) => void;
  onCancel: () => void;
  onSave: () => void;
  onConfirmSave: ConfirmChantierReglagesSave;
  saveError: string | null;
}) {
  const nav = useReglagesNav();
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { members } = useTeam();
  const [pick, setPick] = useState<{
    anchor: PickAnchor;
    kind: "qualite" | "garantie";
  } | null>(null);
  const qualiteRef = useRef<HTMLButtonElement>(null);
  const garantieRef = useRef<HTMLButtonElement>(null);

  const patch = useCallback(
    (partial: Partial<ChantierReglages> | ChantierReglages) => {
      onSettingsChange({ ...settings, ...partial } as ChantierReglages);
    },
    [onSettingsChange, settings],
  );

  const open = (key: string, screen: ReactElement) => nav.push(key, screen);

  const openMember = (member: TeamMember) => {
    open(
      `membre-${member.id}`,
      <ReglagesMembreScreen
        settings={settings}
        onConfirmSave={onConfirmSave}
        member={member}
      />,
    );
  };

  const openPick = (
    ref: RefObject<HTMLButtonElement | null>,
    kind: NonNullable<typeof pick>["kind"],
  ) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPick({ anchor: { top: rect.top, left: rect.left, width: rect.width }, kind });
  };

  const pickOptions = (): { id: string; label: string }[] => {
    if (!pick) return [];
    if (pick.kind === "qualite") {
      return (Object.keys(PHOTO_QUALITY_LABEL) as PhotoQuality[]).map((id) => ({
        id,
        label: PHOTO_QUALITY_LABEL[id],
      }));
    }
    return (Object.keys(GARANTIE_NOTIFY_LABEL) as GarantieNotify[]).map((id) => ({
      id,
      label: GARANTIE_NOTIFY_LABEL[id],
    }));
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Réglages"
        scrollProgress={scrollProgress}
        editing
        showEditControls
        onEdit={() => {}}
        onCancel={onCancel}
        onSave={onSave}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Réglages
        </ReglagesLargeTitle>
        <ValidationErrors messages={saveError ? [saveError] : []} />

        <p style={SECTION_TITLE}>Suivi</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Statuts"
            summary={String(settings.suivi.statuts.length)}
            icon={<ClipboardList size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "statuts",
                <ReglagesStatutsScreen
                  settings={settings}
                  onConfirmSave={onConfirmSave}
                />,
              )
            }
          />
          <SwitchRow
            label="Pointage des heures"
            checked={settings.suivi.pointageHeures}
            onChange={(pointageHeures) =>
              patch({ suivi: { ...settings.suivi, pointageHeures } })
            }
            last
          />
        </section>
        <p style={FOOTNOTE}>Permet de noter le temps passé par chantier.</p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Équipe</p>
        <section style={CARD}>
          <SettingsNavRow
            label="Membres"
            summary={String(members.length)}
            icon={<Users size={17} strokeWidth={2.2} />}
            iconBg="#5856d6"
            onPress={() =>
              open(
                "membres",
                <ReglagesMembresScreen
                  settings={settings}
                  members={members}
                  onOpenMember={openMember}
                  onConfirmSave={onConfirmSave}
                />,
              )
            }
            last
          />
        </section>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Photos</p>
        <section style={CARD}>
          <SwitchRow
            label="Photos avant/après obligatoires"
            checked={settings.photos.avantApresObligatoires}
            onChange={(avantApresObligatoires) =>
              patch({ photos: { ...settings.photos, avantApresObligatoires } })
            }
          />
          <MenuNavRow
            rowRef={qualiteRef}
            label="Qualité"
            summary={PHOTO_QUALITY_LABEL[settings.photos.qualite]}
            icon={<Camera size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() => openPick(qualiteRef, "qualite")}
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Un chantier ne peut pas passer en Terminé sans photos.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Fin de chantier</p>
        <section style={CARD}>
          <SwitchRow
            label="Rapport au client"
            checked={settings.finChantier.rapportClient}
            onChange={(rapportClient) =>
              patch({
                finChantier: { ...settings.finChantier, rapportClient },
              })
            }
          />
          <SettingsNavRow
            label="Contenu du rapport"
            summary={
              [
                settings.finChantier.rapportContenu.photos && "Photos",
                settings.finChantier.rapportContenu.heures && "Heures",
                settings.finChantier.rapportContenu.notes && "Notes",
              ]
                .filter(Boolean)
                .join(", ") || "—"
            }
            icon={<FileText size={17} strokeWidth={2.2} />}
            iconBg="#34c759"
            onPress={() =>
              open(
                "rapport",
                <ReglagesRapportContenuScreen
                  settings={settings}
                  onConfirmSave={onConfirmSave}
                />,
              )
            }
          />
          <SettingsNavRow
            label="Checklist par défaut"
            summary={String(settings.finChantier.checklist.length)}
            icon={<ClipboardList size={17} strokeWidth={2.2} />}
            iconBg="#007aff"
            onPress={() =>
              open(
                "checklist",
                <ReglagesChecklistScreen
                  settings={settings}
                  onConfirmSave={onConfirmSave}
                />,
              )
            }
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Aucun envoi pour l&apos;instant, activé à la mise en ligne.
        </p>

        <p style={{ ...SECTION_TITLE, marginTop: 24 }}>Garanties</p>
        <section style={CARD}>
          <SwitchRow
            label="Rappel parfait achèvement (1 an)"
            checked={settings.garanties.rappelParfaitAchevement}
            onChange={(rappelParfaitAchevement) =>
              patch({
                garanties: { ...settings.garanties, rappelParfaitAchevement },
              })
            }
          />
          <SwitchRow
            label="Rappel garantie décennale (10 ans)"
            checked={settings.garanties.rappelGarantieDecennale}
            onChange={(rappelGarantieDecennale) =>
              patch({
                garanties: { ...settings.garanties, rappelGarantieDecennale },
              })
            }
          />
          <MenuNavRow
            rowRef={garantieRef}
            label="Me prévenir"
            summary={GARANTIE_NOTIFY_LABEL[settings.garanties.mePrevenir]}
            icon={<Bell size={17} strokeWidth={2.2} />}
            iconBg="#ff9500"
            onPress={() => openPick(garantieRef, "garantie")}
            last
          />
        </section>
      </div>

      {pick ? (
        <ReglagesValuePickMenu
          anchor={pick.anchor}
          options={pickOptions()}
          onPick={(id) => {
            if (pick.kind === "qualite") {
              patch({
                photos: {
                  ...settings.photos,
                  qualite: id as PhotoQuality,
                },
              });
            } else {
              patch({
                garanties: {
                  ...settings.garanties,
                  mePrevenir: id as GarantieNotify,
                },
              });
            }
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      ) : null}
    </div>
  );
}

export function ReglagesChantier() {
  const { reglages, ready, save } = useChantierReglages();
  const { members } = useTeam();
  const [settings, setSettings] = useState(() =>
    cloneChantierReglages(DEFAULT_CHANTIER_REGLAGES),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!ready) return;
    setSettings(cloneChantierReglages(reglages));
    setSaveError(null);
  }, [ready, reglages]);

  const handleCancel = useCallback(() => {
    setSettings(cloneChantierReglages(reglages));
    setSaveError(null);
  }, [reglages]);

  const confirmSave = useCallback(
    async (next: ChantierReglages): Promise<boolean> => {
      if (saving) return false;
      setSaving(true);
      setSaveError(null);
      const applied = applyChantierReglages(next);
      setSettings(applied);
      const ok = await save(
        applied,
        new Set(members.map((member) => member.id)),
      );
      setSaving(false);
      if (!ok) {
        setSaveError(SAVE_ERROR);
        return false;
      }
      return true;
    },
    [members, save, saving],
  );

  const handleSave = useCallback(() => {
    void confirmSave(settings);
  }, [confirmSave, settings]);

  return (
    <ReglagesInternalNavHost>
      <ReglagesHome
        settings={settings}
        /* AD-85 · brouillon seulement : avant, chaque interrupteur écrivait déjà dans le store,
           donc « Annuler » ne restaurait rien. Le store n'est écrit qu'au OK (confirmSave). */
        onSettingsChange={(next) => setSettings(applyChantierReglages(next, false))}
        onCancel={handleCancel}
        onSave={handleSave}
        onConfirmSave={confirmSave}
        saveError={saveError}
      />
    </ReglagesInternalNavHost>
  );
}

export default ReglagesChantier;