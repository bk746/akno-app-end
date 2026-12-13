/* AD-51 · Données du compte : export RGPD (JSON) et suppression confirmée en tapant SUPPRIMER. */
import { useState } from "react";
import { api } from "../../lib/accountApi";
import { signOutAndCleanup } from "../../lib/sessionCleanup";
import { fmtDate } from "../../lib/intlCache";

export const DELETE_WORD = "SUPPRIMER";
export const deleteWordOk = (typed: string) => typed.trim().toUpperCase() === DELETE_WORD;

export function exportFileName(now = new Date()): string {
  const d = fmtDate(now, "fr-CA", { timeZone: "Europe/Paris" }); // AAAA-MM-JJ
  return `akno-mes-donnees-${d}.json`;
}

/** Télécharge l'export JSON. Renvoie un message d'erreur ou null. */
export async function exportMyData(): Promise<string | null> {
  const r = await api("/api/account", { action: "export_data" });
  if (!r.ok || !r.export) return r.error || "Export impossible pour le moment. Réessaie.";
  const blob = new Blob([JSON.stringify(r.export, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = exportFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return null;
}

export function DeleteAccountScreen() {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = deleteWordOk(typed);

  const run = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setErr(null);
    const r = await api("/api/account", { action: "delete_account", confirm: DELETE_WORD });
    if (!r.ok) {
      setBusy(false);
      setErr(r.error || "La suppression a échoué. Réessaie ou écris au support.");
      return;
    }
    await signOutAndCleanup({ reload: true });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <div className="account-page__group">
        <section className="account-page__card" aria-label="Ce qui sera supprimé" style={{ padding: "12px 16px", fontSize: 15, lineHeight: 1.4, color: "#000" }}>
          <p style={{ margin: 0 }}>
            Ton abonnement est résilié tout de suite, ton numéro de réceptionniste est libéré, et tes clients, appels,
            enregistrements, rendez-vous, chantiers, photos, documents et réglages sont effacés.
          </p>
          <p style={{ margin: "10px 0 0" }}>
            Les factures émises et les devis signés sont conservés 10 ans, comme l&apos;exige la loi (art. L123-22 du Code de
            commerce). Ils ne sont plus accessibles : ton compte est fermé et anonymisé.
          </p>
        </section>
        <p className="account-page__footnote">Pense à exporter tes données avant. Cette action est définitive.</p>
      </div>

      <div className="account-page__group">
        <section className="account-page__card" aria-label="Confirmation">
          <label style={{ display: "flex", alignItems: "center", minHeight: 44, padding: "0 16px" }}>
            <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
              Tape {DELETE_WORD} pour confirmer
            </span>
            <input
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={`Tape ${DELETE_WORD}`}
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              disabled={busy}
              style={{ flex: 1, minWidth: 0, margin: 0, padding: 0, border: "none", background: "transparent", color: "#000", fontSize: 17, outline: "none" }}
            />
          </label>
        </section>
        <p className="account-page__footnote">Tape {DELETE_WORD} en majuscules pour activer le bouton.</p>
      </div>

      <div className="account-page__group">
        <section className="account-page__card account-page__card--solo" aria-label="Supprimer">
          <button
            type="button"
            className="account-page__logout"
            onClick={() => void run()}
            disabled={!ok || busy}
            style={!ok || busy ? { opacity: 0.4 } : undefined}
          >
            {busy ? "Suppression…" : "Supprimer définitivement mon compte"}
          </button>
        </section>
        {err ? (
          <p className="account-page__footnote" role="alert" style={{ color: "#ff3b30" }}>
            {err}
          </p>
        ) : null}
      </div>
    </div>
  );
}
