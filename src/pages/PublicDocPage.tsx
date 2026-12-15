import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { DevisPaper } from "../components/Facturation/DevisPaper";
import { CO, devisDetailToDDoc, e2, setCO, type DDoc } from "../lib/devisDoc";
import { docCurrencySymbol } from "../lib/currency";
import type { SignProof } from "../lib/devisPdf";
import { loadDevisPdf, loadMakePdf } from "../lib/loadDevisPdf";
import { devisDetailFromPublicRow } from "../store/devis";
import "./PublicDocPage.css";
import { fmtDate, fmtDateTime } from "../lib/intlCache";

/* Pages publiques vues par le CLIENT de l'artisan (vouvoiement) :
   - /accept/:token : lecture, signature électronique ou refus du devis (API /api/devis-public) ;
   - /payer/:token  : montant dû, virement (IBAN + référence) et paiement en ligne s'il est activé. */

type SignedInfo = { nom: string; at: string; png?: string | null; hash?: string | null; certif_tva?: boolean | null };
type SigEvent = NonNullable<SignProof["events"]>[number];

type DevisPublic = {
  ok?: boolean;
  error?: string;
  numero?: string | number;
  objet?: string | null;
  client_nom?: string | null;
  client_adresse?: string | null;
  lignes?: unknown[];
  total_ht?: number;
  total_ttc?: number;
  statut?: string;
  decided_at?: string | null;
  company?: string;
  created_at?: string | null;
  envoye_le?: string | null;
  signed?: SignedInfo | null;
  document_hash?: string;
  artisan?: Record<string, unknown>;
  logo_url?: string;
  /** Logo converti en data URL (le PDF jsPDF n'accepte pas d'URL distante). */
  logo_data?: string;
  events?: SigEvent[];
};

async function toDataUrl(url: string): Promise<string> {
  try {
    const res = await fetch(url);
    if (!res.ok) return "";
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === "string" ? r.result : "");
      r.onerror = () => resolve("");
      r.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

const TZ = "Europe/Paris";

function frDateTime(iso: string): string {
  return fmtDateTime(new Date(iso), "fr-FR", {
    timeZone: TZ,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function frDate(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(d.getTime()) ? "" : fmtDate(d, "fr-FR", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" });
}

function docFromPublic(p: DevisPublic): DDoc {
  setCO(p.artisan ?? {});
  CO.logo = p.logo_data || p.logo_url || "";
  CO.logoPath = p.logo_url ? "public" : "";
  return devisDetailToDDoc(
    devisDetailFromPublicRow({
      numero: String(p.numero ?? ""),
      client_nom: p.client_nom,
      client_adresse: p.client_adresse,
      objet: p.objet,
      lignes: p.lignes ?? [],
      total_ttc: p.total_ttc,
      created_at: p.created_at,
    }),
  );
}

async function sharePdf(blob: Blob, filename: string) {
  const file = new File([blob], filename, { type: "application/pdf" });
  try {
    if (typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({ files: [file] }))) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch {
    /* repli : téléchargement */
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/* ---------- Signature au doigt ---------- */

function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  const last = useRef<{ x: number; y: number } | null>(null);

  const setup = useCallback(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = c.getBoundingClientRect();
    c.width = Math.round(rect.width * dpr);
    c.height = Math.round(rect.height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#000";
    strokes.current = 0;
    onChange(null);
  }, [onChange]);

  useEffect(() => {
    setup();
    const c = canvasRef.current;
    if (!c || typeof ResizeObserver === "undefined") return;
    let w = c.clientWidth;
    // Rotation de l'écran : le cadre change de taille, on repart d'un cadre propre (sinon trait décalé).
    const ro = new ResizeObserver(() => {
      if (c.clientWidth !== w) {
        w = c.clientWidth;
        setup();
      }
    });
    ro.observe(c);
    return () => ro.disconnect();
  }, [setup]);

  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    last.current = pos(e);
    const ctx = e.currentTarget.getContext("2d");
    if (ctx && last.current) {
      ctx.beginPath();
      ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2);
      ctx.fillStyle = "#000";
      ctx.fill();
    }
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const ctx = e.currentTarget.getContext("2d");
    const p = pos(e);
    if (ctx) {
      ctx.beginPath();
      ctx.moveTo(last.current.x, last.current.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    last.current = p;
    strokes.current += 1;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    const c = canvasRef.current;
    onChange(c && strokes.current > 8 ? c.toDataURL("image/png") : null);
  };

  return (
    <div className="pdoc-sigpad">
      <canvas
        ref={canvasRef}
        className="pdoc-sigpad__canvas"
        aria-label="Zone de signature : signez avec votre doigt"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      />
      <span className="pdoc-sigpad__hint" aria-hidden>Signez ici avec votre doigt</span>
      <button type="button" className="pdoc-link pdoc-sigpad__clear" onClick={setup}>
        Effacer
      </button>
    </div>
  );
}

/* ---------- /accept/:token ---------- */

export function PublicDevisPage({ token }: { token: string }) {
  const [data, setData] = useState<DevisPublic | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nom, setNom] = useState("");
  const [consent, setConsent] = useState(false);
  const [certif, setCertif] = useState(false);
  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refuseStep, setRefuseStep] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/devis-public?token=${encodeURIComponent(token)}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as DevisPublic;
      if (!res.ok || json.ok === false || json.error) {
        setLoadError(json.error || "Ce devis est introuvable ou le lien a expiré.");
        return;
      }
      if (json.logo_url) json.logo_data = await toDataUrl(json.logo_url);
      setData(json);
    } catch {
      setLoadError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    document.title = data?.company ? `Devis — ${data.company}` : "Devis";
  }, [data?.company]);

  const doc = useMemo(() => (data ? docFromPublic(data) : null), [data]);
  const reduced = useMemo(
    () =>
      Boolean(
        data?.lignes?.some((x) => {
          const l = x as { k?: string; tv?: number };
          return l && l.k !== "sec" && l.k !== "meta" && (Number(l.tv) === 10 || Number(l.tv) === 5.5);
        }),
      ) && !CO.tvaNA,
    [data],
  );

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/devis-public", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, ...body }),
        });
        const json = (await res.json().catch(() => ({}))) as DevisPublic;
        if (!res.ok) {
          setError(json.error || "Votre réponse n'a pas pu être enregistrée. Réessayez.");
          if (res.status === 409) void load();
          return;
        }
        setData((prev) => ({ ...(prev ?? {}), ...json, logo_url: prev?.logo_url, logo_data: prev?.logo_data }));
      } catch {
        setError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
      } finally {
        setBusy(false);
      }
    },
    [load, token],
  );

  const sign = () => {
    if (nom.trim().length < 3) return setError("Indiquez vos nom et prénom.");
    if (!consent) return setError("Cochez « Bon pour accord » pour signer.");
    if (reduced && !certif) return setError("Cochez la certification relative au taux réduit de TVA.");
    if (!png) return setError("Tracez votre signature dans le cadre.");
    void post({ action: "sign", nom: nom.trim(), consent: true, signature: png, doc_hash: data?.document_hash, certif_tva: reduced ? certif : undefined });
  };

  // AD-74 · jsPDF chargé dès l'ouverture de la page (hors bundle de démarrage de l'app).
  useEffect(() => {
    void loadDevisPdf().catch(() => undefined);
  }, []);

  const download = async () => {
    if (!doc || !data) return;
    const s = data.signed;
    const proof: SignProof | undefined = s
      ? { nom: s.nom, at: s.at, png: s.png, hash: s.hash || data.document_hash || "", certifTva: s.certif_tva, events: data.events }
      : undefined;
    const makePdf = await loadMakePdf();
    const blob = makePdf(doc, proof).output("blob");
    void sharePdf(blob, `Devis-${String(data.numero ?? "").replace(/\s+/g, "")}${proof ? "-signe" : ""}.pdf`);
  };

  if (loadError) {
    return (
      <div className="pdoc">
        <div className="pdoc__scroll pdoc__scroll--center">
          <p className="pdoc__title">Lien indisponible</p>
          <p className="pdoc__secondary">{loadError}</p>
          <button type="button" className="pdoc-btn pdoc-btn--plain" onClick={() => void load()}>
            Réessayer
          </button>
        </div>
      </div>
    );
  }
  if (!data || !doc) {
    return (
      <div className="pdoc">
        <div className="pdoc__scroll pdoc__scroll--center" aria-busy>
          <span className="pdoc-spinner" aria-label="Chargement" />
        </div>
      </div>
    );
  }

  const statut = data.statut;
  const signed = data.signed ?? null;
  const decided = statut === "val" || statut === "ref";
  const sig = signed ? { nom: signed.nom, at: signed.at, png: signed.png } : undefined;

  return (
    <div className="pdoc">
      <div className="pdoc__scroll">
        <header className="pdoc__head">
          <p className="pdoc__company">{data.company}</p>
          <h1 className="pdoc__title">Devis n° {String(data.numero ?? "")}</h1>
          {data.objet ? <p className="pdoc__secondary">{data.objet}</p> : null}
          <p className="pdoc__amount">{e2(Number(data.total_ttc) || 0, doc?.currency)} <span>TTC</span></p>
        </header>

        {statut === "val" ? (
          <div className="pdoc-banner pdoc-banner--ok" role="status">
            <strong>Devis signé</strong>
            <span>
              {signed ? `Signé par ${signed.nom} le ${frDateTime(signed.at)}.` : data.decided_at ? `Accepté le ${frDateTime(data.decided_at)}.` : "Votre accord a bien été enregistré."}{" "}
              {data.company} a été prévenu.
            </span>
          </div>
        ) : statut === "ref" ? (
          <div className="pdoc-banner pdoc-banner--muted" role="status">
            <strong>Devis refusé</strong>
            <span>
              {data.decided_at ? `Refusé le ${frDateTime(data.decided_at)}. ` : ""}Pour en discuter, répondez à l'e-mail reçu ou contactez directement {data.company}.
            </span>
          </div>
        ) : null}

        <div className="pdoc-paper">
          <DevisPaper d={doc} sig={sig} forClient />
        </div>

        <button type="button" className="pdoc-btn pdoc-btn--plain" onClick={() => void download()}>
          {signed ? "Télécharger le devis signé (PDF)" : "Télécharger le devis (PDF)"}
        </button>

        {!decided ? (
          <section className="pdoc-sign" aria-labelledby="pdoc-sign-title">
            <h2 id="pdoc-sign-title" className="pdoc-sign__title">Signer le devis</h2>
            <label className="pdoc-field">
              <span className="pdoc-field__label">Nom et prénom</span>
              <input
                className="pdoc-field__input"
                type="text"
                name="name"
                autoComplete="name"
                autoCapitalize="words"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="done"
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                placeholder="Ex. Marie Dupont"
              />
            </label>
            <label className="pdoc-check">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>Devis reçu avant l'exécution des travaux, bon pour accord.</span>
            </label>
            {reduced ? (
              <label className="pdoc-check">
                <input type="checkbox" checked={certif} onChange={(e) => setCertif(e.target.checked)} />
                <span>
                  Je certifie que les travaux concernent des locaux d'habitation achevés depuis plus de deux ans (TVA à taux réduit, art. 279-0 bis du CGI).
                </span>
              </label>
            ) : null}
            <SignaturePad onChange={setPng} />
            {error ? <p className="pdoc-error" role="alert">{error}</p> : null}
            <button type="button" className="pdoc-btn pdoc-btn--primary" disabled={busy} onClick={sign}>
              {busy ? "Enregistrement…" : "Signer le devis"}
            </button>
            <p className="pdoc-fine">
              Votre signature électronique, la date, l'heure et l'empreinte du document sont enregistrées comme preuve de votre accord.
            </p>
            {refuseStep ? (
              <div className="pdoc-refuse">
                <p className="pdoc__secondary">Confirmez-vous le refus de ce devis ?</p>
                <button type="button" className="pdoc-btn pdoc-btn--destructive" disabled={busy} onClick={() => void post({ action: "refuse" })}>
                  Refuser le devis
                </button>
                <button type="button" className="pdoc-btn pdoc-btn--plain" onClick={() => setRefuseStep(false)}>
                  Annuler
                </button>
              </div>
            ) : (
              <button type="button" className="pdoc-link pdoc-link--destructive" onClick={() => setRefuseStep(true)}>
                Refuser le devis
              </button>
            )}
          </section>
        ) : null}
        <p className="pdoc-footer">Document transmis par {data.company} via Akno.</p>
      </div>
    </div>
  );
}

/* ---------- /payer/:token ---------- */

type FacturePublic = {
  ok?: boolean;
  error?: string;
  numero?: string;
  type?: string;
  objet?: string | null;
  client_nom?: string | null;
  lignes?: { l?: string; q?: number; pu?: number; k?: string }[];
  total_ht?: number;
  total_tva?: number;
  total_ttc?: number;
  acompte_deduit?: number;
  reste?: number;
  avoirs?: number;
  retenue_garantie_pct?: number;
  date_emission?: string | null;
  date_echeance?: string | null;
  payee?: boolean;
  payee_le?: string | null;
  company?: string;
  siret?: string;
  iban?: string;
  bic?: string;
  reference?: string;
  online?: boolean;
  /** AD-110 · Monnaie de la facture (absente = euro). */
  currency?: string;
  /** AD-110 · Hors euro : TVA en euros figée à l'émission. */
  fx_tva?: { rate: number; date: string; tva_eur: number };
};

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="pdoc-row">
      <div className="pdoc-row__text">
        <span className="pdoc-row__label">{label}</span>
        <span className="pdoc-row__value">{value}</span>
      </div>
      <button
        type="button"
        className="pdoc-link"
        aria-label={`Copier ${label}`}
        onClick={() => {
          void navigator.clipboard?.writeText(value.replace(/\s+/g, label === "Référence" ? " " : "")).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          });
        }}
      >
        {copied ? "Copié" : "Copier"}
      </button>
    </div>
  );
}

export function PublicFacturePage({ token }: { token: string }) {
  const [data, setData] = useState<FacturePublic | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const justPaid = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("paye") === "1";
  /* AD-110 · Montants dans la monnaie de la facture (euro par défaut). */
  const money = (n: number) => e2(n, data?.currency);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/devis-public?facture=${encodeURIComponent(token)}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as FacturePublic;
      if (!res.ok || json.error) {
        setLoadError(json.error || "Cette facture est introuvable.");
        return;
      }
      setData(json);
    } catch {
      setLoadError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    document.title = data?.company ? `Facture — ${data.company}` : "Facture";
  }, [data?.company]);

  const payOnline = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/devis-public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ facture: token, action: "pay" }),
      });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        setError(json.error || "Le paiement en ligne est indisponible pour le moment. Vous pouvez régler par virement.");
        return;
      }
      window.location.href = json.url;
    } catch {
      setError("Connexion impossible. Vérifiez votre réseau puis réessayez.");
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <div className="pdoc">
        <div className="pdoc__scroll pdoc__scroll--center">
          <p className="pdoc__title">Lien indisponible</p>
          <p className="pdoc__secondary">{loadError}</p>
          <button type="button" className="pdoc-btn pdoc-btn--plain" onClick={() => void load()}>
            Réessayer
          </button>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="pdoc">
        <div className="pdoc__scroll pdoc__scroll--center" aria-busy>
          <span className="pdoc-spinner" aria-label="Chargement" />
        </div>
      </div>
    );
  }

  const label = data.type === "acompte" ? "Facture d'acompte" : "Facture";
  const reste = Number(data.reste ?? data.total_ttc ?? 0);
  const lines = (data.lignes ?? []).filter((l) => l && l.k !== "sec" && l.k !== "meta" && l.l);
  const totalTtc = Number(data.total_ttc) || 0;
  const retenue =
    Math.round(totalTtc * (Number(data.retenue_garantie_pct) || 0)) / 100;
  const avoirs = Number(data.avoirs) || 0;

  return (
    <div className="pdoc">
      <div className="pdoc__scroll">
        <header className="pdoc__head">
          <p className="pdoc__company">{data.company}</p>
          <h1 className="pdoc__title">{label} n° {data.numero}</h1>
          {data.objet ? <p className="pdoc__secondary">{data.objet}</p> : null}
          <p className="pdoc__amount">{money(data.payee ? Number(data.total_ttc) || 0 : reste)} <span>{data.payee ? "TTC" : "à régler"}</span></p>
          {!data.payee && data.date_echeance ? <p className="pdoc__secondary">Échéance le {frDate(data.date_echeance)}</p> : null}
        </header>

        {data.payee || justPaid ? (
          <div className="pdoc-banner pdoc-banner--ok" role="status">
            <strong>{data.payee ? "Facture réglée" : "Paiement en cours de validation"}</strong>
            <span>
              {data.payee
                ? `Merci, le règlement a été reçu${data.payee_le ? ` le ${frDate(data.payee_le)}` : ""}.`
                : "Merci, votre paiement a bien été transmis. La facture sera marquée réglée dès sa confirmation."}
            </span>
          </div>
        ) : null}

        {!data.payee ? (
          <section className="pdoc-card" aria-label="Régler par virement">
            <h2 className="pdoc-card__title">Régler par virement</h2>
            {data.iban ? (
              <>
                <CopyRow label="IBAN" value={data.iban} />
                {data.bic ? <CopyRow label="BIC" value={data.bic} /> : null}
                <CopyRow label="Référence" value={data.reference || data.numero || ""} />
                <p className="pdoc-fine">Indiquez la référence dans le libellé du virement.</p>
              </>
            ) : (
              <p className="pdoc__secondary">Contactez {data.company} pour obtenir ses coordonnées bancaires.</p>
            )}
          </section>
        ) : null}

        {!data.payee && data.online ? (
          <button type="button" className="pdoc-btn pdoc-btn--primary" disabled={busy} onClick={() => void payOnline()}>
            {busy ? "Ouverture…" : data.currency && data.currency !== "EUR" ? "Payer par carte" : "Payer par carte ou prélèvement"}
          </button>
        ) : null}
        {error ? <p className="pdoc-error" role="alert">{error}</p> : null}

        {lines.length ? (
          <section className="pdoc-card" aria-label="Détail">
            <h2 className="pdoc-card__title">Détail</h2>
            {lines.map((l, i) => (
              <div key={i} className="pdoc-row">
                <div className="pdoc-row__text">
                  <span className="pdoc-row__value">{String(l.l).split("\n")[0]}</span>
                  <span className="pdoc-row__label">Quantité {String(l.q ?? 1).replace(".", ",")}</span>
                </div>
                <span className="pdoc-row__amount">{money(Math.round((Number(l.q) || 0) * (Number(l.pu) || 0) * 100) / 100)} HT</span>
              </div>
            ))}
            <div className="pdoc-row pdoc-row--total">
              <span>Total TTC</span>
              <span>{money(Number(data.total_ttc) || 0)}</span>
            </div>
            {data.fx_tva && Math.abs(data.fx_tva.tva_eur) > 0.004 ? (
              <div className="pdoc-row">
                <div className="pdoc-row__text">
                  <span>TVA en euros</span>
                  <span className="pdoc-row__label">
                    1 € = {data.fx_tva.rate.toLocaleString("fr-FR", { maximumFractionDigits: 5 })} {docCurrencySymbol(data.currency)} · taux du{" "}
                    {data.fx_tva.date.split("-").reverse().join("/")}
                  </span>
                </div>
                <span className="pdoc-row__amount">{e2(data.fx_tva.tva_eur)}</span>
              </div>
            ) : null}
            {Number(data.acompte_deduit) > 0 ? (
              <div className="pdoc-row">
                <span>Acompte déjà réglé</span>
                <span className="pdoc-row__amount">−{money(Number(data.acompte_deduit))}</span>
              </div>
            ) : null}
            {retenue > 0.004 ? (
              <div className="pdoc-row">
                <span>Retenue de garantie</span>
                <span className="pdoc-row__amount">−{money(retenue)}</span>
              </div>
            ) : null}
            {avoirs > 0.004 ? (
              <div className="pdoc-row">
                <span>Avoir déduit</span>
                <span className="pdoc-row__amount">−{money(avoirs)}</span>
              </div>
            ) : null}
            {!data.payee && Math.abs(reste - (Number(data.total_ttc) || 0)) > 0.004 ? (
              <div className="pdoc-row pdoc-row--total">
                <span>Reste à régler</span>
                <span>{money(reste)}</span>
              </div>
            ) : null}
          </section>
        ) : null}
        <p className="pdoc-footer">
          {data.company}
          {data.siret ? ` · SIRET ${data.siret}` : ""} · via Akno
        </p>
      </div>
    </div>
  );
}
