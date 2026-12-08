import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { hapticTap } from "../ClientFiche/haptics";
import { isOnboardingPending } from "../../onboarding/onboardingPending";
import { supabase } from "../../lib/supabase";
import {
  buildCreerFactureSteps,
  buildPremierDevisSteps,
  MISSIONS,
  type MissionId,
  type MissionStepDef,
} from "./tourMissions";
import { type MissionPrerequisite } from "./missionTypes";
import {
  markMissionDone,
  MISSION_CATALOG,
  type MissionCatalogEntry,
} from "./missionsCatalog";
import {
  TOUR_PAGE_ORDER,
  TOUR_STEPS_BY_PAGE,
  type TourPageId,
} from "./tourSteps";
import {
  activePageId,
  dismissCompteOverlaysAndGoTo,
  isTourChromeBusy,
} from "./tourNav";
import {
  MissionPrerequisiteOverlay,
  MissionTourOverlay,
  PageTourOverlay,
} from "./tourOverlays";
import type { MissionDef } from "./tourMissions";
import { TOUR_ENABLED } from "./tourConstants";
import "./tour.css";

export { TOUR_ENABLED } from "./tourConstants";

const TOUR_START_EVENT = "akno-tour-start";
const MISSION_START_EVENT = "akno-mission-start";
const MISSION_DONE_EVENT = "akno-mission-done";

function missionStepsFor(
  missionId: MissionId,
  mission: MissionDef,
  newClientBranch: boolean,
): MissionStepDef[] {
  if (missionId === "premier-devis") {
    return buildPremierDevisSteps(newClientBranch);
  }
  if (missionId === "creer-facture") {
    return buildCreerFactureSteps(newClientBranch);
  }
  return mission.steps;
}

export function tourPageDoneKey(page: TourPageId, userId: string) {
  return `akno_tour_${page}_done_${userId}`;
}

/** Ancienne clé globale — effacée au « Revoir le tutoriel ». */
export function tourDoneKey(userId: string) {
  return `akno_tour_done_${userId}`;
}

function isPageTourDone(page: TourPageId, userId: string) {
  try {
    return localStorage.getItem(tourPageDoneKey(page, userId)) === "1";
  } catch {
    return false;
  }
}

function markPageTourDone(page: TourPageId, userId: string) {
  try {
    localStorage.setItem(tourPageDoneKey(page, userId), "1");
  } catch {
    /* quota */
  }
}

export function clearAllPageTours(userId: string) {
  try {
    for (const page of TOUR_PAGE_ORDER) {
      localStorage.removeItem(tourPageDoneKey(page, userId));
    }
    localStorage.removeItem(tourDoneKey(userId));
  } catch {
    /* quota */
  }
}

function mainAppVisible(): boolean {
  return !!document.querySelector(".root .tab-bar");
}

type TourCloseReason = "complete" | "skip" | "abort";

export function GuidedTourHost() {
  if (!TOUR_ENABLED) return null;
  return <GuidedTourHostActive />;
}

function GuidedTourHostActive() {
  const reduceMotion = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<TourPageId>("reception");
  const [stepIndex, setStepIndex] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  const openRef = useRef(false);

  openRef.current = open;

  const steps = TOUR_STEPS_BY_PAGE[page];
  const tryStartPageRef = useRef<
    (targetPage: TourPageId, force: boolean) => void
  >(() => {});

  const tryStartPage = useCallback(
    (targetPage: TourPageId, force: boolean) => {
      if (openRef.current) return;
      if (isTourChromeBusy()) return;
      if (!mainAppVisible()) return;
      if (activePageId() !== targetPage) return;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (!user) return;
        if (isOnboardingPending(user.user_metadata as Record<string, unknown>))
          return;
        if (!force && isPageTourDone(targetPage, user.id)) return;
        setUserId(user.id);
        setPage(targetPage);
        setStepIndex(0);
        setOpen(true);
        void hapticTap("light");
      });
    },
    [],
  );

  tryStartPageRef.current = tryStartPage;

  const startActivePageTour = useCallback(() => {
    if (isGuidedMissionOpen()) return;
    const current = activePageId();
    if (!current || openRef.current || isTourChromeBusy()) return;
    if (!mainAppVisible()) return;
    window.setTimeout(() => tryStartPage(current, false), 360);
  }, [tryStartPage]);

  const finish = useCallback(
    (reason: TourCloseReason) => {
      setOpen(false);
      setStepIndex(0);
      if (userId && (reason === "complete" || reason === "skip")) {
        markPageTourDone(page, userId);
      }
      if (reason === "complete") void hapticTap("select");
      if (reason === "abort") {
        const retry = () => {
          if (isTourChromeBusy()) {
            window.setTimeout(retry, 320);
            return;
          }
          const current = activePageId();
          if (current && !openRef.current) {
            tryStartPageRef.current(current, false);
          }
        };
        window.setTimeout(retry, 320);
      }
    },
    [page, userId],
  );

  useEffect(() => {
    const onStart = (e: Event) => {
      const detail = (e as CustomEvent<{ force?: boolean; page?: TourPageId }>)
        .detail;
      const force = !!detail?.force;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (user && force) clearAllPageTours(user.id);
        const target =
          detail?.page ?? activePageId() ?? ("reception" as TourPageId);
        tryStartPage(target, force);
      });
    };
    window.addEventListener(TOUR_START_EVENT, onStart);
    return () => window.removeEventListener(TOUR_START_EVENT, onStart);
  }, [tryStartPage]);

  useEffect(() => {
    startActivePageTour();
    const onTabPress = (e: Event) => {
      const btn = (e.target as HTMLElement | null)?.closest?.(
        ".tab-bar__btn[data-tab-id]",
      );
      if (btn) startActivePageTour();
    };
    document.addEventListener("click", onTabPress, true);
    const sub = supabase.auth.onAuthStateChange(() => startActivePageTour());
    return () => {
      document.removeEventListener("click", onTabPress, true);
      sub.data.subscription.unsubscribe();
    };
  }, [startActivePageTour]);

  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      if (isTourChromeBusy()) finish("abort");
    }, 400);
    return () => clearInterval(id);
  }, [open, finish]);

  useEffect(() => {
    if (open) document.body.dataset.aknoGuidedTour = "1";
    else delete document.body.dataset.aknoGuidedTour;
    return () => {
      delete document.body.dataset.aknoGuidedTour;
    };
  }, [open]);

  return (
    <PageTourOverlay
      open={open}
      page={page}
      steps={steps}
      stepIndex={stepIndex}
      onStepIndex={setStepIndex}
      onClose={finish}
      reduceMotion={reduceMotion}
    />
  );
}

export function isGuidedTourOpen(): boolean {
  return document.body.dataset.aknoGuidedTour === "1";
}

export function requestGuidedTour(force = true) {
  if (!TOUR_ENABLED) return;
  const page = activePageId() ?? "reception";
  void dismissCompteOverlaysAndGoTo(page).then(() => {
    window.dispatchEvent(
      new CustomEvent(TOUR_START_EVENT, { detail: { force, page } }),
    );
  });
}

type MissionPhase = "steps" | "done";

export function GuidedMissionHost() {
  if (!TOUR_ENABLED) return null;
  return <GuidedMissionHostActive />;
}

function GuidedMissionHostActive() {
  const reduceMotion = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const [missionId, setMissionId] = useState<MissionId>("premier-devis");
  const [stepIndex, setStepIndex] = useState(0);
  const [phase, setPhase] = useState<MissionPhase>("steps");
  const [newClientBranch, setNewClientBranch] = useState(false);
  const [prerequisiteBlock, setPrerequisiteBlock] =
    useState<MissionPrerequisite | null>(null);
  const [prerequisiteChecking, setPrerequisiteChecking] = useState(false);

  const mission = MISSIONS[missionId];
  const steps = missionStepsFor(missionId, mission, newClientBranch);

  const close = useCallback(() => {
    setOpen(false);
    setStepIndex(0);
    setPhase("steps");
    setNewClientBranch(false);
  }, []);

  const activateNewClientBranch = useCallback(() => {
    setNewClientBranch(true);
  }, []);

  useEffect(() => {
    const onStart = (e: Event) => {
      const id = (e as CustomEvent<{ id?: MissionId }>).detail?.id ?? "premier-devis";
      setMissionId(id);
      setStepIndex(0);
      setPhase("steps");
      setNewClientBranch(false);
      setOpen(true);
      void hapticTap("light");
    };
    window.addEventListener(MISSION_START_EVENT, onStart);
    return () => window.removeEventListener(MISSION_START_EVENT, onStart);
  }, []);

  useEffect(() => {
    if (open) document.body.dataset.aknoGuidedMission = "1";
    else delete document.body.dataset.aknoGuidedMission;
    return () => {
      delete document.body.dataset.aknoGuidedMission;
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setPrerequisiteBlock(null);
      setPrerequisiteChecking(false);
      return;
    }
    const pre = mission.prerequisite;
    if (!pre) {
      setPrerequisiteBlock(null);
      setPrerequisiteChecking(false);
      return;
    }
    let cancelled = false;
    setPrerequisiteChecking(true);
    void Promise.resolve(pre.check()).then((ok) => {
      if (cancelled) return;
      setPrerequisiteChecking(false);
      setPrerequisiteBlock(ok ? null : pre);
    });
    return () => {
      cancelled = true;
    };
  }, [open, missionId, mission.prerequisite]);

  const onDone = useCallback(() => {
    setPhase("done");
    void hapticTap("select");
    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      markMissionDone(missionId, user.id);
      window.dispatchEvent(
        new CustomEvent(MISSION_DONE_EVENT, { detail: { id: missionId } }),
      );
    });
  }, [missionId]);

  if (!open) return null;

  if (prerequisiteChecking) return null;

  if (prerequisiteBlock) {
    return (
      <MissionPrerequisiteOverlay
        mission={mission}
        prerequisite={prerequisiteBlock}
        onClose={close}
        onLaunch={(id) => requestMission(id)}
        reduceMotion={reduceMotion}
      />
    );
  }

  return (
    <MissionTourOverlay
      open={open}
      mission={mission}
      steps={steps}
      stepIndex={stepIndex}
      onStepIndex={setStepIndex}
      phase={phase}
      onClose={close}
      onDone={onDone}
      onActivateNewClientBranch={activateNewClientBranch}
      reduceMotion={reduceMotion}
    />
  );
}

export function isGuidedMissionOpen(): boolean {
  return document.body.dataset.aknoGuidedMission === "1";
}

export function requestMission(id: MissionId) {
  if (!TOUR_ENABLED) return;
  window.dispatchEvent(
    new CustomEvent(MISSION_START_EVENT, { detail: { id } }),
  );
}

export function requestPremierDevisMission() {
  requestMission("premier-devis");
}

export function requestPageTour(page: TourPageId, force = true) {
  if (!TOUR_ENABLED) return;
  void dismissCompteOverlaysAndGoTo(page).then(() => {
    window.dispatchEvent(
      new CustomEvent(TOUR_START_EVENT, { detail: { force, page } }),
    );
  });
}

export { MISSION_DONE_EVENT };
export type { MissionCatalogEntry };