/* Fiche client de l'ancienne app Akno (MFiche dans AknoApp.tsx + FicheShell),
   en contenu autonome pour être rendue dans PushPage. Aucun réseau, aucun store. */
import { useState } from "react"
import { CalendarDays, CreditCard, FileText, MessageSquareText, Navigation, Phone, Receipt, Send } from "lucide-react"
import { FicheShell, DBlk, DRow, DarkAvatar, type FAct, type Tab } from "./FicheShell"
import { formatPhonePairs } from "./phone"
import { DEMO_CLIENT, clientFromRow } from "./demo"
import type { ClientFicheModel, HistItem } from "./types"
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

export type ClientFicheProps = Partial<ClientFicheModel> & {
  /** Affiche le bouton retour en verre de l'ancienne fiche. Désactivé par défaut : PushPage en fournit déjà un. */
  showBack?: boolean
  onBack?: () => void
  onEdit?: () => void
  motif?: string
  time?: string
  recall?: boolean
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

export function ClientFiche(props: ClientFicheProps) {
  const named = !!(props.name || props.motif || props.time || props.recall != null || props.lastCall)
  const fromRow = named
    ? clientFromRow({
        name: props.name || DEMO_CLIENT.name,
        motif: props.motif ?? props.lastCall?.text,
        time: props.time ?? props.lastCall?.when,
        recall: props.recall ?? props.callback,
        urgent: props.urgent,
      })
    : DEMO_CLIENT
  const c: ClientFicheModel = {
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
    lastCall: props.lastCall ?? fromRow.lastCall ?? (props.motif || props.time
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

  const acts: FAct[] = [
    {
      I: MessageSquareText,
      l: "Message",
      on: raw ? noop : undefined,
      dis: !raw,
    },
    { I: Phone, l: "Appeler", on: raw ? noop : undefined, dis: !raw },
    {
      I: Navigation,
      l: "Itinéraire",
      on: addr ? noop : undefined,
      dis: !addr,
    },
    { I: Receipt, l: "Devis", on: noop },
  ]

  const darkBody = tab === "hist"
    ? (hist.length
      ? (
          <DBlk>
            {hist.map((h, i) => {
              const Icon = HIST_ICON[h.kind] || Phone
              return (
                <div key={`${h.t}-${i}`} className={`cf-hist-row${i ? "" : " cf-hist-row--first"}`}>
                  <span className="cf-hist-icon"><Icon size={16} strokeWidth={1.65} /></span>
                  <span className="cf-hist-text">
                    <span className="cf-hist-t">{h.t}</span>
                    <span className="cf-hist-d">{h.d}</span>
                  </span>
                </div>
              )
            })}
          </DBlk>
        )
      : <p className="cf-empty-hist">Aucun historique pour l'instant.</p>)
    : (
      <>
        {c.lastCall && (
          <DBlk>
            <div className="cf-call">
              <div className="cf-call-k">Dernier appel</div>
              <div className="cf-call-when">{c.lastCall.when}</div>
              {c.lastCall.text && <p className="cf-call-text">{c.lastCall.text}</p>}
            </div>
          </DBlk>
        )}
        {(raw || email || addr) ? (
          <DBlk>
            {raw && <DRow first l="Téléphone" v={ph} on={noop} />}
            {email && <DRow first={!raw} l="E-mail" v={email} on={noop} />}
            {addr && <DRow first={!raw && !email} l="Adresse" v={addr} on={noop} />}
          </DBlk>
        ) : (
          <DBlk><div className="cf-empty">Aucune coordonnée. Touchez Modifier.</div></DBlk>
        )}
        <DBlk>
          <div className="cf-notes">
            <div className="cf-notes-k">Notes</div>
            <p className={`cf-notes-v${notes ? "" : " is-empty"}`}>
              {notes || "Aucune note. Code d'accès, préférences, matériel…"}
            </p>
          </div>
        </DBlk>
      </>
    )

  return (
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
  )
}

export default ClientFiche
