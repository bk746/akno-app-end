/* Fiche client / appel réception — contenu pour PushPage. */
import { useEffect, useState } from "react"
import { CalendarDays, CreditCard, FileText, MessageSquareText, Navigation, Phone, Receipt, Send } from "lucide-react"
import { FicheShell, DBlk, DRow, DarkAvatar, type FAct, type Tab } from "./FicheShell"
import { formatPhonePairs } from "./phone"
import { DEMO_CLIENT, clientFromRow } from "./demo"
import type { ClientFicheModel, HistItem } from "./types"
import { PushPage } from "../PushPage/PushPage"
import { DevisFiche } from "../Facturation/DevisFiche"
import { draftDevisFromCall } from "../../lib/devisApi"
import { signedRecordingUrl } from "../../lib/recordings"
import {
  fetchCallDetail,
  findCallIdByListRow,
  resolveCallIdByListRow,
  type CallDetail,
} from "../../store/calls"
import "./ClientFiche.css"

export type { ClientFicheModel, HistItem }
export { DEMO_CLIENT, clientFromRow }

const HIST_ICON = {
  phone: Phone,
  calendar: CalendarDays,
  send: Send,
  file: FileText,
  receipt: Receipt,
  card: CreditCard,
} as const

const DEVIS_BTN_STYLE = {
  display: "block",
  width: "100%",
  margin: 0,
  padding: "12px 16px",
  border: "none",
  background: "transparent",
  color: "#007aff",
  fontSize: 17,
  textAlign: "center" as const,
  cursor: "pointer",
}

export type ClientFicheProps = Partial<ClientFicheModel> & {
  /** Affiche le bouton retour en verre de l'ancienne fiche. Désactivé par défaut : PushPage en fournit déjà un. */
  showBack?: boolean
  onBack?: () => void
  onEdit?: () => void
  motif?: string
  time?: string
  recall?: boolean
  /** Appel Supabase (fiche réception branchée). */
  callId?: string
}

function statusOf(c: ClientFicheModel) {
  if (c.statusLabel && c.statusLabel !== "Client") {
    return (
      <span className={c.urgent ? "cf-status-urgent" : "cf-status-muted"}>
        {c.statusLabel}
      </span>
    )
  }
  if (c.callback) {
    const extra = c.urgent ? " · urgent" : c.rappelAt ? ` · ${c.rappelAt}` : ""
    return (
      <span className={c.urgent ? "cf-status-urgent" : "cf-status-muted"}>
        À rappeler{extra}
      </span>
    )
  }
  return null
}

function TelRow({ phone, formatted, first }: { phone: string; formatted: string; first?: boolean }) {
  const telHref = phone.replace(/\s/g, "")
  return (
    <a
      href={`tel:${telHref}`}
      className={`cf-drow${first ? " cf-drow--first" : ""}`}
      style={{ textDecoration: "none" }}
    >
      <span className="cf-drow-text">
        <span className="cf-drow-label">Téléphone</span>
        <span className="cf-drow-value">{formatted}</span>
      </span>
    </a>
  )
}

export function ClientFiche(props: ClientFicheProps) {
  const named = !!(props.name || props.motif || props.time || props.recall != null || props.lastCall)

  const [resolvedCallId, setResolvedCallId] = useState<string | undefined>(
    () =>
      props.callId ||
      (props.name && props.time && props.motif
        ? findCallIdByListRow(props.name, props.time, props.motif)
        : undefined),
  )

  useEffect(() => {
    if (props.callId) {
      setResolvedCallId(props.callId)
      return
    }
    const fromCache =
      props.name && props.time && props.motif
        ? findCallIdByListRow(props.name, props.time, props.motif)
        : undefined
    if (fromCache) {
      setResolvedCallId(fromCache)
      return
    }
    if (!props.name || !props.time || !props.motif) {
      setResolvedCallId(undefined)
      return
    }
    let active = true
    void resolveCallIdByListRow(props.name, props.time, props.motif).then((id) => {
      if (active) setResolvedCallId(id)
    })
    return () => {
      active = false
    }
  }, [props.callId, props.name, props.time, props.motif])

  const [callDetail, setCallDetail] = useState<CallDetail | null>(null)
  const [audioSrc, setAudioSrc] = useState<string | null>(null)
  const [devisFicheId, setDevisFicheId] = useState<string | null>(null)
  const [draftLoading, setDraftLoading] = useState(false)
  const [draftError, setDraftError] = useState("")

  useEffect(() => {
    if (!resolvedCallId) {
      setCallDetail(null)
      return
    }
    let active = true
    void fetchCallDetail(resolvedCallId).then((row) => {
      if (active) setCallDetail(row)
    })
    return () => {
      active = false
    }
  }, [resolvedCallId])

  useEffect(() => {
    const path = callDetail?.recordingUrl
    if (!path) {
      setAudioSrc(null)
      return
    }
    let active = true
    void signedRecordingUrl(path).then((url) => {
      if (active) setAudioSrc(url)
    })
    return () => {
      active = false
    }
  }, [callDetail?.recordingUrl])

  const fromRow = named
    ? clientFromRow({
        name: props.name || DEMO_CLIENT.name,
        motif: props.motif ?? props.lastCall?.text,
        time: props.time ?? props.lastCall?.when,
        recall: props.recall ?? props.callback,
        urgent: props.urgent,
      })
    : DEMO_CLIENT

  const c: ClientFicheModel = callDetail
    ? {
        name: callDetail.name,
        phone: callDetail.phone,
        email: callDetail.email,
        address: callDetail.address,
        notes: callDetail.notes,
        callback: callDetail.recall,
        urgent: callDetail.urgent,
        lastCall: {
          when: callDetail.callWhen,
          text: callDetail.resume,
        },
        history: fromRow.history ?? [],
      }
    : {
        ...fromRow,
        name: props.name || fromRow.name,
        phone: props.phone ?? fromRow.phone,
        email: props.email ?? fromRow.email,
        address: props.address ?? fromRow.address,
        notes: props.notes ?? fromRow.notes ?? "",
        callback: props.callback ?? props.recall ?? fromRow.callback,
        urgent: props.urgent ?? fromRow.urgent,
        rappelAt: props.rappelAt ?? fromRow.rappelAt,
        statusLabel: props.statusLabel ?? fromRow.statusLabel,
        lastCall:
          props.lastCall ??
          fromRow.lastCall ??
          (props.motif || props.time
            ? { when: props.time || "", text: props.motif || "" }
            : undefined),
        history: props.history ?? fromRow.history ?? [],
      }

  const [tab, setTab] = useState<Tab>("det")
  const raw = (c.phone || "").replace(/ /g, "")
  const ph = formatPhonePairs(raw) || formatPhonePairs(c.phone) || c.phone || ""
  const email = c.email || ""
  const addr = c.address || ""
  const notes = c.notes || ""
  const hist = c.history || []
  const noop = () => {}

  const dial = raw
    ? () => {
        window.location.href = `tel:${raw}`
      }
    : undefined

  const acts: FAct[] = [
    {
      I: MessageSquareText,
      l: "Message",
      on: raw ? noop : undefined,
      dis: !raw,
    },
    { I: Phone, l: "Appeler", on: dial, dis: !raw },
    {
      I: Navigation,
      l: "Itinéraire",
      on: addr ? noop : undefined,
      dis: !addr,
    },
    {
      I: Receipt,
      l: "Devis",
      on: resolvedCallId ? () => void handleDraftDevis() : noop,
      dis: !resolvedCallId || draftLoading,
    },
  ]

  async function handleDraftDevis() {
    if (!resolvedCallId || draftLoading) return
    setDraftError("")
    setDraftLoading(true)
    try {
      const res = await draftDevisFromCall(resolvedCallId)
      if (!res.ok) {
        setDraftError(res.error)
        return
      }
      setDevisFicheId(res.devisId)
    } finally {
      setDraftLoading(false)
    }
  }

  const darkBody =
    tab === "hist"
      ? hist.length
        ? (
            <DBlk>
              {hist.map((h, i) => {
                const Icon = HIST_ICON[h.kind] || Phone
                return (
                  <div
                    key={`${h.t}-${i}`}
                    className={`cf-hist-row${i ? "" : " cf-hist-row--first"}`}
                  >
                    <span className="cf-hist-icon">
                      <Icon size={16} strokeWidth={1.65} />
                    </span>
                    <span className="cf-hist-text">
                      <span className="cf-hist-t">{h.t}</span>
                      <span className="cf-hist-d">{h.d}</span>
                    </span>
                  </div>
                )
              })}
            </DBlk>
          )
        : (
          <p className="cf-empty-hist">Aucun historique pour l&apos;instant.</p>
          )
      : resolvedCallId && !callDetail
        ? (
          <p className="cf-empty-hist">Chargement…</p>
          )
        : (
          <>
            {c.lastCall && (
              <DBlk>
                <div className="cf-call">
                  <div className="cf-call-k">Résumé</div>
                  <div className="cf-call-when">{c.lastCall.when}</div>
                  {c.lastCall.text && (
                    <p className="cf-call-text">{c.lastCall.text}</p>
                  )}
                </div>
              </DBlk>
            )}
            {callDetail?.besoinDetail ? (
              <DBlk>
                <div className="cf-notes">
                  <div className="cf-notes-k">Besoin</div>
                  <p className="cf-notes-v">{callDetail.besoinDetail}</p>
                </div>
              </DBlk>
            ) : null}
            {audioSrc ? (
              <DBlk>
                <div className="cf-call">
                  <div className="cf-call-k">Enregistrement</div>
                  <audio
                    controls
                    preload="none"
                    src={audioSrc}
                    style={{ width: "100%", marginTop: 8 }}
                  />
                </div>
              </DBlk>
            ) : null}
            {callDetail?.rdvLabel ? (
              <DBlk>
                <div className="cf-call">
                  <div className="cf-call-k">Rendez-vous</div>
                  <p className="cf-call-text">{callDetail.rdvLabel}</p>
                </div>
              </DBlk>
            ) : null}
            {raw || email || addr ? (
              <DBlk>
                {raw ? <TelRow phone={c.phone || raw} formatted={ph} first /> : null}
                {email ? (
                  <DRow first={!raw} l="E-mail" v={email} on={noop} />
                ) : null}
                {addr ? (
                  <DRow first={!raw && !email} l="Adresse" v={addr} on={noop} />
                ) : null}
              </DBlk>
            ) : (
              <DBlk>
                <div className="cf-empty">Aucune coordonnée.</div>
              </DBlk>
            )}
            {callDetail?.transcriptLines.length ? (
              <DBlk>
                <div className="cf-notes">
                  <div className="cf-notes-k">Transcription</div>
                  <p className="cf-notes-v">
                    {callDetail.transcriptLines.join("\n")}
                  </p>
                </div>
              </DBlk>
            ) : null}
            <DBlk>
              <div className="cf-notes">
                <div className="cf-notes-k">Notes</div>
                <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
                  {notes || "Aucune note. Code d'accès, préférences, matériel…"}
                </p>
              </div>
            </DBlk>
            {resolvedCallId ? (
              <DBlk>
                <button
                  type="button"
                  style={DEVIS_BTN_STYLE}
                  disabled={draftLoading}
                  onClick={() => void handleDraftDevis()}
                >
                  {draftLoading ? "Génération…" : "Générer le devis"}
                </button>
                {draftError ? (
                  <p className="cf-status-urgent" style={{ padding: "0 16px 12px", margin: 0 }}>
                    {draftError}
                  </p>
                ) : null}
              </DBlk>
            ) : null}
          </>
          )

  return (
    <>
      <div className="client-fiche client-fiche--immersive">
        <FicheShell
          name={c.name}
          status={statusOf(c)}
          avatar={<DarkAvatar name={c.name} size={120} />}
          acts={acts}
          tab={tab}
          onTab={setTab}
          onEdit={props.onEdit ?? noop}
        >
          {darkBody}
        </FicheShell>
      </div>
      <PushPage
        open={devisFicheId != null}
        onClose={() => setDevisFicheId(null)}
        title=""
        transparentHeader
      >
        {devisFicheId ? (
          <DevisFiche
            devisId={devisFicheId}
            onEditDevis={() => {}}
            onDuplicateDevis={() => {}}
            onFacturerSolde={() => {}}
            onFacturerAcompte={() => {}}
            onDevisSigned={() => {}}
            onOpenFacture={() => {}}
            onDevisDeleted={() => setDevisFicheId(null)}
          />
        ) : null}
      </PushPage>
    </>
  )
}

export default ClientFiche