import { useLayoutEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

const CHAR_SPRING = {
  type: "spring" as const,
  stiffness: 300,
  damping: 30,
};

const CHAR_STAGGER_S = 0.025;

const CAPTION_TRANSITION = { duration: 0.25, ease: [0.32, 0.72, 0, 1] as const };

const VALUE_SLOT_HEIGHT_PX = 64;
const CAPTION_SLOT_HEIGHT_PX = 25;
/** Marge pour blur (6px) + déplacement y (40%) sans rogner. */
const VALUE_BLEED_V_PX = 14;
const VALUE_BLEED_H_PX = 12;
const CAPTION_BLEED_PX = 10;

const VALUE_ROW_CLASS = "bot-header__value facturation-page__amount";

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
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;pointer-events:none;margin:0;line-height:1.2;";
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
      className="facturation-animated-number__value-slot"
      style={{
        position: "relative",
        boxSizing: "border-box",
        width: clipWidth > 0 ? clipWidth : undefined,
        maxWidth: "100%",
        height: VALUE_SLOT_HEIGHT_PX,
        marginTop: 16,
        marginLeft: "auto",
        marginRight: "auto",
      }}
    >
      <div
        className="facturation-animated-number__value-clip"
        style={{
          position: "absolute",
          top: -VALUE_BLEED_V_PX,
          right: -VALUE_BLEED_H_PX,
          bottom: -VALUE_BLEED_V_PX,
          left: -VALUE_BLEED_H_PX,
          boxSizing: "border-box",
          display: "grid",
          placeItems: "center",
          overflow: "visible",
          padding: `${VALUE_BLEED_V_PX}px ${VALUE_BLEED_H_PX}px`,
        }}
      >
        <AnimatePresence initial={false} mode="sync">
          <motion.div
            key={value}
            className={VALUE_ROW_CLASS}
            aria-label={value}
            style={{
              gridArea: "1 / 1",
              display: "flex",
              flexWrap: "nowrap",
              alignItems: "center",
              justifyContent: "center",
              margin: 0,
              whiteSpace: "nowrap",
              lineHeight: 1.2,
              pointerEvents: "none",
            }}
          >
            {chars.map((char, index) => (
              <motion.span
                key={`${value}-${index}`}
                initial={{ y: "40%", opacity: 0, filter: "blur(6px)" }}
                animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
                exit={{ y: "-40%", opacity: 0, filter: "blur(6px)" }}
                transition={{
                  ...CHAR_SPRING,
                  delay: index * CHAR_STAGGER_S,
                }}
                style={{ display: "inline-block", lineHeight: 1.2 }}
              >
                {char === " " ? "\u00a0" : char}
              </motion.span>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function AnimatedCaption({ caption }: { caption: string }) {
  return (
    <div
      className="facturation-animated-number__caption-slot"
      style={{
        position: "relative",
        width: "100%",
        height: CAPTION_SLOT_HEIGHT_PX,
        marginTop: 8,
      }}
    >
      <div
        className="facturation-animated-number__caption-clip"
        style={{
          position: "absolute",
          top: -CAPTION_BLEED_PX,
          right: -CAPTION_BLEED_PX,
          bottom: -CAPTION_BLEED_PX,
          left: -CAPTION_BLEED_PX,
          display: "grid",
          placeItems: "center",
          overflow: "visible",
          padding: CAPTION_BLEED_PX,
        }}
      >
        <AnimatePresence initial={false} mode="sync">
          <motion.p
            key={caption}
            className="bot-header__caption"
            initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
            transition={CAPTION_TRANSITION}
            style={{
              gridArea: "1 / 1",
              margin: 0,
              width: "max-content",
              maxWidth: "calc(100% - 8px)",
              textAlign: "center",
              lineHeight: 1.25,
              pointerEvents: "none",
            }}
          >
            {caption}
          </motion.p>
        </AnimatePresence>
      </div>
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