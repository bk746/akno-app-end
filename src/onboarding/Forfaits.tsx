import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useSpring,
} from "motion/react";
import { supabase } from "../lib/supabase";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import {
  DEFAULT_PLAN_ID,
  PLANS,
  ctaLabelForPlan,
  planPeriodeForSelection,
  planPriceDisplay,
  type PlanId,
  type PlanPeriode,
} from "./plans";
import {
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
  lightHaptic,
} from "./onboardingMotion";
import "./Forfaits.css";

const FORFAITS_STAGGER_S = 0.04;
const PRICE_EXIT = { duration: 0.08, ease: "easeOut" as const };
const PRICE_ENTER = { duration: 0.14, ease: "easeOut" as const };
/** Identique à `FacturationSegmented` (SEG_SPRING). */
const BILLING_SEG_SPRING = { stiffness: 400, damping: 32 };

type ForfaitsScreenProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  preventSubmitBlur: (e: PointerEvent) => void;
  showAnotherEmail: boolean;
  onUseAnotherEmail: () => void;
  onConfirm: (planId: PlanId) => void;
};

function blockVariants(index: number, d: number, reduceMotion: boolean) {
  const delay = index * FORFAITS_STAGGER_S;
  if (reduceMotion) {
    return {
      hidden: { opacity: 0 },
      show: { opacity: 1, transition: { ...OB_REDUCED_FADE, delay } },
    };
  }
  return {
    hidden: { opacity: 0, y: d >= 0 ? 12 : -12 },
    show: {
      opacity: 1,
      y: 0,
      transition: { ...OB_SPRING_ENTER, delay },
    },
  };
}

function BillingSegmented({
  billing,
  onBillingChange,
  reduceMotion,
}: {
  billing: PlanPeriode;
  onBillingChange: (next: PlanPeriode) => void;
  reduceMotion: boolean;
}) {
  const active = billing === "annuel" ? 1 : 0;
  const trackRef = useRef<HTMLDivElement>(null);
  const segmentRef = useRef(0);
  const x = useSpring(0, reduceMotion ? { stiffness: 400, damping: 32 } : BILLING_SEG_SPRING);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    segmentRef.current = track.clientWidth / 2;
    x.set(active * segmentRef.current);
  }, [active, x]);

  useLayoutEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  useLayoutEffect(() => {
    x.set(active * segmentRef.current);
  }, [active, x]);

  const seg = segmentRef.current;

  const pick = (index: number) => {
    const next: PlanPeriode = index === 1 ? "annuel" : "mensuel";
    if (next === billing) return;
    lightHaptic();
    onBillingChange(next);
  };

  return (
    <div className="forfaits__seg" role="tablist" aria-label="Facturation">
      <div ref={trackRef} className="forfaits__seg-track">
        <motion.div
          className="forfaits__seg-capsule"
          style={{
            width: seg || "50%",
            x,
          }}
        />
        <button
          type="button"
          role="tab"
          aria-selected={active === 0}
          className={`forfaits__seg-btn${active === 0 ? " forfaits__seg-btn--active" : ""}`}
          onClick={() => pick(0)}
        >
          Mensuel
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === 1}
          className={`forfaits__seg-btn${active === 1 ? " forfaits__seg-btn--active" : ""}`}
          onClick={() => pick(1)}
        >
          Annuel
          <span className="forfaits__seg-discount">−20 %</span>
        </button>
      </div>
    </div>
  );
}

function PlanCardPrice({
  planId,
  billing,
  reduceMotion,
}: {
  planId: PlanId;
  billing: PlanPeriode;
  reduceMotion: boolean;
}) {
  if (planId === "lite") {
    return <p className="forfaits__price-lite">Gratuit</p>;
  }

  const view = planPriceDisplay(planId, billing);
  const priceMotion = reduceMotion
    ? {
        initial: { opacity: 0 },
        animate: { opacity: 1, transition: PRICE_ENTER },
        exit: { opacity: 0, transition: PRICE_EXIT },
      }
  : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0, transition: PRICE_ENTER },
        exit: { opacity: 0, y: -6, transition: PRICE_EXIT },
      };

  return (
    <div className="forfaits__price-stack">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={billing}
          className="forfaits__price-animated"
          {...priceMotion}
        >
          <div className="forfaits__price-row">
            <span className="forfaits__price-main">{view.price}</span>
            {view.priceSuffix ? (
              <span className="forfaits__price-suffix">{view.priceSuffix}</span>
            ) : null}
          </div>
          {view.billedAnnual ? (
            <p className="forfaits__price-billed">{view.billedAnnual}</p>
          ) : (
            <p className="forfaits__price-billed forfaits__price-billed--spacer" aria-hidden>
              {"\u00a0"}
            </p>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

export const ForfaitsScreen = memo(function ForfaitsScreen({
  direction,
  busy,
  error,
  preventSubmitBlur,
  showAnotherEmail,
  onUseAnotherEmail,
  onConfirm,
}: ForfaitsScreenProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [selected, setSelected] = useState<PlanId>(DEFAULT_PLAN_ID);
  const [billing, setBilling] = useState<PlanPeriode>("mensuel");
  const d = direction >= 0 ? 1 : -1;

  const pickPlan = (planId: PlanId) => {
    if (planId === selected) return;
    lightHaptic();
    setSelected(planId);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void (async () => {
      const planPeriode = planPeriodeForSelection(selected, billing);
      const { error: periodeErr } = await supabase.auth.updateUser({
        data: { plan_periode: planPeriode },
      });
      if (periodeErr) return;
      onConfirm(selected);
    })();
  };

  const footerIndex = 3 + PLANS.length;

  return (
    <div className="ob-screen ob-screen--scroll forfaits-screen">
      <div className="ob-screen__column">
        <form
          className="ob-screen__form ob-screen__form--scroll"
          onSubmit={handleSubmit}
        >
          <div className="ob-screen__scroll forfaits__scroll">
            <motion.div
              className="forfaits__bot"
              variants={blockVariants(0, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <ReceptionBot size={56} />
            </motion.div>
            <motion.h1
              className="forfaits__title"
              variants={blockVariants(1, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              Choisissez votre forfait
            </motion.h1>
            <motion.div
              variants={blockVariants(2, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <BillingSegmented
                billing={billing}
                onBillingChange={setBilling}
                reduceMotion={reduceMotion}
              />
            </motion.div>
            <ul
              className="forfaits__list"
              role="radiogroup"
              aria-label="Forfaits"
            >
              {PLANS.map((plan, index) => {
                const isSelected = selected === plan.id;
                const cardIndex = 3 + index;
                return (
                  <motion.li
                    key={plan.id}
                    variants={blockVariants(cardIndex, d, reduceMotion)}
                    initial="hidden"
                    animate="show"
                  >
                    <button
                      type="button"
                      className={`forfaits__card${isSelected ? " forfaits__card--selected" : ""}`}
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => pickPlan(plan.id)}
                    >
                      <motion.div className="forfaits__card-head">
                        <div className="forfaits__card-title-wrap">
                          <p className="forfaits__card-name">{plan.name}</p>
                          {plan.badge ? (
                            <span className="forfaits__card-badge">
                              {plan.badge}
                            </span>
                          ) : null}
                        </div>
                        <span
                          className={`forfaits__radio${isSelected ? " forfaits__radio--on" : ""}`}
                          aria-hidden
                        />
                      </motion.div>
                      <PlanCardPrice
                        planId={plan.id}
                        billing={billing}
                        reduceMotion={reduceMotion}
                      />
                      <div className="forfaits__card-divider" aria-hidden />
                      <ul className="forfaits__features">
                        {plan.features.map((feature) => (
                          <li
                            key={feature.text}
                            className={`forfaits__feature${feature.muted ? " forfaits__feature--muted" : ""}`}
                          >
                            {!feature.muted ? (
                              <span
                                className="forfaits__feature-icon"
                                aria-hidden
                              />
                            ) : (
                              <span
                                className="forfaits__feature-spacer"
                                aria-hidden
                              />
                            )}
                            <span>{feature.text}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  </motion.li>
                );
              })}
            </ul>
            <p className="forfaits__legal forfaits__legal--scroll">
              Prix hors taxes. Sans engagement.
            </p>
            {showAnotherEmail ? (
              <button
                type="button"
                className="ob-use-another-email ob-use-another-email--in-scroll"
                disabled={busy}
                onPointerDown={preventSubmitBlur}
                onClick={onUseAnotherEmail}
              >
                Utiliser une autre adresse e-mail
              </button>
            ) : null}
            {error ? (
              <p className="ob-screen__error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <motion.div
            className="ob-screen__footer-dock ob-screen__footer"
            variants={blockVariants(footerIndex, d, reduceMotion)}
            initial="hidden"
            animate="show"
          >
            <button
              className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
              type="submit"
              disabled={busy}
              onPointerDown={preventSubmitBlur}
            >
              {ctaLabelForPlan(selected)}
            </button>
          </motion.div>
        </form>
      </div>
    </div>
  );
});