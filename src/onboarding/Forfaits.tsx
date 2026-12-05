import { memo, useState, type FormEvent, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import { OnboardingScreen } from "./OnboardingScreen";
import {
  DEFAULT_PLAN_ID,
  PLANS,
  type PlanId,
  ctaLabelForPlan,
} from "./plans";
import { OB_REDUCED_FADE, OB_SPRING_ENTER } from "./onboardingMotion";
import "./Forfaits.css";

const FORFAITS_STAGGER_S = 0.04;

type ForfaitsScreenProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  preventSubmitBlur: (e: PointerEvent) => void;
  onConfirm: (planId: PlanId) => void;
};

function cardVariants(index: number, d: number, reduceMotion: boolean) {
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

export const ForfaitsScreen = memo(function ForfaitsScreen({
  direction,
  busy,
  error,
  preventSubmitBlur,
  onConfirm,
}: ForfaitsScreenProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const [selected, setSelected] = useState<PlanId>(DEFAULT_PLAN_ID);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onConfirm(selected);
  };

  return (
    <div className="forfaits-screen">
    <OnboardingScreen
      direction={direction}
      scrollBody
      bodyStagger={false}
      as="form"
      onSubmit={handleSubmit}
      title="Choisissez votre forfait"
      subtitle="Sans engagement. Changez quand vous voulez."
      error={error}
      footer={
        <>
          <button
            className={`ob-primary${busy ? " ob-primary--busy" : ""}`}
            type="submit"
            disabled={busy}
            onPointerDown={preventSubmitBlur}
          >
            {ctaLabelForPlan(selected)}
          </button>
          <p className="forfaits__legal">
            Prix hors taxes. Sans engagement.
          </p>
        </>
      }
    >
      <ul className="forfaits__list" role="radiogroup" aria-label="Forfaits">
        {PLANS.map((plan, index) => {
          const isSelected = selected === plan.id;
          return (
            <motion.li
              key={plan.id}
              variants={cardVariants(index, direction, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <motion.button
                type="button"
                className={`forfaits__card${isSelected ? " forfaits__card--selected" : ""}`}
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelected(plan.id)}
                whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                animate={{ scale: 1 }}
                transition={
                  reduceMotion
                    ? OB_REDUCED_FADE
                    : { type: "spring", stiffness: 400, damping: 28 }
                }
              >
                <div className="forfaits__card-head">
                  <div className="forfaits__card-main">
                    <div className="forfaits__card-name-row">
                      <p className="forfaits__card-name">{plan.name}</p>
                      {plan.badge ? (
                        <span className="forfaits__badge">{plan.badge}</span>
                      ) : null}
                    </div>
                    <div className="forfaits__price-row">
                      <span className="forfaits__price">{plan.price}</span>
                      {plan.priceSuffix ? (
                        <span className="forfaits__price-suffix">
                          {plan.priceSuffix}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span
                    className={`forfaits__check${isSelected ? " forfaits__check--on" : ""}`}
                    aria-hidden
                  />
                </div>
                <ul className="forfaits__features">
                  {plan.features.map((feature) => (
                    <li
                      key={feature.text}
                      className={`forfaits__feature${feature.muted ? " forfaits__feature--muted" : ""}`}
                    >
                      {!feature.muted ? (
                        <span className="forfaits__feature-icon" aria-hidden />
                      ) : null}
                      <span>{feature.text}</span>
                    </li>
                  ))}
                </ul>
              </motion.button>
            </motion.li>
          );
        })}
      </ul>
    </OnboardingScreen>
    </div>
  );
});