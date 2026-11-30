import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";

const CHAR_SPRING = {
  type: "spring" as const,
  stiffness: 300,
  damping: 30,
};

const CHAR_STAGGER_S = 0.025;

const CAPTION_TRANSITION = { duration: 0.25, ease: [0.32, 0.72, 0, 1] as const };

type AnimatedNumberProps = {
  value: string;
  caption: string;
};

function AnimatedValue({ value }: { value: string }) {
  const chars = useMemo(() => Array.from(value), [value]);

  return (
    <motion.p
      layout
      className="bot-header__value facturation-page__amount"
      aria-label={value}
      style={{
        display: "flex",
        flexWrap: "nowrap",
        alignItems: "baseline",
        justifyContent: "center",
      }}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {chars.map((char, index) => (
          <motion.span
            key={`${value}-${index}-${char}`}
            layout
            initial={{ y: "40%", opacity: 0, filter: "blur(6px)" }}
            animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
            exit={{ y: "-40%", opacity: 0, filter: "blur(6px)" }}
            transition={{
              ...CHAR_SPRING,
              delay: index * CHAR_STAGGER_S,
            }}
            style={{ display: "inline-block" }}
            aria-hidden={char === " "}
          >
            {char === " " ? "\u00a0" : char}
          </motion.span>
        ))}
      </AnimatePresence>
    </motion.p>
  );
}

function AnimatedCaption({ caption }: { caption: string }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.p
        key={caption}
        layout
        className="bot-header__caption"
        initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
        transition={CAPTION_TRANSITION}
      >
        {caption}
      </motion.p>
    </AnimatePresence>
  );
}

export function AnimatedNumber({ value, caption }: AnimatedNumberProps) {
  return (
    <div className="facturation-page__stats">
      <AnimatedValue value={value} />
      <AnimatedCaption caption={caption} />
    </div>
  );
}