/* Fiche client / appel réception — contenu pour PushPage. */
import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import {
  CalendarDays,
  CreditCard,
  FileText,
  MessageSquareText,
  Navigation,
  Pause,
  Phone,
  Play,
  Send,
  type LucideIcon,
} from "lucide-react"
import { useReducedMotion } from "motion/react"
import { FicheShell, DBlk, DRow, DarkAvatar, type FAct, type Tab } from "./FicheShell"
import { formatPhonePairs } from "./phone"
import { clientFromRow, emptyClientFiche } from "./demo"
import type { ClientFicheModel, HistItem } from "./types"
import { PushPage } from "../StablePushPage"
import "../ModalSheet/ModalSheet.css"
import { syncClientFromCallEdit } from "../../store/devis"
import { DevisFiche } from "../Facturation/DevisFiche"
import { FactureFiche } from "../Facturation/FactureFiche"
import { NouveauDoc } from "../Facturation/NouveauDoc"
import { draftDevisFromCall } from "../../lib/devisApi"
import { showToast } from "../AppToast"
import {
  recordingRenewDelay,
  signRecording,
  type SignedRecording,
} from "../../lib/recordings"
import {
  fetchCallDetail,
  fetchCallDetailResult,
  fetchClientHistory,
  findCallIdByListRow,
  resolveCallIdByListRow,
  type CallDetail,
  type CallFicheEdit,
  updateCallFiche,
  updateCallRappelSouhaite,
} from "../../store/calls"
import type { TranscriptTurn } from "../../lib/voice/transcriptClean"
import { duplicateDevisDirect } from "../../store/devis"
import { createFactureFromDevis } from "../../store/factures"
import { CallFicheEditor } from "./CallFicheEditor"
import { MapsChooser } from "./MapsChooser"
import "./ClientFiche.css"

export type { ClientFicheModel, HistItem }
export { clientFromRow, emptyClientFiche }

const HIST_ICON = {
  phone: Phone,
  calendar: CalendarDays,
  send: Send,
  file: FileText,
  receipt: FileText,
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

const TRANSCRIPT_PREVIEW_TURNS = 5

function CallTranscript({ turns }: { turns: TranscriptTurn[] }) {
  const [expanded, setExpanded] = useState(false)
  if (!turns.length) return null

  const hidden = turns.length > TRANSCRIPT_PREVIEW_TURNS
  const visible = expanded || !hidden ? turns : turns.slice(0, TRANSCRIPT_PREVIEW_TURNS)
  const countLabel =
    turns.length === 1 ? "1 échange" : `${turns.length} échanges`

  return (
    <DBlk>
      <div className="cf-transcript">
        <div className="cf-notes-k">Transcription</div>
        <div className="cf-transcript-thread" role="log" aria-label="Transcription de l'appel">
          {visible.map((turn, i) => (
            <div
              key={`${turn.speaker}-${i}-${turn.text.slice(0, 24)}`}
              className={`cf-transcript-turn cf-transcript-turn--${turn.speaker === "akno" ? "akno" : "client"}`}
            >
              <span className="cf-transcript-who">{turn.label}</span>
              <p className="cf-transcript-text">{turn.text}</p>
            </div>
          ))}
        </div>
        {hidden ? (
          <button
            type="button"
            className="cf-transcript-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded
              ? "Réduire"
              : `Voir toute la transcription (${countLabel})`}
          </button>
        ) : null}
      </div>
    </DBlk>
  )
}

function CallRecordingPlayer({
  src,
  onPlayingChange,
  onLoadError,
}: {
  src: string
  onPlayingChange?: (playing: boolean) => void
  /** Lien expiré ou refusé : le parent renouvelle le lien (une fois) au lieu d'afficher « indisponible ». */
  onLoadError?: () => boolean
}) {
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
    const onError = () => {
      if (onLoadError?.()) return
      setUnavailable(true)
    }
    const onPlay = () => {
      setPlaying(true)
      onPlayingChange?.(true)
    }
    const onPause = () => {
      setPlaying(false)
      onPlayingChange?.(false)
    }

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
  }, [src, onLoadError, onPlayingChange])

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
  const [detailError, setDetailError] = useState("")
  const [detailTick, setDetailTick] = useState(0)
  const [audio, setAudio] = useState<SignedRecording | null>(null)
  const audioSrc = audio?.url ?? null
  const [audioSignFailed, setAudioSignFailed] = useState(false)
  const [audioTick, setAudioTick] = useState(0)
  const audioPlayingRef = useRef(false)
  const audioRenewPendingRef = useRef(false)
  const audioRetriedRef = useRef(false)
  const [editOpen, setEditOpen] = useState<null | "fiche" | "notes">(null)
  const [mapsOpen, setMapsOpen] = useState(false)
  const [history, setHistory] = useState<HistItem[] | null>(null)
  const [historyError, setHistoryError] = useState("")
  const [historyTick, setHistoryTick] = useState(0)
  const [nouveauDevisId, setNouveauDevisId] = useState<string | null>(null)
  const [factureFicheId, setFactureFicheId] = useState<string | null>(null)
  const [devisTick, setDevisTick] = useState(0)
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
    setDetailError("")
    void fetchCallDetailResult(resolvedCallId).then((res) => {
      if (!active) return
      if (res.ok) setCallDetail(res.detail)
      else setDetailError(res.error)
    })
    return () => {
      active = false
    }
  }, [resolvedCallId, detailTick])

  useEffect(() => {
    setRecallOverride(null)
    setRecallError("")
  }, [resolvedCallId])

  useEffect(() => {
    const path = callDetail?.recordingUrl
    if (!path) {
      setAudio(null)
      setAudioSignFailed(false)
      return
    }
    let active = true
    setAudioSignFailed(false)
    void signRecording(path).then((rec) => {
      if (!active) return
      setAudio((prev) => (prev && rec && prev.url === rec.url ? prev : rec))
      setAudioSignFailed(!rec)
    })
    return () => {
      active = false
    }
  }, [callDetail?.recordingUrl, audioTick])

  // Lien signé valable 1 h : renouvelé 5 min avant expiration (après la lecture en cours).
  useEffect(() => {
    const delay = recordingRenewDelay(audio)
    if (delay == null) return
    const id = window.setTimeout(() => {
      if (audioPlayingRef.current) audioRenewPendingRef.current = true
      else setAudioTick((t) => t + 1)
    }, delay)
    return () => window.clearTimeout(id)
  }, [audio])

  const onAudioPlayingChange = useCallback((playing: boolean) => {
    audioPlayingRef.current = playing
    if (!playing && audioRenewPendingRef.current) {
      audioRenewPendingRef.current = false
      setAudioTick((t) => t + 1)
    }
  }, [])

  const onAudioLoadError = useCallback((): boolean => {
    if (audioRetriedRef.current || audio?.expiresAt == null) return false
    audioRetriedRef.current = true
    setAudioTick((t) => t + 1)
    return true
  }, [audio])

  useEffect(() => {
    audioRetriedRef.current = false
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
        history: history ?? fromRow.history ?? [],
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

  const sendSms = raw
    ? () => {
        window.location.href = `sms:${raw}`
      }
    : undefined

  const sendMail = email
    ? () => {
        window.location.href = `mailto:${encodeURIComponent(email)}`
      }
    : undefined

  const openMaps = addr ? () => setMapsOpen(true) : undefined

  // Historique réel du client (appels, RDV, devis, factures, chantiers) pour une fiche ouverte depuis un appel.
  const historyName = callDetail?.name ?? ""
  const historyPhone = callDetail?.phone ?? ""
  useEffect(() => {
    if (!resolvedCallId || props.history?.length || !callDetail) return
    let active = true
    setHistoryError("")
    void fetchClientHistory({ name: historyName, phone: historyPhone }).then((res) => {
      if (!active) return
      if (res.ok) setHistory(res.items.map(({ kind, t, d }) => ({ kind, t, d })))
      else setHistoryError(res.error)
    })
    return () => {
      active = false
    }
  }, [resolvedCallId, props.history?.length, callDetail, historyName, historyPhone, historyTick])

  const ficheEditInitial: CallFicheEdit = {
    name: callDetail?.name ?? c.name ?? "",
    phone: c.phone ?? "",
    email,
    address: addr,
    notes,
  }

  const saveFiche = async (edit: CallFicheEdit) => {
    if (!resolvedCallId) return { ok: false as const, error: "Appel introuvable." }
    const previousName = callDetail?.name ?? c.name ?? ""
    const res = await updateCallFiche(resolvedCallId, edit)
    if (!res.ok) return res
    if (res.detail) setCallDetail(res.detail)
    /* AD-134 · mêmes coordonnées dans l'onglet Clients (fiche client + renommage). */
    try {
      await syncClientFromCallEdit(previousName, edit)
    } catch {
      /* l'appel est enregistré : la fiche client se resynchronisera au prochain chargement */
    }
    setHistoryTick((t) => t + 1)
    return { ok: true as const }
  }

  /* AD-134 · « Modifier » ouvre toujours l'éditeur (avant, rien ne se passait tant que l'appel
     n'était pas chargé, et la feuille s'ouvrait DERRIÈRE la page poussée). */
  const onEditFiche =
    props.onEdit ??
    (() => {
      if (!resolvedCallId) {
        showToast("Cet appel n'est pas encore chargé. Réessaie dans un instant.", "error")
        return
      }
      setEditOpen("fiche")
    })

  const acts: FAct[] = [
    {
      I: MessageSquareText,
      l: "Message",
      on: sendSms,
      dis: !raw,
    },
    { I: Phone, l: "Appeler", on: dial, dis: !raw },
    {
      I: Navigation,
      l: "Itinéraire",
      on: openMaps,
      dis: !addr,
    },
    {
      I: draftLoading ? DevisLoadingIconAct : FileText,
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
        showToast(res.error, "error")
        return
      }
      setDevisFicheId(res.devisId)
    } catch {
      const msg = "Impossible de créer le devis pour le moment."
      setDraftError(msg)
      showToast(msg, "error")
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
          historyError ? (
            <div className="cf-empty-hist" role="alert">
              <p style={{ margin: "0 0 12px" }}>{historyError}</p>
              <button type="button" style={DEVIS_BTN_STYLE} onClick={() => setHistoryTick((t) => t + 1)}>
                Réessayer
              </button>
            </div>
          ) : resolvedCallId && callDetail && history == null && !props.history?.length ? (
            <p className="cf-empty-hist">Chargement…</p>
          ) : (
            <p className="cf-empty-hist">Aucun historique pour l&apos;instant.</p>
          )
          )
      : resolvedCallId && !callDetail
        ? detailError
          ? (
            <div className="cf-empty-hist" role="alert">
              <p style={{ margin: "0 0 12px" }}>{detailError}</p>
              <button
                type="button"
                style={DEVIS_BTN_STYLE}
                onClick={() => {
                  setDetailError("")
                  setDetailTick((t) => t + 1)
                }}
              >
                Réessayer
              </button>
            </div>
            )
          : (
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
                    <CallRecordingPlayer
                      src={audioSrc}
                      onPlayingChange={onAudioPlayingChange}
                      onLoadError={onAudioLoadError}
                    />
                  ) : audioSignFailed ? (
                    <p style={RECORDING_UNAVAILABLE_STYLE}>
                      Enregistrement indisponible
                    </p>
                  ) : (
                    <div className="cf-rec-skeleton" aria-busy="true" aria-label="Chargement de l'enregistrement">
                      <span className="cf-rec-skeleton-btn" />
                      <span className="cf-rec-skeleton-line" />
                    </div>
                  )}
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
                  <DRow first={!raw} l="E-mail" v={email} on={sendMail} />
                ) : null}
                {addr ? (
                  <DRow first={!raw && !email} l="Adresse" v={addr} on={openMaps} />
                ) : null}
              </DBlk>
            ) : (
              <DBlk>
                <div className="cf-empty">Aucune coordonnée.</div>
              </DBlk>
            )}
            {callDetail?.transcriptTurns.length ? (
              <CallTranscript turns={callDetail.transcriptTurns} />
            ) : null}
            <DBlk>
              {resolvedCallId && callDetail ? (
                <button
                  type="button"
                  className="cf-notes"
                  aria-label="Modifier les notes"
                  onClick={() => setEditOpen("notes")}
                  style={{
                    display: "block",
                    width: "100%",
                    margin: 0,
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    font: "inherit",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div className="cf-notes-k">Notes</div>
                  <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
                    {notes || "Aucune note. Touche pour ajouter un code d'accès, une préférence, du matériel…"}
                  </p>
                </button>
              ) : (
                <div className="cf-notes">
                  <div className="cf-notes-k">Notes</div>
                  <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
                    {notes || "Aucune note. Code d'accès, préférences, matériel…"}
                  </p>
                </div>
              )}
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
          onEdit={onEditFiche}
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
            key={`${devisFicheId}-${devisTick}`}
            devisId={devisFicheId}
            onEditDevis={() => setNouveauDevisId(devisFicheId)}
            onDuplicateDevis={() => {
              const newId = duplicateDevisDirect(devisFicheId)
              if (newId) setDevisFicheId(newId)
            }}
            onFacturerSolde={(devisId) => {
              const factureId = createFactureFromDevis(devisId, "solde")
              if (factureId) setFactureFicheId(factureId)
            }}
            onFacturerAcompte={(devisId, percent) => {
              const factureId = createFactureFromDevis(devisId, "acompte", percent)
              if (factureId) setFactureFicheId(factureId)
            }}
            onDevisSigned={() => setHistoryTick((t) => t + 1)}
            onOpenFacture={(factureId) => setFactureFicheId(factureId)}
            onDevisDeleted={() => {
              setDevisFicheId(null)
              setHistoryTick((t) => t + 1)
            }}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={nouveauDevisId != null}
        onClose={() => setNouveauDevisId(null)}
        title=""
        transparentHeader
      >
        {nouveauDevisId ? (
          <NouveauDoc
            type="devis"
            mode="edit"
            sourceId={nouveauDevisId}
            onClose={() => setNouveauDevisId(null)}
            onSaved={() => {
              setNouveauDevisId(null)
              setDevisTick((t) => t + 1)
              setHistoryTick((t) => t + 1)
            }}
            onCreated={(id) => {
              setNouveauDevisId(null)
              setDevisFicheId(id)
              setHistoryTick((t) => t + 1)
            }}
          />
        ) : null}
      </PushPage>
      <PushPage
        open={factureFicheId != null}
        onClose={() => setFactureFicheId(null)}
        title=""
        transparentHeader
      >
        {factureFicheId ? (
          <FactureFiche
            factureId={factureFicheId}
            onOpenNouveauDoc={() => {}}
            onOpenDevis={(devisId: string) => {
              setFactureFicheId(null)
              setDevisFicheId(devisId)
            }}
            onFactureDeleted={() => {
              setFactureFicheId(null)
              setHistoryTick((t) => t + 1)
            }}
            onDocumentsChanged={() => setHistoryTick((t) => t + 1)}
          />
        ) : null}
      </PushPage>
      {/* AD-134 · feuille d'édition au-dessus de PushPage (z-index 25000) : ModalSheet (20000)
          s'ouvrait derrière la fiche, le bouton « Modifier » semblait ne rien faire. */}
      {editOpen != null && typeof document !== "undefined"
        ? createPortal(
            <div className="cf-edit-sheet-portal">
              <button
                type="button"
                className="modal-sheet-overlay cf-edit-sheet-overlay"
                aria-label="Fermer"
                onClick={() => setEditOpen(null)}
              />
              <div
                className="modal-sheet cf-edit-sheet"
                role="dialog"
                aria-modal
                aria-label="Modifier la fiche"
                style={{ background: "#F2F2F7" }}
              >
                <div className="modal-sheet-grabber">
                  <div className="modal-sheet-handle" />
                </div>
                <header className="modal-sheet-header">
                  <button
                    type="button"
                    className="modal-sheet-close"
                    aria-label="Fermer"
                    onClick={() => setEditOpen(null)}
                  >
                    <svg viewBox="0 0 16 16" fill="none" aria-hidden>
                      <path
                        d="M4 4L12 12M12 4L4 12"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </header>
                <div className="modal-sheet-content">
                  <CallFicheEditor
                    initial={ficheEditInitial}
                    focusNotes={editOpen === "notes"}
                    onSave={saveFiche}
                    onClose={() => setEditOpen(null)}
                  />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
      <MapsChooser address={addr} open={mapsOpen} onClose={() => setMapsOpen(false)} />
    </>
  )
}

export default ClientFiche