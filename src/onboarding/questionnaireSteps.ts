export const QUESTIONNAIRE_STEP_COUNT = 5;
/** Questionnaire (5) + entreprise + verif */
export const ONBOARDING_PROGRESS_TOTAL = QUESTIONNAIRE_STEP_COUNT + 2;

export type OnboardingStepId =
  | "password"
  | "q1"
  | "q2"
  | "q3"
  | "q4"
  | "q5"
  | "entreprise"
  | "verif"
  | "forfait"
  | "bienvenue";

const QUESTIONNAIRE_ORDER: OnboardingStepId[] = [
  "q1",
  "q2",
  "q3",
  "q4",
  "q5",
];

export type ResumeScreenId =
  | "signup-password"
  | "questionnaire"
  | "entreprise"
  | "verif"
  | "forfaits";

export function isPastPasswordStep(step: unknown): boolean {
  if (typeof step !== "string") return false;
  if (step === "password") return false;
  return (
    QUESTIONNAIRE_ORDER.includes(step as OnboardingStepId) ||
    step === "entreprise" ||
    step === "verif" ||
    step === "forfait" ||
    step === "bienvenue"
  );
}

export function questionnaireStepIndex(id: OnboardingStepId): number {
  return QUESTIONNAIRE_ORDER.indexOf(id);
}

export function resolveQuestionnaireResumeStep(onboardingStep: unknown): number {
  if (typeof onboardingStep !== "string") return 0;
  if (onboardingStep === "password") return 0;
  const idx = QUESTIONNAIRE_ORDER.indexOf(onboardingStep as OnboardingStepId);
  return idx >= 0 ? idx : 0;
}

export function resolveResumeScreen(
  onboardingStep: unknown,
): ResumeScreenId {
  if (typeof onboardingStep !== "string") {
    return "signup-password";
  }
  switch (onboardingStep) {
    case "password":
      return "signup-password";
    case "entreprise":
      return "entreprise";
    case "verif":
      return "verif";
    // AD-52 · forfait choisi (ou fin d'inscription interrompue) : reprise sur l'écran Forfaits,
    // plus sur « Vérifie tes informations » ni sur le mot de passe.
    case "forfait":
    case "bienvenue":
      return "forfaits";
    default:
      if (QUESTIONNAIRE_ORDER.includes(onboardingStep as OnboardingStepId)) {
        return "questionnaire";
      }
      return isPastPasswordStep(onboardingStep)
        ? "questionnaire"
        : "signup-password";
  }
}

export function resumeScreenToFlowScreen(
  resume: ResumeScreenId,
): "signup-password" | "questionnaire" | "entreprise" | "verif" | "forfaits" {
  return resume;
}

export type FlowScreenId =
  | "signup-password"
  | "questionnaire"
  | "entreprise"
  | "verif"
  | "forfaits"
  | "security";

export function bootFlowScreen(
  resumePending: boolean,
  signupFlowScreen: string,
  bootStep: unknown,
): string {
  if (!resumePending) {
    return signupFlowScreen;
  }
  const resume = resolveResumeScreen(bootStep);
  if (resume === "signup-password" && isPastPasswordStep(bootStep)) {
    return "questionnaire";
  }
  return resumeScreenToFlowScreen(resume);
}

const ONBOARDING_PRE_SIGNUP_STEPS = 4;

/** Nombre d’étapes affichées dans la barre (e-mail → sécurité). */
export const ONBOARDING_FLOW_SCREEN_TOTAL =
  ONBOARDING_PRE_SIGNUP_STEPS + ONBOARDING_PROGRESS_TOTAL + 2;

export function progressIndexForFlowScreen(
  screen: FlowScreenId | string,
  qStep: number,
): number {
  const pre = ONBOARDING_PRE_SIGNUP_STEPS;
  switch (screen) {
    case "signup-email":
    case "login":
      return 0;
    case "signup-phone":
      return 1;
    case "signup-otp":
      return 2;
    case "signup-password":
      return 3;
    case "questionnaire":
      return pre + qStep;
    case "entreprise":
      return pre + QUESTIONNAIRE_STEP_COUNT;
    case "verif":
      return pre + QUESTIONNAIRE_STEP_COUNT + 1;
    case "forfaits":
      return pre + QUESTIONNAIRE_STEP_COUNT + 2;
    case "security":
      return pre + QUESTIONNAIRE_STEP_COUNT + 3;
    default:
      return 0;
  }
}