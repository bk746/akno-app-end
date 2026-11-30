import { useLayoutEffect, useMemo, useState, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";

const CHAR_SPRING = {
  type: "spring" as const,
  stiffness: 300,
  damping: 30,
};

const CHAR_STAGGER_S = 0.025;

const CAPTION_TRANSITION = { duration: 0.25, ease: [0.32, 0.72, 0, 1] as const };

const VALUE_CLIP_HEIGHT_PX = 64;
const CAPTION_CLIP_HEIGHT_PX = 50;

const VALUE_ROW_CLASS = "bot-header__value facturation-page__amount";

const EDGE_GRADIENT: CSSProperties = {
  position: "absolute",
  left: 0,
  right: 0,
  height: 13,
  pointerEvents: "none",
  zIndex: 2,
};

function ClipEdgeFade() {
  return (
    <>
      <div
        aria-hidden
        style={{
          ...EDGE_GRADIENT,
          top: 0,
          background: "linear-gradient(to bottom, #000 0%, transparent 100%)",
        }}
      />
      <div
        aria-hidden
        style={{
          ...EDGE_GRADIENT,
          bottom: 0,
          background: "linear-gradient(to top, #000 0%, transparent 100%)",
        }}
      />
    </>
  );
}

type AnimatedNumberProps = {
  value: string;
  caption: string;
  /** Valeurs démo pour fixer la largeur au maximum (évite le décalage horizontal). */
  valueStrings?: readonly string[];
};

function useMaxTextWidth(
  samples: readonly string[],
  className: string,
): number {
  const key = samples.join("\0");
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const probe = document.createElement("span");
    probe.className = className;
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;pointer-events:none;margin:0;";
    document.body.appendChild(probe);
    let max = 0;
    for (const text of samples) {
      probe.textContent = text;
      max = Math.max(max, probe.getBoundingClientRect().width);
    }
    document.body.removeChild(probe);
    setWidth(Math.ceil(max));
  }, [key, className]);

  return width;
}

function AnimatedValue({
  value,
  clipWidth,
}: {
  value: string;
  clipWidth: number;
}) {
  const chars = useMemo(() => Array.from(value), [value]);

  return (
    <div
      className="facturation-animated-number__value-clip"
      style={{
        position: "relative",
        boxSizing: "border-box",
        width: clipWidth > 0 ? clipWidth : undefined,
        maxWidth: "100%",
        height: VALUE_CLIP_HEIGHT_PX,
        marginTop: 16,
        marginLeft: "auto",
        marginRight: "auto",
        overflow: "hidden",
      }}
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={value}
          className={VALUE_ROW_CLASS}
          aria-label={value}
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            height: "100%",
            display: "flex",
            flexWrap: "nowrap",
            alignItems: "center",
            justifyContent: "center",
            margin: 0,
            x: "-50%",
            whiteSpace: "nowrap",
            pointerEvents: "none",
          }}
        >
          {chars.map((char, index) => (
            <motion.span
              key={`${value}-${index}`}
              initial={{ y: "40%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: "-40%", opacity: 0 }}
              transition={{
                ...CHAR_SPRING,
                delay: index * CHAR_STAGGER_S,
              }}
              style={{
                display: "inline-block",
                willChange: "transform, opacity",
              }}
            >
              {char === " " ? "\u00a0" : char}
            </motion.span>
          ))}
        </motion.div>
      </AnimatePresence>
      <ClipEdgeFade />
    </div>
  );
}

function AnimatedCaption({ caption }: { caption: string }) {
  return (
    <div
      className="facturation-animated-number__caption-clip"
      style={{
        position: "relative",
        width: "100%",
        height: CAPTION_CLIP_HEIGHT_PX,
        marginTop: 8,
        overflow: "hidden",
      }}
    >
      <AnimatePresence initial={false}>
        <motion.p
          key={caption}
          className="bot-header__caption"
          initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
          transition={CAPTION_TRANSITION}
          style={{
            position: "absolute",
            left: "50%",
            top: 0,
            width: "max-content",
            maxWidth: "calc(100% - 8px)",
            margin: 0,
            x: "-50%",
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          {caption}
        </motion.p>
      </AnimatePresence>
      <ClipEdgeFade />
    </div>
  );
}

export function AnimatedNumber({
  value,
  caption,
  valueStrings,
}: AnimatedNumberProps) {
  const samples = valueStrings ?? [value];
  const clipWidth = useMaxTextWidth(samples, VALUE_ROW_CLASS);

  return (
    <div className="facturation-page__stats">
      <AnimatedValue value={value} clipWidth={clipWidth} />
      <AnimatedCaption caption={caption} />
    </div>
  );
}