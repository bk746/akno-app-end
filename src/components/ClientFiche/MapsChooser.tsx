/* Feuille d'actions « Itinéraire » : Plans, Waze ou Google Maps (style feuille iOS de la fiche RDV). */
import { createPortal } from "react-dom"
import "../AppointmentFiche/AppointmentFiche.css"

export function mapsLinks(address: string) {
  const q = encodeURIComponent(address.trim())
  return {
    plans: `https://maps.apple.com/?daddr=${q}`,
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${q}`,
  }
}

export function MapsChooser({
  address,
  open,
  onClose,
}: {
  address: string
  open: boolean
  onClose: () => void
}) {
  if (!open || !address.trim() || typeof document === "undefined") return null
  const links = mapsLinks(address)
  const linkBtnStyle = {
    color: "#007aff",
    textDecoration: "none",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  } as const
  return createPortal(
    <div className="appt-fiche-sheet-root" role="presentation" onClick={onClose}>
      <div
        className="appt-fiche-sheet"
        role="dialog"
        aria-labelledby="cf-maps-title"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="cf-maps-title" className="appt-fiche-sheet__msg">
          Itinéraire vers {address}
        </p>
        <a
          href={links.plans}
          target="_blank"
          rel="noopener noreferrer"
          className="appt-fiche-sheet__btn"
          style={linkBtnStyle}
          onClick={onClose}
        >
          Plans
        </a>
        <a
          href={links.waze}
          target="_blank"
          rel="noopener noreferrer"
          className="appt-fiche-sheet__btn"
          style={linkBtnStyle}
          onClick={onClose}
        >
          Waze
        </a>
        <a
          href={links.google}
          target="_blank"
          rel="noopener noreferrer"
          className="appt-fiche-sheet__btn"
          style={linkBtnStyle}
          onClick={onClose}
        >
          Google Maps
        </a>
      </div>
      <button type="button" className="appt-fiche-sheet__btn appt-fiche-sheet__btn--cancel" onClick={onClose}>
        Annuler
      </button>
    </div>,
    document.body,
  )
}
