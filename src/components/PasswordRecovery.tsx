/* AD-51 · « Mot de passe oublié » : après le lien reçu par e-mail, Supabase ouvre une session de récupération
   (événement PASSWORD_RECOVERY). Cet écran demande le nouveau mot de passe avant d'entrer dans l'app. */
import { useEffect, useState, type CSSProperties } from "react";
import { supabase } from "../lib/supabase";
import { showToast } from "./AppToast";

export const PASSWORD_MIN = 8;

export function passwordProblem(pwd: string, confirm: string): string | null {
  if (pwd.length < PASSWORD_MIN) return `Le mot de passe doit contenir au moins ${PASSWORD_MIN} caractères.`;
  if (pwd !== confirm) return "Les deux mots de passe ne correspondent pas.";
  return null;
}

const field: CSSProperties = {
  display: "block",
  width: "100%",
  minHeight: 50,
  padding: "0 16px",
  border: "none",
  background: "transparent",
  fontSize: 17,
  color: "#000",
  outline: "none",
  boxSizing: "border-box",
};

export function PasswordRecoveryHost() {
  const [open, setOpen] = useState(() => /type=recovery/.test(window.location.hash));
  const [pwd, setPwd] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setOpen(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (!open) return null;

  const submit = async () => {
    const problem = passwordProblem(pwd, confirm);
    if (problem) {
      setMsg(problem);
      return;
    }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pwd });
    setBusy(false);
    if (error) {
      setMsg("Impossible d'enregistrer ce mot de passe. Le lien a peut-être expiré : redemande-en un.");
      return;
    }
    setOpen(false);
    setPwd("");
    setConfirm("");
    if (/type=recovery/.test(window.location.hash)) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    showToast("Mot de passe mis à jour.");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nouveau mot de passe"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2147481000,
        background: "#f2f2f7",
        padding: "calc(env(safe-area-inset-top, 0px) + 56px) 20px calc(env(safe-area-inset-bottom, 0px) + 24px)",
        boxSizing: "border-box",
        overflowY: "auto",
      }}
    >
      <h1 style={{ margin: "0 0 8px", fontSize: 28, lineHeight: "34px", fontWeight: 700, color: "#000" }}>
        Nouveau mot de passe
      </h1>
      <p style={{ margin: "0 0 24px", fontSize: 15, lineHeight: "20px", color: "#8e8e93" }}>
        Choisis un nouveau mot de passe pour ton compte Akno.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div style={{ background: "#fff", borderRadius: 26, overflow: "hidden" }}>
          <input
            style={field}
            type="password"
            autoComplete="new-password"
            placeholder={`Nouveau mot de passe (${PASSWORD_MIN} caractères min.)`}
            value={pwd}
            onChange={(e) => setPwd(e.target.value)}
            disabled={busy}
          />
          <div style={{ height: 0.5, background: "rgba(60,60,67,0.29)", marginLeft: 16 }} />
          <input
            style={field}
            type="password"
            autoComplete="new-password"
            placeholder="Confirmation"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy}
          />
        </div>
        {msg ? (
          <p role="alert" style={{ margin: "12px 16px 0", fontSize: 13, lineHeight: "18px", color: "#ff3b30" }}>
            {msg}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy}
          style={{
            marginTop: 24,
            width: "100%",
            minHeight: 50,
            border: "none",
            borderRadius: 14,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
            opacity: busy ? 0.6 : 1,
          }}
        >
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
      </form>
    </div>
  );
}
