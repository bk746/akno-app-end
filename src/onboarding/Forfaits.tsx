import {
  memo,
  useState,
  type FormEvent,
  type PointerEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { supabase } from "../lib/supabase";
import ReceptionBot from "../components/BotHeader/ReceptionBot";
import {
  DEFAULT_PLAN_ID,
  PLANS,
  type PlanId,
  type PlanPeriode,
  ctaLabelForPlan,
  planPeriodeForSelection,
  planPriceDisplay,
} from "./plans";
import {
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
  lightHaptic,
} from "./onboardingMotion";
import "./Forfaits.css";

const FORFAITS_STAGGER_S = 0.04;
const PRICE_FADE_EXIT = { duration: 0.07, ease: "easeOut" as const };
const PRICE_FADE_ENTER = { duration: 0.12, ease: "easeOut" as const };
const SWITCH_SPRING = { type: "spring" as const, stiffness: 500, damping: 30 };
const SWITCH_KNOB_TRAVEL_PX = 20;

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

function planBillingSubline(planId: PlanId, billing: PlanPeriode): string {
  if (billing === "mensuel") {
    return "Facturé chaque mois";
  }
  return (
    planPriceDisplay(planId, "annuel").billedAnnual ?? "Facturé chaque mois"
  );
}

function BillingToggle({
  billing,
  onBillingChange,
  reduceMotion,
}: {
  billing: PlanPeriode;
  onBillingChange: (next: PlanPeriode) => void;
  reduceMotion: boolean;
}) {
  const annual = billing === "annuel";

  const toggle = () => {
    const next: PlanPeriode = annual ? "mensuel" : "annuel";
    if (next === billing) return;
    lightHaptic();
    onBillingChange(next);
  };

  return (
    <button
      type="button"
      className="forfaits__billing-row"
      role="switch"
      aria-checked={annual}
      aria-label="Payer à l'année, moins 20 pourcent"
      onClick={toggle}
    >
      <span className="forfaits__billing-label">
        Payer à l&apos;année
        <span className="forfaits__billing-discount">−20 %</span>
      </span>
      <span
        className={`forfaits__switch${annual ? " forfaits__switch--on" : ""}`}
        aria-hidden
      >
        <motion.span
          className="forfaits__switch-knob"
          initial={false}
          animate={{ x: annual ? SWITCH_KNOB_TRAVEL_PX : 0 }}
          transition={reduceMotion ? { duration: 0 } : SWITCH_SPRING}
          style={{ willChange: "transform" }}
        />
      </span>
    </button>
  );
}

function PlanCardPrice({
  planId,
  billing,
}: {
  planId: PlanId;
  billing: PlanPeriode;
}) {
  const priceView = planPriceDisplay(planId, billing);

  if (planId === "lite") {
    return (
      <div className="forfaits__price-block forfaits__price-block--lite">
        <div className="forfaits__price-row">
          <span className="forfaits__price">{priceView.price}</span>
          {priceView.priceSuffix ? (
            <span className="forfaits__price-suffix">{priceView.priceSuffix}</span>
          ) : null}
        </div>
      </div>
    );
  }

  const subline = planBillingSubline(planId, billing);
  const priceKey = `${billing}-price`;
  const subKey = `${billing}-sub`;

  return (
    <div className="forfaits__price-block">
      <div className="forfaits__price-stack">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={priceKey}
            className="forfaits__price-row"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: PRICE_FADE_ENTER }}
            exit={{ opacity: 0, transition: PRICE_FADE_EXIT }}
          >
            <span className="forfaits__price">{priceView.price}</span>
            {priceView.priceSuffix ? (
              <span className="forfaits__price-suffix">
                {priceView.priceSuffix}
              </span>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="forfaits__billed-line-wrap">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={subKey}
            className="forfaits__billed-line"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: PRICE_FADE_ENTER }}
            exit={{ opacity: 0, transition: PRICE_FADE_EXIT }}
          >
            {subline}
          </motion.p>
        </AnimatePresence>
      </div>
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
            <motion.div
              className="forfaits__billing"
              variants={blockVariants(3, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <BillingToggle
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
                const cardIndex = 4 + index;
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
                          <PlanCardPrice
                            planId={plan.id}
                            billing={billing}
                          />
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
            variants={blockVariants(4 + PLANS.length, d, reduceMotion)}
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