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
  DEFAULT_FORFAIT_ROW_ID,
  FORFAIT_ROWS,
  ctaLabelForPlan,
  featuresForForfaitRow,
  forfaitRowById,
  includedTitleForForfaitRow,
  planPeriodeForSelection,
  type ForfaitRowId,
  type PlanId,
} from "./plans";
import {
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
  lightHaptic,
} from "./onboardingMotion";
import "./Forfaits.css";

const FORFAITS_STAGGER_S = 0.04;
const CONTENT_FADE_EXIT = { duration: 0.07, ease: "easeOut" as const };
const CONTENT_FADE_ENTER = { duration: 0.12, ease: "easeOut" as const };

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

function IncludedFeatures({
  rowId,
}: {
  rowId: ForfaitRowId;
}) {
  const features = featuresForForfaitRow(rowId);
  const title = includedTitleForForfaitRow(rowId);

  return (
    <div className="forfaits__included">
      <p className="forfaits__included-heading">{title}</p>
      <AnimatePresence mode="wait" initial={false}>
        <motion.ul
          key={rowId}
          className="forfaits__features"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: CONTENT_FADE_ENTER }}
          exit={{ opacity: 0, transition: CONTENT_FADE_EXIT }}
        >
          {features.map((feature) => (
            <li
              key={feature.text}
              className={`forfaits__feature${feature.muted ? " forfaits__feature--muted" : ""}`}
            >
              {!feature.muted ? (
                <span className="forfaits__feature-icon" aria-hidden />
              ) : (
                <span className="forfaits__feature-spacer" aria-hidden />
              )}
              <span>{feature.text}</span>
            </li>
          ))}
        </motion.ul>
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
  const [selectedRowId, setSelectedRowId] =
    useState<ForfaitRowId>(DEFAULT_FORFAIT_ROW_ID);
  const d = direction >= 0 ? 1 : -1;
  const selectedRow = forfaitRowById(selectedRowId);

  const pickRow = (id: ForfaitRowId) => {
    if (id === selectedRowId) return;
    lightHaptic();
    setSelectedRowId(id);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    void (async () => {
      const planPeriode = planPeriodeForSelection(
        selectedRow.planId,
        selectedRow.periode,
      );
      const { error: periodeErr } = await supabase.auth.updateUser({
        data: { plan_periode: planPeriode },
      });
      if (periodeErr) return;
      onConfirm(selectedRow.planId);
    })();
  };

  const footerIndex = 3 + FORFAIT_ROWS.length;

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
            <motion.ul
              className="forfaits__list"
              role="radiogroup"
              aria-label="Forfaits"
              variants={blockVariants(2, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              {FORFAIT_ROWS.map((row) => {
                const isSelected = selectedRowId === row.id;
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      className={`forfaits__row${isSelected ? " forfaits__row--selected" : ""}`}
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => pickRow(row.id)}
                    >
                      <span className="forfaits__row-copy">
                        <span className="forfaits__row-name-line">
                          <span className="forfaits__row-name">{row.name}</span>
                          {row.badge ? (
                            <span className="forfaits__row-badge">
                              {row.badge}
                            </span>
                          ) : null}
                        </span>
                        <span className="forfaits__row-price">
                          {row.priceLine}
                          {row.annualDiscount ? (
                            <span className="forfaits__row-discount">
                              −20 %
                            </span>
                          ) : null}
                        </span>
                      </span>
                      <span
                        className={`forfaits__radio${isSelected ? " forfaits__radio--on" : ""}`}
                        aria-hidden
                      />
                    </button>
                  </li>
                );
              })}
            </motion.ul>
            <motion.div
              variants={blockVariants(3, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <IncludedFeatures rowId={selectedRowId} />
            </motion.div>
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
              {ctaLabelForPlan(selectedRow.planId)}
            </button>
          </motion.div>
        </form>
      </div>
    </div>
  );
});