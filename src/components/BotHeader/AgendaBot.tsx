// Copie de ReceptionBot — palette violette Agenda uniquement.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import "./AgendaBot.css";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
type EyeG = { l: number; r: number; y: number; rx: number; ry: number };
const EYES: EyeG = { l: 109, r: 165, y: 117, rx: 14.5, ry: 31 };
const P = ["#EDE7FF", "#FFFFFF", "#C9B8FF", "#A78BFA", "#E9D5FF"];

function Eyes({ g = EYES }: { g?: EyeG }) {
  const reduce = useReducedMotion(),
    [blink, setBlink] = useState(false),
    [look, setLook] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (reduce) return;
    let alive = true;
    const ts: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) =>
      ts.push(setTimeout(() => alive && f(), ms));
    const doBlink = () => {
      setBlink(true);
      at(120, () => setBlink(false));
      if (Math.random() < 0.22) {
        at(260, () => setBlink(true));
        at(380, () => setBlink(false));
      }
      at(rnd(3000, 6000), doBlink);
    };
    const amp = 9;
    const doLook = () => {
      const r = Math.random();
      const t =
        r < 0.3
          ? { x: -amp, y: rnd(-2, 2) }
          : r < 0.6
            ? { x: amp, y: rnd(-2, 2) }
            : r < 0.75
              ? { x: rnd(-3, 3), y: -amp * 0.7 }
              : r < 0.85
                ? { x: rnd(-3, 3), y: amp * 0.5 }
                : { x: rnd(-3, 3), y: rnd(-2, 2) };
      setLook(t);
      if (Math.random() < 0.4)
        at(rnd(180, 320), () =>
          setLook({
            x: t.x + rnd(-2.5, 2.5),
            y: t.y + rnd(-1.5, 1.5),
          }),
        );
      at(rnd(700, 1600), () => setLook({ x: 0, y: 0 }));
      at(rnd(2200, 5000), doLook);
    };
    at(rnd(800, 3000), doBlink);
    at(rnd(1200, 3500), doLook);
    return () => {
      alive = false;
      ts.forEach(clearTimeout);
    };
  }, [reduce]);
  return (
    <motion.g
      animate={{ x: look.x, y: look.y }}
      transition={{ type: "spring", stiffness: 260, damping: 20, mass: 0.6 }}
    >
      <motion.g
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
        animate={{ scaleY: blink ? 0.1 : 1 }}
        transition={
          blink
            ? { duration: 0.06, ease: "easeIn" }
            : { type: "spring", stiffness: 500, damping: 30 }
        }
      >
        <ellipse cx={g.l} cy={g.y} rx={g.rx} ry={g.ry} fill="#000" />
        <ellipse cx={g.r} cy={g.y} rx={g.rx} ry={g.ry} fill="#000" />
      </motion.g>
    </motion.g>
  );
}

export default function AgendaBot({ size = 120 }: { size?: number }) {
  const v = {
    width: size,
    height: size,
    "--o0": P[0],
    "--o1": P[1],
    "--o2": P[2],
    "--o3": P[3],
    "--o4": P[4],
    "--od": "-4s",
    "--os": `${Math.max(1, size * 0.06)}px`,
    "--oa": ".32",
  } as React.CSSProperties;
  return (
    <span aria-hidden className="orb" style={v}>
      <span className="orb-in">
        <span className="orb-rot">
          <i />
          <i />
          <i />
          <i />
        </span>
      </span>
      <span className="orb-sh" />
      <svg viewBox="0 0 267 267" width={size} height={size} className="orb-ey">
        <Eyes />
      </svg>
    </span>
  );
}