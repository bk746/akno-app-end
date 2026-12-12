/* Briques fiche client — FicheShell (Contacts iOS 26 poster). */
import { useEffect, useRef, type ReactNode, type RefObject } from "react"
import { motion } from "motion/react"
import { ChevronRight, type LucideIcon } from "lucide-react"
import { hapticTap } from "./haptics"
import { initials } from "./initials"

export type FAct = { I: LucideIcon; l: string; on?: () => void; dis?: boolean }

export type Tab = "det" | "hist"

const COLLAPSE_PX = 120
const STUCK_RAMP_PX = 24
const PRESS_SPRING = { type: "spring" as const, stiffness: 520, damping: 32, mass: 0.7 }
const PRESS_TAP = { scale: 0.92, opacity: 0.88 }

export function DarkAvatar({ name, size = 120 }: { name: string; size?: number }) {
  const lab = initials(name)
  return (
    <span
      aria-hidden
      className="cf-avatar"
      style={{ width: size, height: size, fontSize: 48 }}
    >
      {lab}
    </span>
  )
}

function useScrollProgress(
  scrollRef: RefObject<HTMLElement | null>,
  rootRef: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const scroll = scrollRef.current
    const root = rootRef.current
    if (!scroll || !root) return

    const tools = scroll.querySelector<HTMLElement>(".cf-sticky-tools")

    const update = () => {
      const p = Math.min(1, Math.max(0, scroll.scrollTop / COLLAPSE_PX))
      root.style.setProperty("--cf-progress", String(p))
      // Voile glass : visible seulement quand la barre d'outils est réellement collée en haut.
      let stuck = 0
      if (tools) {
        const stickTop = parseFloat(getComputedStyle(tools).top) || 0
        const toolsTop = tools.getBoundingClientRect().top - scroll.getBoundingClientRect().top
        stuck = Math.min(1, Math.max(0, (stickTop + STUCK_RAMP_PX - toolsTop) / STUCK_RAMP_PX))
      }
      root.style.setProperty("--cf-stuck", stuck.toFixed(3))
    }

    update()
    scroll.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update, { passive: true })
    return () => {
      scroll.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [scrollRef, rootRef])
}

function ActBtn({ a }: { a: FAct }) {
  const on = !a.dis && !!a.on
  return (
    <motion.button
      type="button"
      whileTap={on ? PRESS_TAP : undefined}
      transition={PRESS_SPRING}
      disabled={a.dis || !a.on}
      onClick={() => {
        void hapticTap()
        a.on?.()
      }}
      className="cf-act"
      aria-label={a.l}
    >
      <span className="cf-act-circle cf-glass-dark" style={{ opacity: on ? 1 : 0.4 }}>
        <a.I size={20} strokeWidth={1.75} />
      </span>
    </motion.button>
  )
}

export function Segmented<T extends string>({
  value,
  items,
  onPick,
  label,
  layoutId,
}: {
  value: T
  items: [T, ReactNode][]
  onPick: (v: T) => void
  label: string
  layoutId: string
}) {
  return (
    <div role="tablist" aria-label={label} className="cf-seg cf-glass-dark">
      {items.map(([k, l]) => {
        const on = value === k
        return (
          <motion.button
            key={k}
            role="tab"
            type="button"
            aria-selected={on}
            whileTap={PRESS_TAP}
            transition={PRESS_SPRING}
            onClick={() => {
              if (!on) {
                void hapticTap("select")
                onPick(k)
              }
            }}
            className="cf-seg-btn"
          >
            {on && (
              <motion.span
                layoutId={layoutId}
                aria-hidden
                className="cf-seg-pill"
                transition={{
                  type: "spring",
                  stiffness: 520,
                  damping: 40,
                  mass: 0.7,
                }}
              />
            )}
            <span className="cf-seg-label">{l}</span>
          </motion.button>
        )
      })}
    </div>
  )
}

export const DBlk = ({
  children,
  className = "",
}: {
  children: ReactNode
  className?: string
}) => <div className={`cf-dblk ${className}`.trim()}>{children}</div>

export function DRow({
  l,
  v,
  on,
  first,
  dataTour,
}: {
  l: string
  v: ReactNode
  on?: () => void
  first?: boolean
  link?: boolean
  dataTour?: string
}) {
  return (
    <motion.button
      type="button"
      whileTap={PRESS_TAP}
      transition={PRESS_SPRING}
      onClick={on}
      data-tour={dataTour}
      className={`cf-drow${first ? " cf-drow--first" : ""}`}
    >
      <span className="cf-drow-text">
        <span className="cf-drow-label">{l}</span>
        <span className="cf-drow-value">{v}</span>
      </span>
      <ChevronRight size={18} strokeWidth={2} className="cf-drow-chevron" />
    </motion.button>
  )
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
  const rootRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  useScrollProgress(scrollRef, rootRef)

  return (
    <div ref={rootRef} className="cf-push">
      <div data-ios-scroll-header className="cf-head">
        {onEdit ? (
          <motion.button
            type="button"
            className="cf-edit cf-glass-dark"
            aria-label={editLabel}
            whileTap={PRESS_TAP}
            transition={PRESS_SPRING}
            onClick={() => {
              void hapticTap()
              onEdit()
            }}
          >
            {editLabel}
          </motion.button>
        ) : null}
        <div className="cf-head-row">
          <div data-inline-title className="cf-head-title">
            <div className="cf-head-title-text">{name}</div>
          </div>
        </div>
      </div>
      <div ref={scrollRef} data-ios-scroll className="cf-scroll">
        <div className="cf-hero">
          <div className="cf-hero-id cf-hero-collapsible">
            {avatar}
            <h1 className="cf-name">{name}</h1>
            {status && <div className="cf-status">{status}</div>}
          </div>
        </div>
        <div className="cf-sticky-tools">
          <div className="cf-sticky-tools-bg" aria-hidden />
          <div className="cf-acts">{acts.map((a) => <ActBtn key={a.l} a={a} />)}</div>
          <div className="cf-seg-wrap">
            <Segmented
              label="Détails ou historique"
              layoutId={`fiche-seg-${name}`}
              value={tab}
              onPick={onTab}
              items={[
                ["det", "Détails"],
                ["hist", "Historique"],
              ]}
            />
          </div>
        </div>
        <div className="cf-body">{children}</div>
        <div aria-hidden className="cf-foot" />
      </div>
    </div>
  )
}