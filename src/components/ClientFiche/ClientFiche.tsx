/* Fiche client / appel réception — contenu pour PushPage. */
import { useCallback, useEffect, useRef, useState } from "react"
import {
  CalendarDays,
  CreditCard,
  FileText,
  MessageSquareText,
  Navigation,
  Pause,
  Phone,
  Play,
  Receipt,
  Send,
  type LucideIcon,
} from "lucide-react"
import { useReducedMotion } from "motion/react"
import { FicheShell, DBlk, DRow, DarkAvatar, type FAct, type Tab } from "./FicheShell"
import { formatPhonePairs } from "./phone"
import { clientFromRow, emptyClientFiche } from "./demo"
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
  updateCallRappelSouhaite,
} from "../../store/calls"
import "./ClientFiche.css"

export type { ClientFicheModel, HistItem }
export { clientFromRow, emptyClientFiche }

const HIST_ICON = {
  phone: Phone,
  calendar: CalendarDays,
  send: Send,
  file: FileText,
  receipt: Receipt,
  card: CreditCard,
} as const

const DEVIS_ACT_PRESS_STYLE = `
@keyframes cf-devis-spin {
  to { transform: rotate(360deg); }
}
@keyframes cf-devis-dot-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.client-fiche--immersive .cf-act[aria-label="Devis"]:active:not(:disabled) .cf-act-circle,
.client-fiche--immersive .cf-act[aria-label="Création…"]:active:not(:disabled) .cf-act-circle {
  opacity: 0.6 !important;
  transition: opacity 150ms ease;
}
.client-fiche--immersive .cf-act[aria-label="Création…"] {
  pointer-events: none;
}
`

function DevisLoadingIcon({
  size: _size,
  strokeWidth = 1.5,
}: {
  size?: number
  strokeWidth?: number
}) {
  const reduceMotion = useReducedMotion()
  const px = 18
  if (reduceMotion) {
    return (
      <span
        aria-hidden
        style={{
          display: "block",
          width: px * 0.4,
          height: px * 0.4,
          borderRadius: "50%",
          background: "currentColor",
          animation: "cf-devis-dot-pulse 1.1s ease-in-out infinite",
        }}
      />
    )
  }
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 18 18"
      aria-hidden
      style={{
        display: "block",
        animation: "cf-devis-spin 0.75s linear infinite",
      }}
    >
      <circle
        cx="9"
        cy="9"
        r="6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray="28 14"
      />
    </svg>
  )
}

const DevisLoadingIconAct = DevisLoadingIcon as unknown as LucideIcon

const RECORDING_TIME_STYLE = {
  fontSize: 12,
  fontVariantNumeric: "tabular-nums" as const,
  color: "rgba(255, 255, 255, 0.6)",
}

const RECORDING_UNAVAILABLE_STYLE = {
  margin: "8px 0 0",
  padding: 0,
  fontSize: 15,
  color: "rgba(255, 255, 255, 0.6)",
}

function formatRecordingTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00"
  const m = Math.floor(seconds / 60)
  const s = Math.floor(seconds % 60)
  return `${m}:${s.toString().padStart(2, "0")}`
}

function CallRecordingPlayer({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [duration, setDuration] = useState(0)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    setUnavailable(false)
    setPlaying(false)
    setCurrent(0)
    setDuration(0)
    draggingRef.current = false
  }, [src])

  useEffect(() => {
    const el = audioRef.current
    if (!el) return

    const onLoadedMetadata = () => {
      if (Number.isFinite(el.duration)) setDuration(el.duration)
    }
    const onDurationChange = () => {
      if (Number.isFinite(el.duration)) setDuration(el.duration)
    }
    const onTimeUpdate = () => {
      if (!draggingRef.current) setCurrent(el.currentTime)
    }
    const onEnded = () => {
      setPlaying(false)
      setCurrent(0)
      el.currentTime = 0
    }
    const onError = () => setUnavailable(true)
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)

    el.addEventListener("loadedmetadata", onLoadedMetadata)
    el.addEventListener("durationchange", onDurationChange)
    el.addEventListener("timeupdate", onTimeUpdate)
    el.addEventListener("ended", onEnded)
    el.addEventListener("error", onError)
    el.addEventListener("play", onPlay)
    el.addEventListener("pause", onPause)

    return () => {
      el.pause()
      el.removeEventListener("loadedmetadata", onLoadedMetadata)
      el.removeEventListener("durationchange", onDurationChange)
      el.removeEventListener("timeupdate", onTimeUpdate)
      el.removeEventListener("ended", onEnded)
      el.removeEventListener("error", onError)
      el.removeEventListener("play", onPlay)
      el.removeEventListener("pause", onPause)
    }
  }, [src])

  const seekTo = useCallback(
    (time: number) => {
      const el = audioRef.current
      if (!el || unavailable) return
      const d = Number.isFinite(el.duration) ? el.duration : duration
      if (!d) return
      const next = Math.min(d, Math.max(0, time))
      el.currentTime = next
      setCurrent(next)
    },
    [duration, unavailable],
  )

  const scrubAt = useCallback(
    (clientX: number) => {
      const track = trackRef.current
      const d = duration || audioRef.current?.duration || 0
      if (!track || !d) return
      const rect = track.getBoundingClientRect()
      if (rect.width <= 0) return
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
      seekTo(ratio * d)
    },
    [duration, seekTo],
  )

  const togglePlay = () => {
    const el = audioRef.current
    if (!el || unavailable) return
    if (el.paused) void el.play().catch(() => setUnavailable(true))
    else el.pause()
  }

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0
  const remaining = Math.max(0, duration - current)

  if (unavailable) {
    return (
      <p style={RECORDING_UNAVAILABLE_STYLE}>Enregistrement indisponible</p>
    )
  }

  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 12,
        marginTop: 8,
      }}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        style={{ display: "none" }}
      />
      <button
        type="button"
        data-tour="mission-call-play"
        aria-label={playing ? "Pause" : "Lecture"}
        onClick={togglePlay}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          width: 44,
          height: 44,
          margin: 0,
          padding: 0,
          border: "none",
          borderRadius: "50%",
          background: "rgba(255, 255, 255, 0.9)",
          color: "#000",
          cursor: "pointer",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        {playing ? (
          <Pause size={18} fill="currentColor" aria-hidden />
        ) : (
          <Play size={18} fill="currentColor" aria-hidden />
        )}
      </button>
      <div style={{ flex: 1, minWidth: 0, paddingTop: 16 }}>
        <div
          ref={trackRef}
          role="slider"
          aria-label="Position dans l'enregistrement"
          aria-valuemin={0}
          aria-valuemax={duration || 0}
          aria-valuenow={current}
          tabIndex={0}
          style={{
            position: "relative",
            height: 12,
            marginBottom: 6,
            touchAction: "none",
            cursor: duration > 0 ? "pointer" : "default",
          }}
          onPointerDown={(e) => {
            if (!duration) return
            e.currentTarget.setPointerCapture(e.pointerId)
            draggingRef.current = true
            scrubAt(e.clientX)
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return
            scrubAt(e.clientX)
          }}
          onPointerUp={(e) => {
            draggingRef.current = false
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
          }}
          onPointerCancel={(e) => {
            draggingRef.current = false
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId)
            }
          }}
          onKeyDown={(e) => {
            if (!duration) return
            const step = e.shiftKey ? 10 : 5
            if (e.key === "ArrowRight") {
              e.preventDefault()
              seekTo(current + step)
            } else if (e.key === "ArrowLeft") {
              e.preventDefault()
              seekTo(current - step)
            }
          }}
        >
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: 4,
              height: 4,
              borderRadius: 2,
              background: "rgba(255, 255, 255, 0.25)",
            }}
          />
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: 0,
              top: 4,
              width: `${progress}%`,
              height: 4,
              borderRadius: 2,
              background: "#fff",
              pointerEvents: "none",
            }}
          />
          <div
            aria-hidden
            style={{
              position: "absolute",
              left: `calc(${progress}% - 6px)`,
              top: 0,
              width: 12,
              height: 12,
              borderRadius: "50%",
              background: "#fff",
              pointerEvents: "none",
              opacity: duration > 0 ? 1 : 0,
            }}
          />
        </div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: 8,
            ...RECORDING_TIME_STYLE,
          }}
        >
          <span>{formatRecordingTime(current)}</span>
          <span>−{formatRecordingTime(remaining)}</span>
        </div>
      </div>
    </div>
  )
}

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
  const [audioSignFailed, setAudioSignFailed] = useState(false)
  const [devisFicheId, setDevisFicheId] = useState<string | null>(null)
  const [draftLoading, setDraftLoading] = useState(false)
  const [draftError, setDraftError] = useState("")
  const [recallOverride, setRecallOverride] = useState<boolean | null>(null)
  const [recallError, setRecallError] = useState("")
  const [recallSaving, setRecallSaving] = useState(false)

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
    setRecallOverride(null)
    setRecallError("")
  }, [resolvedCallId])

  useEffect(() => {
    const path = callDetail?.recordingUrl
    if (!path) {
      setAudioSrc(null)
      setAudioSignFailed(false)
      return
    }
    let active = true
    setAudioSignFailed(false)
    void signedRecordingUrl(path).then((url) => {
      if (!active) return
      setAudioSrc(url)
      setAudioSignFailed(!url)
    })
    return () => {
      active = false
    }
  }, [callDetail?.recordingUrl])

  const fromRow = named
    ? clientFromRow({
        name: props.name || "Client",
        motif: props.motif ?? props.lastCall?.text,
        time: props.time ?? props.lastCall?.when,
        recall: props.recall ?? props.callback,
        urgent: props.urgent,
      })
    : emptyClientFiche(props.name)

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

  const wantsRecall =
    recallOverride ??
    callDetail?.recall ??
    props.callback ??
    props.recall ??
    false

  const toggleRecall = () => {
    if (!resolvedCallId || recallSaving) return
    const next = !wantsRecall
    setRecallError("")
    setRecallSaving(true)
    void updateCallRappelSouhaite(resolvedCallId, next).then((res) => {
      setRecallSaving(false)
      if (!res.ok) {
        setRecallError(res.error)
        return
      }
      setRecallOverride(res.recall)
      void fetchCallDetail(resolvedCallId).then((row) => {
        if (row) setCallDetail(row)
      })
    })
  }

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
      I: draftLoading ? DevisLoadingIconAct : Receipt,
      l: draftLoading ? "Création…" : "Devis",
      on: resolvedCallId ? () => void handleDraftDevis() : undefined,
      dis: !resolvedCallId,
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
            {resolvedCallId ? (
              <DBlk>
                <DRow
                  first
                  l="Rappel"
                  v={wantsRecall ? "À rappeler" : "Rappelé"}
                  dataTour="mission-call-recall-toggle"
                  on={toggleRecall}
                />
                {recallError ? (
                  <p
                    className="cf-status-urgent"
                    role="alert"
                    style={{ padding: "0 16px 12px", margin: 0 }}
                  >
                    {recallError}
                  </p>
                ) : null}
              </DBlk>
            ) : null}
            {callDetail?.besoinDetail ? (
              <DBlk>
                <div className="cf-notes">
                  <div className="cf-notes-k">Besoin</div>
                  <p className="cf-notes-v">{callDetail.besoinDetail}</p>
                </div>
              </DBlk>
            ) : null}
            {callDetail?.recordingUrl ? (
              <DBlk>
                <div className="cf-call">
                  <div className="cf-call-k">Enregistrement</div>
                  {audioSrc ? (
                    <CallRecordingPlayer src={audioSrc} />
                  ) : audioSignFailed ? (
                    <p style={RECORDING_UNAVAILABLE_STYLE}>
                      Enregistrement indisponible
                    </p>
                  ) : null}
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
      <style>{DEVIS_ACT_PRESS_STYLE}</style>
      <div className="client-fiche client-fiche--immersive">
        <FicheShell
          name={c.name}
          status={statusOf({ ...c, callback: wantsRecall })}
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