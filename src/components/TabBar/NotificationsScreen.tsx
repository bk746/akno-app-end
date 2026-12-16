/* AD-104b · Compte › Notifications : un seul écran pour tous les forfaits (le forfait Lite ne peut pas ouvrir
   les réglages de la Réceptionniste, où vivaient ces interrupteurs). Mêmes composants et styles que Réglages Réceptionniste.
   Préférences stockées au même endroit qu'avant : artisans.reception_config.ui.notifications (absente = activée). */
import { useEffect, useRef, useState } from "react";
import "../../ReglagesReceptionniste.css";
import {
  CARD,
  FOOTNOTE,
  IoSSwitch,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SEP,
  SHELL,
  useReglagesScroll,
} from "../Facturation/ReglageChamp";
import { enablePush, nativePushAlreadyOn, pushDeviceState, sendTestPush } from "../../lib/push";
import { useReceptionLocked } from "../../lib/receptionLock";
import { supabase } from "../../lib/supabase";
import { withArtisanWriteLock } from "../../lib/syncedSave";
import { getCachedReception, loadReception, setCachedReception, type ReceptionUiMeta } from "../../store/reception";
import { pendingReceptionSettings, receptionSavesBusy, scheduleReceptionSettingsSave } from "../../store/receptionSave";
import type { ReceptionnisteSettings } from "../../store/receptionniste";

type NotifKey = keyof ReceptionnisteSettings["notifications"];
type NotifPrefs = ReceptionnisteSettings["notifications"];

const GROUPS: { title: string; rows: { key: NotifKey; label: string }[]; receptionOnly?: boolean; footnote?: string }[] = [
  {
    title: "Réceptionniste",
    receptionOnly: true,
    rows: [
      { key: "nouvelAppel", label: "Appels et messages vocaux" },
      { key: "nouveauRdv", label: "Rendez-vous" },
    ],
  },
  {
    title: "Rendez-vous",
    rows: [{ key: "nouveauRdv", label: "Nouveaux rendez-vous" }],
  },
  {
    title: "Devis et factures",
    rows: [
      { key: "devisFactures", label: "Devis et factures" },
      { key: "relances", label: "Relances" },
      { key: "demandes", label: "Nouvelles demandes" },
    ],
    footnote: "Devis signé, accepté, refusé ou répondu par le client, devis à valider, facture payée, relances d'impayés et demandes reçues depuis ton site.",
  },
];

function SwitchRow({ label, checked, onChange, last }: { label: string; checked: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  return (
    <div className="reception-reglages__row reception-reglages__switch-row">
      <span className="reception-reglages__row-label">{label}</span>
      <span className="reception-reglages__row-switch">
        <IoSSwitch checked={checked} onChange={onChange} ariaLabel={label} />
      </span>
      {!last ? <span aria-hidden style={SEP} /> : null}
    </div>
  );
}

/** Écrit seulement ui.notifications dans artisans.reception_config (le reste du blob est relu puis conservé). */
async function savePrefs(next: NotifPrefs): Promise<string | null> {
  // Une écriture des réglages Réceptionniste est en attente : on passe par elle pour ne pas l'écraser.
  const pending = pendingReceptionSettings();
  if (pending && receptionSavesBusy()) {
    scheduleReceptionSettingsSave({ ...pending, notifications: { ...pending.notifications, ...next } });
    return null;
  }
  return withArtisanWriteLock(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    if (!userId) return "Session expirée. Reconnecte-toi.";
    const { data, error } = await supabase.from("artisans").select("reception_config").eq("id", userId).maybeSingle();
    if (error) return error.message;
    const raw = (data as { reception_config?: unknown } | null)?.reception_config;
    const rc = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
    const ui = rc.ui && typeof rc.ui === "object" && !Array.isArray(rc.ui) ? { ...(rc.ui as Record<string, unknown>) } : {};
    const prev = ui.notifications && typeof ui.notifications === "object" ? (ui.notifications as Record<string, unknown>) : {};
    ui.notifications = { ...prev, ...next };
    rc.ui = ui;
    const res = await supabase.from("artisans").update({ reception_config: rc }).eq("id", userId);
    if (res.error) return res.error.message;
    const cached = getCachedReception();
    if (cached) setCachedReception({ ...cached, ui: { ...cached.ui, notifications: ui.notifications as ReceptionUiMeta["notifications"] } });
    return null;
  });
}

export function NotificationsScreen() {
  const receptionLocked = useReceptionLocked();
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const [prefs, setPrefs] = useState<NotifPrefs>(() => {
    const cached = pendingReceptionSettings() ?? null;
    const fromCache = cached?.notifications ?? getCachedReception()?.ui.notifications;
    return { nouvelAppel: true, nouveauRdv: true, ...(fromCache ?? {}) };
  });
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  // AD-51 · un interrupteur n'est « activé » que si la préférence est on ET que cet appareil reçoit vraiment les notifications.
  const [pushOnDevice, setPushOnDevice] = useState<boolean | null>(() => (nativePushAlreadyOn() ? true : null));
  const [busy, setBusy] = useState(false);
  const [activating, setActivating] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    let alive = true;
    void pushDeviceState().then((s) => {
      if (alive) setPushOnDevice(s.subscribed);
    });
    void loadReception().then((data) => {
      if (!alive || !data || receptionSavesBusy()) return;
      const n = data.ui.notifications;
      if (n && typeof n === "object") setPrefs((p) => ({ ...p, ...n }));
    });
    return () => {
      alive = false;
    };
  }, []);

  const commit = (next: NotifPrefs) => {
    setPrefs(next);
    void savePrefs(next).then((err) => {
      if (err) setMsg({ text: "Réglage pas encore enregistré. Vérifie ta connexion et réessaie.", error: true });
    });
  };

  const toggle = (key: NotifKey, next: boolean) => {
    if (busy || activating) return;
    setMsg(null);
    if (!next) {
      commit({ ...prefsRef.current, [key]: false });
      return;
    }
    void (async () => {
      setActivating(true);
      try {
        if (!pushOnDevice && !nativePushAlreadyOn()) {
          const res = await enablePush();
          if (!res.ok) {
            setMsg({ text: res.error || "Activation impossible.", error: true });
            return;
          }
          setPushOnDevice(true);
        }
        commit({ ...prefsRef.current, [key]: true });
      } catch {
        setMsg({ text: "Activation impossible.", error: true });
      } finally {
        setActivating(false);
      }
    })();
  };

  const testPush = () => {
    if (busy || activating) return;
    setMsg(null);
    if (!pushOnDevice && !nativePushAlreadyOn()) {
      setMsg({ text: "Active d'abord une notification ci-dessus sur cet appareil.", error: true });
      return;
    }
    setBusy(true);
    void sendTestPush()
      .then((r) => {
        setMsg(r.ok ? { text: "Notification envoyée : elle arrive dans quelques secondes." } : { text: r.error || "Échec de l'envoi.", error: true });
      })
      .catch(() => {
        setMsg({ text: "Échec de l'envoi.", error: true });
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const groups = GROUPS.filter((g) => (g.receptionOnly ? !receptionLocked : g.title !== "Rendez-vous" || receptionLocked));

  return (
    <div className="reception-reglages reception-reglages--root" style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Notifications"
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={() => {}}
        onSave={() => {}}
      />
      <div ref={scrollRef} className="reception-reglages__scroll" style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>Notifications</ReglagesLargeTitle>

        {groups.map((g, gi) => (
          <div key={g.title}>
            <p style={gi === 0 ? SECTION_TITLE : { ...SECTION_TITLE, marginTop: 24 }}>{g.title}</p>
            <section className="reception-reglages__card" style={CARD}>
              {g.rows.map((row, i) => (
                <SwitchRow
                  key={row.key}
                  label={row.label}
                  checked={prefs[row.key] !== false && pushOnDevice === true}
                  onChange={(v) => toggle(row.key, v)}
                  last={i === g.rows.length - 1}
                />
              ))}
            </section>
            {g.footnote ? <p style={FOOTNOTE}>{g.footnote}</p> : null}
          </div>
        ))}

        {msg ? (
          <p style={msg.error ? { ...FOOTNOTE, color: "#ff3b30", marginTop: 16 } : { ...FOOTNOTE, marginTop: 16 }} role={msg.error ? "alert" : "status"}>
            {msg.text}
          </p>
        ) : null}
        <button
          type="button"
          onClick={testPush}
          disabled={busy}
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
          {busy ? "Envoi…" : "Envoyer une notification test"}
        </button>
      </div>
    </div>
  );
}
