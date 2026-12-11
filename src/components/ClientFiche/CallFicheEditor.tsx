/* Édition des infos client d'un appel (fiche Réception) : nom, téléphone, e-mail, adresse, notes. */
import { useEffect, useRef, useState } from "react"
import type { CallFicheEdit } from "../../store/calls"
import "../NewAppointment/NewAppointment.css"

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function CallFicheEditor({
  initial,
  focusNotes = false,
  onSave,
  onClose,
}: {
  initial: CallFicheEdit
  focusNotes?: boolean
  onSave: (edit: CallFicheEdit) => Promise<{ ok: true } | { ok: false; error: string }>
  onClose: () => void
}) {
  const [name, setName] = useState(initial.name)
  const [phone, setPhone] = useState(initial.phone)
  const [email, setEmail] = useState(initial.email)
  const [address, setAddress] = useState(initial.address)
  const [notes, setNotes] = useState(initial.notes)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const nameRef = useRef<HTMLInputElement>(null)
  const notesRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = focusNotes ? notesRef.current : nameRef.current
      el?.focus()
    })
    return () => cancelAnimationFrame(id)
  }, [focusNotes])

  const emailError = email.trim() && !EMAIL_RE.test(email.trim()) ? "Adresse e-mail invalide." : ""
  const canSave = name.trim().length > 0 && !emailError && !saving

  const save = async () => {
    if (!canSave) return
    setSaving(true)
    setError("")
    const res = await onSave({ name, phone, email, address, notes })
    setSaving(false)
    if (!res.ok) {
      setError(res.error)
      return
    }
    onClose()
  }

  return (
    <div className="new-appointment">
      <h1 className="new-appointment__title">Modifier la fiche</h1>
      <div className="new-appointment__scroll">
        <div className="new-appointment__card">
          <input
            ref={nameRef}
            type="text"
            className="new-appointment__field new-appointment__field--strong"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nom du client"
            autoComplete="off"
          />
          <div className="new-appointment__sep" />
          <input
            type="tel"
            inputMode="tel"
            className="new-appointment__field"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Téléphone"
            autoComplete="tel"
          />
          <div className="new-appointment__sep" />
          <input
            type="email"
            inputMode="email"
            className="new-appointment__field"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="E-mail"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={emailError ? true : undefined}
          />
          <div className="new-appointment__sep" />
          <input
            type="text"
            className="new-appointment__field"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Adresse"
            autoComplete="off"
          />
        </div>
        {emailError ? (
          <div className="new-appointment__notes" aria-live="polite">
            <p className="new-appointment__note new-appointment__note--error" role="alert">
              {emailError}
            </p>
          </div>
        ) : null}
        <div className="new-appointment__card">
          <textarea
            ref={notesRef}
            className="new-appointment__textarea"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (code d'accès, préférences, matériel…)"
            rows={4}
          />
        </div>
      </div>
      <footer className="new-appointment__footer">
        {error ? (
          <p role="alert" style={{ margin: "0 0 8px", color: "#ff3b30", fontSize: 15, textAlign: "center" }}>
            {error}
          </p>
        ) : null}
        <button type="button" className="new-appointment__save" disabled={!canSave} onClick={() => void save()}>
          {saving ? "Enregistrement…" : "Enregistrer"}
        </button>
      </footer>
    </div>
  )
}
