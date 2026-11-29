/* Briques de la fiche client sombre, reprises de l'ancienne app :
   FicheShell / ActBtn / DBlk / DRow (src/components/m/Fiche.tsx),
   Segmented (src/components/nav/IosPage.tsx),
   BackBtn / GlassBtn / PushScroll (src/components/m/MPage.tsx).
   Tailwind converti en classes CSS (ClientFiche.css). */
import { useEffect, useRef, type ReactNode, type RefObject } from "react"
import { motion } from "motion/react"
import { ChevronRight, type LucideIcon } from "lucide-react"
import { hapticTap } from "./haptics"
import { initials } from "./initials"

export type FAct = { I: LucideIcon; l: string; on?: () => void; dis?: boolean }

export type Tab = "det" | "hist"

export function DarkAvatar({ name, size = 96 }: { name: string; size?: number }) {
  const lab = initials(name)
  return (
    <span
      aria-hidden
      className="cf-avatar"
      style={{ width: size, height: size, fontSize: 40 }}
    >
      {lab}
    </span>
  )
}

function ActBtn({ a }: { a: FAct }) {
  const on = !a.dis && !!a.on
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.97 }}
      disabled={a.dis || !a.on}
      onClick={() => {
        void hapticTap()
        a.on?.()
      }}
      className="cf-act"
      aria-label={a.l}
    >
      <span className="cf-act-circle" style={{ opacity: on ? 1 : 0.4 }}>
        <a.I size={22} strokeWidth={1.65} />
      </span>
      <span className="cf-act-label">{a.l}</span>
    </motion.button>
  )
}

export function Segmented<T extends string>({
  value, items, onPick, label, layoutId,
}: {
  value: T
  items: [T, ReactNode][]
  onPick: (v: T) => void
  label: string
  layoutId: string
}) {
  return (
    <div role="tablist" aria-label={label} className="cf-seg">
      {items.map(([k, l]) => {
        const on = value === k
        return (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={on}
            onClick={() => { if (!on) { void hapticTap("select"); onPick(k) } }}
            className="cf-seg-btn"
          >
            {on && (
              <motion.span
                layoutId={layoutId}
                aria-hidden
                className="cf-seg-pill"
                transition={{ type: "spring", stiffness: 520, damping: 40, mass: .7 }}
              />
            )}
            <span className="cf-seg-label">{l}</span>
          </button>
        )
      })}
    </div>
  )
}

export const DBlk = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`cf-dblk ${className}`.trim()}>{children}</div>
)

export function DRow({
  l,
  v,
  on,
  first,
  link,
}: {
  l: string
  v: ReactNode
  on?: () => void
  first?: boolean
  link?: boolean
}) {
  return (
    <button
      type="button"
      onClick={on}
      className={`cf-drow${first ? " cf-drow--first" : ""}`}
    >
      <span className="cf-drow-text">
        <span className="cf-drow-label">{l}</span>
        <span className={`cf-drow-value${link ? " cf-drow-value--link" : ""}`}>
          {v}
        </span>
      </span>
      <ChevronRight size={18} strokeWidth={2} className="cf-drow-chevron" />
    </button>
  )
}

function useIosScrollCompact({
  scrollRef, sentinelRef, headerRef, rootMargin = "0px 0px -8px 0px",
}: {
  scrollRef: RefObject<HTMLElement | null>
  sentinelRef: RefObject<HTMLElement | null>
  headerRef: RefObject<HTMLElement | null>
  rootMargin?: string
}) {
  useEffect(() => {
    const root = scrollRef.current, sent = sentinelRef.current, head = headerRef.current
    if (!root || !sent || !head) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) head.removeAttribute("data-compact")
      else head.setAttribute("data-compact", "true")
    }, { root, threshold: 0, rootMargin })
    io.observe(sent)
    return () => io.disconnect()
  }, [scrollRef, sentinelRef, headerRef, rootMargin])
}

export function FicheShell({
  name,
  status,
  avatar,
  acts,
  tab,
  onTab,
  onEdit,
  editLabel = "Modifier",
  children,
}: {
  name: string
  status?: ReactNode
  avatar: ReactNode
  acts: FAct[]
  tab: Tab
  onTab: (t: Tab) => void
  onEdit?: () => void
  editLabel?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const headBarRef = useRef<HTMLDivElement>(null)
  useIosScrollCompact({ scrollRef: ref, sentinelRef, headerRef: headBarRef, rootMargin: "0px 0px -8px 0px" })

  return (
    <div className="cf-push">
      <div ref={headBarRef} data-ios-scroll-header className="cf-head">
        {onEdit ? (
          <motion.button
            type="button"
            className="cf-edit"
            aria-label={editLabel}
            whileTap={{ scale: 0.97 }}
            onClick={() => {
              void hapticTap()
              onEdit()
            }}
          >
            {editLabel}
          </motion.button>
        ) : null}
        <div data-scroll-bar aria-hidden className="cf-head-bar" />
        <div className="cf-head-row">
          <div data-inline-title className="cf-head-title">
            <div className="cf-head-title-text">{name}</div>
          </div>
        </div>
      </div>
      <div ref={ref} data-ios-scroll className="cf-scroll">
        <div aria-hidden className="cf-sentinel-wrap">
          <div ref={sentinelRef} data-ios-scroll-sentinel className="cf-sentinel" />
        </div>
        <div className="cf-hero">
          <div className="cf-hero-id">
            {avatar}
            <h1 className="cf-name">{name}</h1>
            {status && <div className="cf-status">{status}</div>}
          </div>
          <div className="cf-acts">{acts.map(a => <ActBtn key={a.l} a={a} />)}</div>
          <div className="cf-seg-wrap">
            <Segmented
              label="Détails ou historique"
              layoutId={`fiche-seg-${name}`}
              value={tab}
              onPick={onTab}
              items={[["det", "Détails"], ["hist", "Historique"]]}
            />
          </div>
        </div>
        <div className="cf-body">{children}</div>
        <div aria-hidden className="cf-foot" />
      </div>
    </div>
  )
}
