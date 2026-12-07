import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";
import { SwitchRow } from "../Facturation/ReglageChamp";
import {
  bioAvailable,
  disableBio,
  enableBio,
  getLock,
} from "../../lib/lock";
import { supabase } from "../../lib/supabase";

function SettingsRow({
  label,
  onClick,
}: {
  label: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="account-page__row" onClick={onClick}>
      <span className="account-page__row-label">{label}</span>
      <ChevronRight
        className="account-page__chevron"
        size={14}
        strokeWidth={2.4}
        aria-hidden
      />
    </button>
  );
}

function DestructiveRow({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="account-page__logout"
      onClick={onClick}
      disabled={disabled}
    >
      {label}
    </button>
  );
}

function formatBioError(err: unknown): string {
  if (err instanceof Error && err.message === "annulé") {
    return "Opération annulée.";
  }
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") {
      return "Autorisation refusée. Réessayez.";
    }
    if (err.name === "InvalidStateError") {
      return "Une clé d'accès est déjà enregistrée sur cet appareil.";
    }
    if (err.name === "SecurityError") {
      return "Face ID n'est pas disponible sur ce site pour le moment.";
    }
  }
  return "Impossible de modifier Face ID. Réessayez.";
}

function formatPasswordError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("least") && m.includes("6")) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (m.includes("weak") || m.includes("password")) {
    return "Mot de passe refusé. Choisissez un mot de passe plus fort (8 caractères minimum).";
  }
  if (m.includes("session") || m.includes("jwt")) {
    return "Session expirée. Reconnectez-vous puis réessayez.";
  }
  return "Impossible de changer le mot de passe. Réessayez.";
}

const passwordFieldRow: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  minHeight: 44,
  padding: "11px 16px",
};

const passwordInput: CSSProperties = {
  flex: 1,
  minWidth: 0,
  margin: 0,
  padding: 0,
  border: "none",
  background: "transparent",
  color: "#000",
  fontSize: 17,
  textAlign: "right",
  outline: "none",
};

export function AccountSecurityScreen({
  userId,
  email,
}: {
  userId: string;
  email: string;
}) {
  const [bioCanUse, setBioCanUse] = useState(false);
  const [bioOn, setBioOn] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageIsError, setMessageIsError] = useState(false);

  const [passwordForm, setPasswordForm] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);

  const [globalBusy, setGlobalBusy] = useState(false);

  const refreshBioState = useCallback(() => {
    setBioOn(!!getLock(userId)?.cred);
  }, [userId]);

  useEffect(() => {
    refreshBioState();
    void bioAvailable().then(setBioCanUse);
  }, [refreshBioState]);

  const onBioChange = useCallback(
    async (next: boolean) => {
      if (bioBusy) return;
      setMessage(null);
      setBioBusy(true);
      try {
        if (next) {
          await enableBio(userId, email);
        } else {
          disableBio(userId);
        }
        refreshBioState();
      } catch (err) {
        setMessageIsError(true);
        setMessage(formatBioError(err));
        refreshBioState();
      } finally {
        setBioBusy(false);
      }
    },
    [bioBusy, email, refreshBioState, userId],
  );

  const changePassword = useCallback(() => {
    setMessage(null);
    if (newPassword.length < 8) {
      setMessageIsError(true);
      setMessage("Le mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessageIsError(true);
      setMessage("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setPasswordBusy(true);
    void (async () => {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      setPasswordBusy(false);
      if (error) {
        setMessageIsError(true);
        setMessage(formatPasswordError(error.message));
        return;
      }
      setMessageIsError(false);
      setMessage("Mot de passe mis à jour.");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordForm(false);
    })();
  }, [confirmPassword, newPassword]);

  const signOutEverywhere = useCallback(() => {
    const ok = window.confirm(
      "Vous serez déconnecté sur tous les appareils. Continuer ?",
    );
    if (!ok) return;
    setMessage(null);
    setGlobalBusy(true);
    void (async () => {
      const { error } = await supabase.auth.signOut({ scope: "global" });
      if (error) {
        setGlobalBusy(false);
        setMessageIsError(true);
        setMessage("La déconnexion a échoué. Réessayez.");
        return;
      }
      window.location.href = "/";
    })();
  }, []);

  return (
  <div className="account-page__group">
      {message ? (
        <p
          className="account-page__footnote"
          style={messageIsError ? { color: "#ff3b30" } : undefined}
          role={messageIsError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}

      {bioCanUse ? (
        <>
          <section className="account-page__card" aria-label="Face ID">
            <SwitchRow
              label="Connexion avec Face ID"
              checked={bioOn}
              onChange={(v) => void onBioChange(v)}
              disabled={bioBusy}
              last
            />
          </section>
          <p className="account-page__footnote">
            Déverrouillage rapide de l&apos;app sur cet appareil via Face ID ou
            empreinte.
          </p>
        </>
      ) : null}

      <section className="account-page__card" aria-label="Mot de passe">
        {!passwordForm ? (
          <SettingsRow
            label="Changer mon mot de passe"
            onClick={() => {
              setMessage(null);
              setPasswordForm(true);
            }}
          />
        ) : (
          <>
            <div style={passwordFieldRow}>
              <span style={{ flex: 1, fontSize: 17 }}>Nouveau</span>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={passwordInput}
                placeholder="8 caractères min."
                disabled={passwordBusy}
              />
            </div>
            <div style={passwordFieldRow}>
              <span style={{ flex: 1, fontSize: 17 }}>Confirmation</span>
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={passwordInput}
                disabled={passwordBusy}
              />
            </div>
            <button
              type="button"
              className="account-page__row"
              onClick={changePassword}
              disabled={passwordBusy}
            >
              <span className="account-page__row-label">
                {passwordBusy ? "Enregistrement…" : "Enregistrer le mot de passe"}
              </span>
            </button>
            <button
              type="button"
              className="account-page__row"
              onClick={() => {
                setPasswordForm(false);
                setNewPassword("");
                setConfirmPassword("");
              }}
              disabled={passwordBusy}
            >
              <span className="account-page__row-label">Annuler</span>
            </button>
          </>
        )}
      </section>

      <section
        className="account-page__card account-page__card--solo"
        aria-label="Sessions"
      >
        <DestructiveRow
          label={
            globalBusy
              ? "Déconnexion en cours…"
              : "Se déconnecter de tous les appareils"
          }
          onClick={signOutEverywhere}
          disabled={globalBusy}
        />
      </section>
    </div>
  );
}