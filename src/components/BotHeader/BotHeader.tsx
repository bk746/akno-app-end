import { useEffect, useRef, useState } from "react";

import "./BotHeader.css";

export type BotHeaderStatus = "En ligne" | "Hors ligne";

export type BotHeaderProps = {
  image: string;
  status: BotHeaderStatus;
  label: string;
  value: number;
  caption: string;
};

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function BotHeader({
  image: _image,
  status,
  label,
  value,
  caption,
}: BotHeaderProps) {
  void _image;

  const isOnline = status === "En ligne";
  const [blinking, setBlinking] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const reducedMotionRef = useRef(false);

  useEffect(() => {
    reducedMotionRef.current = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => {
      reducedMotionRef.current = mq.matches;
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const timeouts = timeoutsRef.current;
    let cancelled = false;

    const pushTimeout = (fn: () => void, ms: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, ms);
      timeouts.push(id);
    };

    const triggerBlink = () => {
      setBlinking(true);
      pushTimeout(() => setBlinking(false), 120);
    };

    const scheduleBlink = () => {
      if (cancelled) return;
      const delay = randomBetween(3000, 6000);
      pushTimeout(() => {
        if (cancelled) return;
        triggerBlink();
        if (Math.random() < 0.35) {
          pushTimeout(() => triggerBlink(), 220);
        }
        scheduleBlink();
      }, delay);
    };

    const scheduleLook = () => {
      if (cancelled) return;
      if (reducedMotionRef.current) {
        pushTimeout(scheduleLook, randomBetween(2000, 5000));
        return;
      }
      const delay = randomBetween(2000, 5000);
      pushTimeout(() => {
        if (cancelled) return;
        if (reducedMotionRef.current) {
          scheduleLook();
          return;
        }
        const angle = Math.random() * Math.PI * 2;
        const dist = Math.random() * 4;
        setLook({
          x: Math.cos(angle) * dist,
          y: Math.sin(angle) * dist,
        });
        pushTimeout(() => {
          if (cancelled) return;
          setLook({ x: 0, y: 0 });
          pushTimeout(scheduleLook, randomBetween(400, 900));
        }, randomBetween(500, 1200));
      }, delay);
    };

    scheduleBlink();
    scheduleLook();

    return () => {
      cancelled = true;
      timeouts.forEach((id) => clearTimeout(id));
      timeouts.length = 0;
    };
  }, []);

  const lookScaleX = 1 - (Math.abs(look.x) / 4) * 0.08;

  return (
    <section className="bot-header" aria-label={`${label} · ${status}`}>
      <div className="bot-header__avatar" aria-hidden>
        <div className="bot-header__image-wrap">
          <div className="bot-header__sphere">
            <div className="bot-header__blobs">
              <div className="bot-header__blob bot-header__blob--lavande" />
              <div className="bot-header__blob bot-header__blob--peche" />
              <div className="bot-header__blob bot-header__blob--bleu" />
            </div>
            <div className="bot-header__sphere-volume" />
            <div className="bot-header__sphere-specular" />
            <div
              className="bot-header__eyes"
              style={{
                transform: `translate(calc(-50% + ${look.x}px), calc(-50% + ${look.y}px)) scaleX(${lookScaleX})`,
              }}
            >
            <span
              className={`bot-header__eye${blinking ? " bot-header__eye--blink" : ""}`}
            />
            <span
              className={`bot-header__eye${blinking ? " bot-header__eye--blink" : ""}`}
            />
            </div>
          </div>
        </div>
        <div className="bot-header__ground-shadow" />
      </div>
      <p className="bot-header__status-row">
        <span
          className={`bot-header__dot ${isOnline ? "bot-header__dot--online" : "bot-header__dot--offline"}`}
          aria-hidden
        />
        <span>
          {label} · {status}
        </span>
      </p>
      <p className="bot-header__value">{value}</p>
      <p className="bot-header__caption">{caption}</p>
    </section>
  );
}