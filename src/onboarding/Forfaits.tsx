import { memo, useState, type FormEvent, type PointerEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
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
  const d = direction >= 0 ? 1 : -1;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    onConfirm(selected);
  };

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
            <motion.p
              className="forfaits__subtitle"
              variants={blockVariants(2, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              Sans engagement. Changez quand vous voulez.
            </motion.p>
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
                              <span className="forfaits__badge">
                                {plan.badge}
                              </span>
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
                              <span
                                className="forfaits__feature-icon"
                                aria-hidden
                              />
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
            variants={blockVariants(3 + PLANS.length, d, reduceMotion)}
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