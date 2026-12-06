import { useCallback, useEffect, useState } from "react";
import { ModalSheet } from "./ModalSheet/ModalSheet";
import { hapticTap } from "./ClientFiche/haptics";
import { supabase } from "../lib/supabase";
import { PLAN_LIMITS, type PlanId } from "../onboarding/plans";
import "./EnvoiSheet.css";

export type EnvoisQuota = {
  used: number;
  limit: number | null;
  plan: PlanId | null;
};

type SendChannel = "email" | "sms";

export type EnvoiSheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  kind: "devis" | "facture";
  documentId: string;
  defaultEmail?: string;
  defaultPhone?: string;
  buildPdfPayload: () => Promise<{
    pdfBase64: string;
    filename: string;
  } | null>;
  onSendSuccess: (channel: SendChannel, destination: string) => void;
};

async function openAknoForfaits() {
  const { error } = await supabase.auth.updateUser({
    data: { onboarding_pending: true, onboarding_step: "forfait" },
  });
  if (error) return;
  await supabase.auth.refreshSession();
}

export function envoisLimitTitle(limit: number | null): string {
  if (limit == null) return "Limite du forfait Lite";
  return `Tu as utilisé tes ${limit} envois du mois`;
}

export function isLiteEnvoisBlocked(
  quota: EnvoisQuota | null,
): boolean {
  if (!quota || quota.plan !== "lite" || quota.limit == null) return false;
  return quota.used >= quota.limit;
}

async function fetchEnvoisQuota(): Promise<EnvoisQuota | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) return null;
  try {
    const res = await fetch("/api/devis", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = (await res.json().catch(() => ({}))) as {
      used?: number;
      limit?: number | null;
      plan?: PlanId | null;
    };
    if (!res.ok) return null;
    const used = typeof body.used === "number" ? body.used : 0;
    const limit =
      body.limit === null || typeof body.limit === "number"
        ? body.limit ?? null
        : null;
    const plan =
      body.plan === "lite" || body.plan === "standard" || body.plan === "pro"
        ? body.plan
        : null;
    return { used, limit, plan };
  } catch {
    return null;
  }
}

type ApiSendResult = {
  ok: boolean;
  status: number;
  error?: string;
  limiteEnvois?: boolean;
  used?: number;
  limit?: number | null;
};

async function postDevisApi(
  body: Record<string, unknown>,
): Promise<ApiSendResult> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) {
    return { ok: false, status: 401, error: "Connectez-vous pour envoyer." };
  }
  try {
    const res = await fetch("/api/devis", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    if (payload.error === "limite_envois") {
      return {
        ok: false,
        status: res.status,
        limiteEnvois: true,
        used: typeof payload.used === "number" ? payload.used : undefined,
        limit:
          payload.limit === null || typeof payload.limit === "number"
            ? (payload.limit as number | null)
            : undefined,
      };
    }
    const err =
      typeof payload.error === "string" ? payload.error : undefined;
    const ok = res.ok && payload.ok !== false;
    return { ok, status: res.status, error: ok ? undefined : err };
  } catch {
    return { ok: false, status: 0, error: "Connexion impossible." };
  }
}

function LiteEnvoisLimitSheet({
  open,
  onClose,
  limit,
}: {
  open: boolean;
  onClose: () => void;
  limit: number | null;
}) {
  const resolvedLimit =
    limit ?? PLAN_LIMITS.lite.envoisParMois ?? null;

  return (
    <ModalSheet
      open={open}
      onClose={onClose}
      title={envoisLimitTitle(resolvedLimit)}
      headerBackground="#F2F2F7"
    >
      <div className="akno-lite-envois-limit">
        <p className="akno-lite-envois-limit__message">
          Passe en Standard pour continuer à envoyer tes devis et factures par
          e-mail ou SMS.
        </p>
        <button
          type="button"
          className="akno-lite-envois-limit__primary"
          onClick={() => {
            void openAknoForfaits();
            onClose();
          }}
        >
          Passer en Standard
        </button>
        <button
          type="button"
          className="akno-lite-envois-limit__secondary"
          onClick={onClose}
        >
          Plus tard
        </button>
      </div>
    </ModalSheet>
  );
}

export function EnvoiSheet({
  open,
  onClose,
  title,
  kind,
  documentId,
  defaultEmail = "",
  defaultPhone = "",
  buildPdfPayload,
  onSendSuccess,
}: EnvoiSheetProps) {
  const [channel, setChannel] = useState<SendChannel>("email");
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState(defaultPhone);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quota, setQuota] = useState<EnvoisQuota | null>(null);
  const [limitSheetOpen, setLimitSheetOpen] = useState(false);
  const [limitForSheet, setLimitForSheet] = useState<number | null>(null);

  const refreshQuota = useCallback(async () => {
    const q = await fetchEnvoisQuota();
    setQuota(q);
    return q;
  }, []);

  useEffect(() => {
    if (!open) return;
    setChannel("email");
    setEmail(defaultEmail);
    setPhone(defaultPhone);
    setError(null);
    setSending(false);
    setLimitSheetOpen(false);
    void refreshQuota();
  }, [open, defaultEmail, defaultPhone, refreshQuota]);

  const showLimitSheet = (limit: number | null) => {
    setLimitForSheet(limit);
    setLimitSheetOpen(true);
    setError(null);
  };

  const handleSend = async () => {
    setError(null);
    const q = quota ?? (await refreshQuota());
    if (isLiteEnvoisBlocked(q)) {
      showLimitSheet(q?.limit ?? PLAN_LIMITS.lite.envoisParMois);
      return;
    }

    setSending(true);
    try {
      const pdfPayload = await buildPdfPayload();
      if (!pdfPayload) {
        setError("Impossible de préparer le PDF.");
        return;
      }

      const body: Record<string, unknown> = {
        pdf_base64: pdfPayload.pdfBase64,
        filename: pdfPayload.filename,
      };

      if (kind === "devis") {
        body.devis_id = documentId;
        if (channel === "email") {
          body.action = "send";
          body.email = email.trim();
        } else {
          body.action = "send_sms";
          body.phone = phone.trim();
        }
      } else {
        body.facture_id = documentId;
        if (channel === "email") {
          body.action = "facture_send";
          body.email = email.trim();
        } else {
          body.action = "facture_send_sms";
          body.phone = phone.trim();
        }
      }

      const result = await postDevisApi(body);
      if (result.limiteEnvois) {
        const lim =
          result.limit ?? q?.limit ?? PLAN_LIMITS.lite.envoisParMois ?? null;
        if (typeof result.used === "number" && q) {
          setQuota({ ...q, used: result.used, limit: lim });
        }
        showLimitSheet(lim);
        return;
      }
      if (!result.ok) {
        setError(result.error ?? "L'envoi a échoué. Réessayez.");
        return;
      }

      void hapticTap("light");
      onSendSuccess(channel, channel === "email" ? email.trim() : phone.trim());
      onClose();
    } finally {
      setSending(false);
    }
  };

  const quotaLine =
    quota?.plan === "lite" && quota.limit != null ? (
      <p className="envoi-sheet__quota" aria-live="polite">
        {quota.used}/{quota.limit} envois ce mois-ci
      </p>
    ) : null;

  const destinationValue = channel === "email" ? email : phone;
  const destinationInvalid =
    channel === "email"
      ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      : phone.replace(/\D/g, "").length < 9;

  return (
    <>
      <ModalSheet
        open={open}
        onClose={onClose}
        title={title}
        headerBackground="#F2F2F7"
      >
        <div className="envoi-sheet">
          {quotaLine}
          <div className="envoi-sheet__segmented" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={channel === "email"}
              className={`envoi-sheet__segment${channel === "email" ? " envoi-sheet__segment--active" : ""}`}
              onClick={() => {
                setChannel("email");
                setError(null);
              }}
            >
              E-mail
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={channel === "sms"}
              className={`envoi-sheet__segment${channel === "sms" ? " envoi-sheet__segment--active" : ""}`}
              onClick={() => {
                setChannel("sms");
                setError(null);
              }}
            >
              SMS
            </button>
          </div>
          {channel === "email" ? (
            <input
              className="envoi-sheet__field"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="E-mail du client"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
            />
          ) : (
            <input
              className="envoi-sheet__field"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="Téléphone du client"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setError(null);
              }}
            />
          )}
          <button
            type="button"
            className="envoi-sheet__primary"
            disabled={sending || destinationInvalid || !destinationValue.trim()}
            onClick={() => void handleSend()}
          >
            {sending ? "Envoi…" : "Envoyer"}
          </button>
          <p className="envoi-sheet__error" role="alert">
            {error ?? ""}
          </p>
        </div>
      </ModalSheet>
      <LiteEnvoisLimitSheet
        open={limitSheetOpen}
        onClose={() => setLimitSheetOpen(false)}
        limit={limitForSheet}
      />
    </>
  );
}