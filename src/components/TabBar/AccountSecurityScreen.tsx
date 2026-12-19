import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { ChevronRight } from "lucide-react";
import { ReglagesSwitchStyles, SwitchRow } from "../Facturation/ReglageChamp";
import {
  bioAvailable,
  clearLock,
  disableBio,
  enableBio,
  getCodeLength,
  getLock,
  hasLock,
  setCode,
} from "../../lib/lock";
import { signOutAndCleanup } from "../../lib/sessionCleanup";
import { supabase } from "../../lib/supabase";
import { passwordProblem } from "../PasswordRecovery";

/** AD-51 · Code de verrouillage : exactement 4 ou 6 chiffres, identiques deux fois. */
export function lockCodeProblem(code: string, confirm: string, len: 4 | 6 = 6): string | null {
  if (!new RegExp(`^\\d{${len}}$`).test(code)) return `Le code doit contenir ${len} chiffres.`;
  if (code !== confirm) return "Les deux codes ne correspondent pas.";
  return null;
}

function SettingsRow({
  label,
  detail,
  onClick,
}: {
  label: string;
  detail?: string;
  onClick?: () => void;
}) {
  return (
    <button type="button" className="account-page__row" onClick={onClick}>
      <span className="account-page__row-label">{label}</span>
      {detail ? <span className="account-page__row-detail">{detail}</span> : null}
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
  if (err instanceof Error) {
    const m = err.message;
    if (m === "annulé") return "Face ID annulé.";
    if (m === "FACE_ID_TIMEOUT") return "Face ID n'a pas répondu sur cet appareil. Ferme complètement Akno et réessaie.";
    if (m === "FACE_ID_UNIMPLEMENTED") return "Le plugin Face ID n'est pas présent dans ce build Xcode. Relance npx cap sync ios puis Cmd+R.";
    if (m === "FACE_ID_DENIED") return "Face ID est désactivé pour Akno. Active-le dans Réglages iPhone → Apps → Akno → Face ID.";
    if (m === "CODE_REQUIRED") return "Définis d'abord un code à 4 ou 6 chiffres.";
    if (m.startsWith("FACE_ID_ERROR:")) return "Impossible d'activer Face ID (" + m.slice(14) + ").";
  }
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") {
      return "Autorisation refusée. Réessaie.";
    }
    if (err.name === "InvalidStateError") {
      return "Une clé d'accès est déjà enregistrée sur cet appareil.";
    }
    if (err.name === "SecurityError") {
      return "Face ID n'est pas disponible sur ce site pour le moment.";
    }
  }
  return "Impossible de modifier Face ID. Réessaie.";
}

function formatPasswordError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("least") && m.includes("6")) {
    return "Le mot de passe doit contenir au moins 8 caractères.";
  }
  if (m.includes("weak") || m.includes("password")) {
    return "Mot de passe refusé. Choisis un mot de passe plus fort (8 caractères minimum).";
  }
  if (m.includes("session") || m.includes("jwt")) {
    return "Session expirée. Reconnecte-toi puis réessaie.";
  }
  return "Impossible de changer le mot de passe. Réessaie.";
}

const passwordFieldRow: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 12,
  minHeight: 44,
  padding: "11px 16px",
  color: "#000",
};

const segmentTrack: CSSProperties = {
  display: "flex",
  gap: 2,
  margin: "4px 16px 8px",
  padding: 2,
  borderRadius: 9,
  background: "rgba(118, 118, 128, 0.12)",
};

const segmentItem = (active: boolean): CSSProperties => ({
  flex: 1,
  minHeight: 32,
  margin: 0,
  padding: "5px 8px",
  border: "none",
  borderRadius: 7,
  background: active ? "#fff" : "transparent",
  boxShadow: active ? "0 3px 8px rgba(0, 0, 0, 0.12), 0 3px 1px rgba(0, 0, 0, 0.04)" : "none",
  color: "#000",
  fontSize: 13,
  fontWeight: active ? 600 : 400,
  cursor: "pointer",
  WebkitTapHighlightColor: "transparent",
  transition: "background-color 180ms ease-out",
});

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

  const [codeOn, setCodeOn] = useState(false);
  const [codeForm, setCodeForm] = useState(false);
  const [code1, setCode1] = useState("");
  const [code2, setCode2] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeLen, setCodeLen] = useState<4 | 6>(() => getCodeLength(userId));
  const [savedLen, setSavedLen] = useState<4 | 6>(() => getCodeLength(userId));
  const [enableBioAfterCode, setEnableBioAfterCode] = useState(false);

  const refreshBioState = useCallback(() => {
    setBioOn(!!getLock(userId)?.cred);
    setCodeOn(hasLock(userId));
    setSavedLen(getCodeLength(userId));
  }, [userId]);

  const onCodeToggle = useCallback(
    (next: boolean) => {
      setMessage(null);
      if (next) {
        setEnableBioAfterCode(false);
        setCode1("");
        setCode2("");
        setCodeLen(getCodeLength(userId));
        setCodeForm(true);
        return;
      }
      clearLock(userId);
      setEnableBioAfterCode(false);
      setCodeForm(false);
      refreshBioState();
      setMessageIsError(false);
      setMessage("Verrouillage désactivé sur cet appareil.");
    },
    [refreshBioState, userId],
  );

  const saveCode = useCallback(() => {
    const problem = lockCodeProblem(code1, code2, codeLen);
    if (problem) {
      setMessageIsError(true);
      setMessage(problem);
      return;
    }
    setCodeBusy(true);
    void setCode(userId, code1)
      .then(async () => {
        setCodeForm(false);
        setCode1("");
        setCode2("");
        refreshBioState();
        setMessageIsError(false);
        if (enableBioAfterCode) {
          setEnableBioAfterCode(false);
          setMessage("Vérification Face ID…");
          try {
            await enableBio(userId, email);
            setMessage("Code enregistré et Face ID activé.");
          } catch (err) {
            setMessageIsError(true);
            setMessage(formatBioError(err));
            refreshBioState();
            return;
          }
        } else {
          setMessage(
            "Code enregistré. Akno se verrouillera à l'ouverture et après 5 minutes en arrière-plan.",
          );
        }
        refreshBioState();
      })
      .catch(() => {
        setMessageIsError(true);
        setMessage("Impossible d'enregistrer le code. Réessaie.");
      })
      .finally(() => setCodeBusy(false));
  }, [code1, code2, codeLen, email, enableBioAfterCode, refreshBioState, userId]);

  useEffect(() => {
    refreshBioState();
    void bioAvailable().then(setBioCanUse);
  }, [refreshBioState]);

  const onBioChange = useCallback(
    async (next: boolean) => {
      if (bioBusy) return;
      setMessage(null);
      if (next && !hasLock(userId)) {
        setEnableBioAfterCode(true);
        setCode1("");
        setCode2("");
        setCodeLen(6);
        setCodeForm(true);
        setMessageIsError(false);
        setMessage("Choisis un code de secours, puis Face ID s'activera.");
        return;
      }
      setBioBusy(true);
      try {
        if (next) {
          setMessageIsError(false);
          setMessage("Vérification Face ID…");
          await enableBio(userId, email);
          setMessageIsError(false);
          setMessage("Face ID activé.");
        } else {
          disableBio(userId);
          setMessageIsError(false);
          setMessage("Face ID désactivé.");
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
    const problem = passwordProblem(newPassword, confirmPassword);
    if (problem) {
      setMessageIsError(true);
      setMessage(problem);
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
      "Tu seras déconnecté sur tous tes appareils. Continuer ?",
    );
    if (!ok) return;
    setMessage(null);
    setGlobalBusy(true);
    void (async () => {
      const r = await signOutAndCleanup({ scope: "global", reload: true });
      if (!r.ok) {
        setGlobalBusy(false);
        setMessageIsError(true);
        setMessage("La déconnexion a échoué. Réessaie.");
      }
    })();
  }, []);

  return (
  <div style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      <ReglagesSwitchStyles />
      {message ? (
        <p
          className="account-page__footnote"
          style={messageIsError ? { color: "#ff3b30" } : undefined}
          role={messageIsError ? "alert" : "status"}
        >
          {message}
        </p>
      ) : null}

      <div className="account-page__group">
      <section className="account-page__card" aria-label="Verrouillage">
        <SwitchRow
          label="Code de verrouillage"
          checked={codeOn || codeForm}
          onChange={onCodeToggle}
          disabled={codeBusy}
          last={!codeForm && !(codeOn && !codeForm) && !bioCanUse}
        />
        {codeForm ? (
          <>
            <div style={segmentTrack} role="radiogroup" aria-label="Longueur du code">
              {([4, 6] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={codeLen === n}
                  style={segmentItem(codeLen === n)}
                  disabled={codeBusy}
                  onClick={() => {
                    if (n === codeLen) return;
                    setCodeLen(n);
                    setCode1((v) => v.slice(0, n));
                    setCode2((v) => v.slice(0, n));
                    setMessage(null);
                  }}
                >
                  {n} chiffres
                </button>
              ))}
            </div>
            <div style={passwordFieldRow}>
              <span style={{ flex: 1, fontSize: 17 }}>Code</span>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={codeLen}
                autoComplete="off"
                value={code1}
                onChange={(e) => setCode1(e.target.value.replace(/\D/g, "").slice(0, codeLen))}
                style={passwordInput}
                placeholder={`${codeLen} chiffres`}
                disabled={codeBusy}
              />
            </div>
            <div style={passwordFieldRow}>
              <span style={{ flex: 1, fontSize: 17 }}>Confirmation</span>
              <input
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={codeLen}
                autoComplete="off"
                value={code2}
                onChange={(e) => setCode2(e.target.value.replace(/\D/g, "").slice(0, codeLen))}
                style={passwordInput}
                disabled={codeBusy}
              />
            </div>
            <button type="button" className="account-page__row" onClick={saveCode} disabled={codeBusy}>
              <span className="account-page__row-label" style={{ color: "#007aff" }}>
                {codeBusy ? "Enregistrement…" : "Enregistrer le code"}
              </span>
            </button>
            <button
              type="button"
              className="account-page__row"
              onClick={() => {
                setEnableBioAfterCode(false);
                setCodeForm(false);
                setCode1("");
                setCode2("");
              }}
              disabled={codeBusy}
            >
              <span className="account-page__row-label">Annuler</span>
            </button>
          </>
        ) : null}
        {codeOn && !codeForm ? (
          <SettingsRow
            label="Modifier le code"
            detail={`${savedLen} chiffres`}
            onClick={() => {
              setMessage(null);
              setCode1("");
              setCode2("");
              setCodeLen(savedLen);
              setCodeForm(true);
            }}
          />
        ) : null}
        {bioCanUse ? (
          <SwitchRow
            label="Face ID"
            checked={bioOn}
            onChange={(v) => void onBioChange(v)}
            disabled={bioBusy}
            last
          />
        ) : null}
      </section>
      <p className="account-page__footnote">
        {codeOn || bioOn
          ? "Akno se verrouille à l'ouverture et après 5 minutes en arrière-plan, sur cet appareil."
          : bioCanUse
            ? "Choisis d'abord un code à 4 ou 6 chiffres : il sert de secours si Face ID échoue."
            : "Protège l'accès à Akno sur cet appareil."}
      </p>

      </div>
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
