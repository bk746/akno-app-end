import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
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
  ctaLabelForPlan,
  FORFAITS_LEGAL_NOTICE,
  planPeriodeForSelection,
  planPriceDisplay,
  planStatutFor,
  type PlanId,
  type PlanPeriode,
} from "./plans";
import {
  OB_REDUCED_FADE,
  OB_SPRING_ENTER,
  lightHaptic,
} from "./onboardingMotion";
import { ObScrollWrapAs } from "./scrollFade";
import "./Forfaits.css";

const FORFAITS_STAGGER_S = 0.04;
const PRICE_EXIT = { duration: 0.08, ease: "easeOut" as const };
const PRICE_ENTER = { duration: 0.14, ease: "easeOut" as const };
/** Identique à `FacturationSegmented` (SEG_SPRING). */
const BILLING_SEG_SPRING = { stiffness: 400, damping: 32 };

function readForfaitsDebug(probe: HTMLElement | null): string {
  const n = (v: number) => Math.round(v);
  const sab = probe
    ? n(parseFloat(getComputedStyle(probe).paddingBottom) || 0)
    : 0;
  const vv = window.visualViewport?.height ?? 0;
  const root = document.querySelector(".ob-root")?.getBoundingClientRect().bottom ?? 0;
  const foot =
    document.querySelector(".forfaits__footer")?.getBoundingClientRect().bottom ?? 0;
  const sa = window.matchMedia("(display-mode: standalone)").matches ? 1 : 0;
  return `ih ${n(window.innerHeight)} · sh ${n(window.screen.height)} · vv ${n(vv)} · ch ${n(document.documentElement.clientHeight)} · sab ${sab} · root ${n(root)} · foot ${n(foot)} · sa ${sa}`;
}

function resolveInitialPlan(plan?: PlanId): PlanId {
  if (plan === "lite" || plan === "standard" || plan === "pro") return plan;
  return DEFAULT_PLAN_ID;
}

type ForfaitsScreenProps = {
  direction: number;
  busy: boolean;
  error: string | null;
  preventSubmitBlur: (e: PointerEvent) => void;
  showAnotherEmail: boolean;
  onUseAnotherEmail: () => void;
  onConfirm: (planId: PlanId) => void;
  initialPlanId?: PlanId;
  initialBilling?: PlanPeriode;
  cancelHint?: string | null;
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
  const [segmentPx, setSegmentPx] = useState(0);
  const animateCapsule = useRef(false);

  const measure = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const half = track.clientWidth / 2;
    if (half > 0) setSegmentPx(half);
  }, []);

  useLayoutEffect(() => {
    measure();
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(() => measure());
    ro.observe(track);
    return () => ro.disconnect();
  }, [measure]);

  const pick = (index: number) => {
    const next: PlanPeriode = index === 1 ? "annuel" : "mensuel";
    if (next === billing) return;
    animateCapsule.current = true;
    lightHaptic();
    onBillingChange(next);
  };

  const capsuleX = segmentPx > 0 ? active * segmentPx : 0;

  return (
    <div className="forfaits__seg" role="tablist" aria-label="Facturation">
      <div ref={trackRef} className="forfaits__seg-track">
        <motion.div
          className="forfaits__seg-capsule"
          initial={false}
          animate={{ x: capsuleX }}
          transition={
            animateCapsule.current && !reduceMotion
              ? BILLING_SEG_SPRING
              : { duration: 0 }
          }
          style={{ width: segmentPx > 0 ? segmentPx : "50%" }}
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
  billingChangeCount,
}: {
  planId: PlanId;
  billing: PlanPeriode;
  reduceMotion: boolean;
  billingChangeCount: number;
}) {
  if (planId === "lite") {
    return <p className="forfaits__price-lite">Gratuit</p>;
  }

  const view = planPriceDisplay(planId, billing);
  const animateEntry = billingChangeCount > 0;
  const priceMotion = reduceMotion
    ? {
        initial: animateEntry ? { opacity: 0 } : false,
        animate: { opacity: 1, transition: PRICE_ENTER },
        exit: { opacity: 0, transition: PRICE_EXIT },
      }
    : {
        initial: animateEntry ? { opacity: 0, y: 6 } : false,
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
  showAnotherEmail: _showAnotherEmail,
  onUseAnotherEmail: _onUseAnotherEmail,
  onConfirm,
  initialPlanId,
  initialBilling,
  cancelHint,
}: ForfaitsScreenProps) {
  void _showAnotherEmail;
  void _onUseAnotherEmail;
  const reduceMotion = useReducedMotion() ?? false;
  const safeProbeRef = useRef<HTMLDivElement>(null);
  const [debugLine, setDebugLine] = useState("");
  useLayoutEffect(() => {
    const measure = () => setDebugLine(readForfaitsDebug(safeProbeRef.current));
    measure();
    window.addEventListener("resize", measure);
    window.visualViewport?.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, []);
  const [selected, setSelected] = useState<PlanId>(() =>
    resolveInitialPlan(initialPlanId),
  );
  const [billing, setBilling] = useState<PlanPeriode>(
    () => initialBilling ?? "mensuel",
  );
  const [billingChangeCount, setBillingChangeCount] = useState(0);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const d = direction >= 0 ? 1 : -1;
  const submitBusy = busy || checkoutLoading;

  useLayoutEffect(() => {
    if (initialPlanId) setSelected(resolveInitialPlan(initialPlanId));
    if (initialBilling) setBilling(initialBilling);
  }, [initialBilling, initialPlanId]);

  const onBillingChange = useCallback((next: PlanPeriode) => {
    setBillingChangeCount((n) => n + 1);
    setBilling(next);
  }, []);

  const pickPlan = (planId: PlanId) => {
    if (planId === selected) return;
    lightHaptic();
    setSelected(planId);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (submitBusy) return;
    void (async () => {
      setCheckoutError(null);
      const planPeriode = planPeriodeForSelection(selected, billing);
      const planMeta = {
        plan: selected,
        plan_periode: planPeriode,
        plan_statut: planStatutFor(selected),
      };

      if (selected === "lite") {
        const { error: periodeErr } = await supabase.auth.updateUser({
          data: { plan_periode: planPeriode },
        });
        if (periodeErr) {
          setCheckoutError("Enregistrement impossible. Réessayez.");
          return;
        }
        onConfirm(selected);
        return;
      }

      setCheckoutLoading(true);
      try {
        const { error: metaErr } = await supabase.auth.updateUser({
          data: planMeta,
        });
        if (metaErr) {
          setCheckoutError("Enregistrement impossible. Réessayez.");
          return;
        }

        const {
          data: { session: liveSession },
        } = await supabase.auth.getSession();
        const accessToken = liveSession?.access_token;
        if (!accessToken) {
          setCheckoutError("Session expirée. Reconnectez-vous.");
          return;
        }

        const res = await fetch("/api/stripe-checkout", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ plan: selected, periode: billing }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };
        if (!res.ok || !payload.url) {
          setCheckoutError(
            typeof payload.error === "string" && payload.error
              ? payload.error
              : "Impossible d'ouvrir le paiement.",
          );
          return;
        }
        window.location.href = payload.url;
      } catch {
        setCheckoutError("Impossible d'ouvrir le paiement.");
      } finally {
        setCheckoutLoading(false);
      }
    })();
  };

  const footerIndex = 3 + PLANS.length;

  return (
    <div className="ob-screen ob-screen--scroll forfaits-screen forfaits-screen--flush">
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
            {cancelHint ? (
              <motion.p
                className="forfaits__cancel-hint"
                variants={blockVariants(1, d, reduceMotion)}
                initial="hidden"
                animate="show"
                role="status"
              >
                {cancelHint}
              </motion.p>
            ) : null}
            <motion.div
              variants={blockVariants(2, d, reduceMotion)}
              initial="hidden"
              animate="show"
            >
              <BillingSegmented
                billing={billing}
                onBillingChange={onBillingChange}
                reduceMotion={reduceMotion}
              />
            </motion.div>
            <ObScrollWrapAs
              as="ul"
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
                        billingChangeCount={billingChangeCount}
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
            </ObScrollWrapAs>
            {error ? (
              <p className="ob-screen__error forfaits__scroll-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <motion.div
            className="ob-screen__footer-dock forfaits__footer"
            variants={blockVariants(footerIndex, d, reduceMotion)}
            initial="hidden"
            animate="show"
          >
            {checkoutError ? (
              <p className="ob-screen__error" role="alert">
                {checkoutError}
              </p>
            ) : null}
            <button
              className={`ob-primary${submitBusy ? " ob-primary--busy" : ""}`}
              type="submit"
              disabled={submitBusy}
              onPointerDown={preventSubmitBlur}
              aria-busy={checkoutLoading || undefined}
            >
              {checkoutLoading ? (
                <span
                  className="onboarding__spinner"
                  aria-label="Ouverture du paiement"
                />
              ) : (
                ctaLabelForPlan(selected)
              )}
            </button>
            <p className="forfaits__legal">{FORFAITS_LEGAL_NOTICE}</p>
            <div
              ref={safeProbeRef}
              aria-hidden
              style={{
                position: "absolute",
                visibility: "hidden",
                pointerEvents: "none",
                height: 0,
                overflow: "hidden",
                paddingBottom: "env(safe-area-inset-bottom, 0px)",
              }}
            />
            <p
              style={{
                margin: "4px 0 0",
                padding: 0,
                fontSize: 10,
                lineHeight: "12px",
                color: "#8e8e93",
                textAlign: "center",
              }}
            >
              {debugLine}
            </p>
          </motion.div>
        </form>
      </div>
    </div>
  );
});