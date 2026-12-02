import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";

export type SuccessHudProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  onHidden?: () => void;
  autoHideMs?: number;
};

const APPLE_SPRING = {
  type: "spring" as const,
  stiffness: 400,
  damping: 35,
  mass: 0.85,
};

const ALLOWED_HUD_TITLES = new Set(["Devis créé", "Facture créée"]);

function AnimatedCheck() {
  return (
    <svg
      width={44}
      height={44}
      viewBox="0 0 44 44"
      fill="none"
      aria-hidden
    >
      <motion.path
        d="M12 22.5 L19.5 30 L32 14"
        stroke="#fff"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0.6 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{
          ...APPLE_SPRING,
          delay: 0.08,
        }}
      />
    </svg>
  );
}

export function SuccessHud({
  open,
  title,
  subtitle,
  onHidden,
  autoHideMs = 1400,
}: SuccessHudProps) {
  const shouldDisplay = open && ALLOWED_HUD_TITLES.has(title);

  useEffect(() => {
    if (open && !ALLOWED_HUD_TITLES.has(title)) {
      onHidden?.();
    }
  }, [open, onHidden, title]);

  useEffect(() => {
    if (!shouldDisplay) return;
    const t = window.setTimeout(() => {
      onHidden?.();
    }, autoHideMs);
    return () => window.clearTimeout(t);
  }, [autoHideMs, onHidden, shouldDisplay]);

  return createPortal(
    <AnimatePresence>
      {shouldDisplay ? (
        <motion.div
          key="success-hud"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={APPLE_SPRING}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 29000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
          }}
        >
          <div
            style={{
              width: 150,
              minHeight: 150,
              padding: "20px 16px",
              boxSizing: "border-box",
              borderRadius: 16,
              background: "rgba(30, 30, 30, 0.8)",
              WebkitBackdropFilter: "blur(20px)",
              backdropFilter: "blur(20px)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              textAlign: "center",
            }}
          >
            <AnimatedCheck />
            <p
              style={{
                margin: 0,
                color: "#fff",
                fontSize: 15,
                fontWeight: 600,
                lineHeight: 1.2,
              }}
            >
              {title}
            </p>
            {subtitle ? (
              <p
                style={{
                  margin: 0,
                  color: "rgba(255, 255, 255, 0.85)",
                  fontSize: 13,
                  fontWeight: 400,
                  lineHeight: 1.2,
                }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export default SuccessHud;