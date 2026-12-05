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
  | "verif";

export function isPastPasswordStep(step: unknown): boolean {
  if (typeof step !== "string") return false;
  if (step === "password") return false;
  return (
    QUESTIONNAIRE_ORDER.includes(step as OnboardingStepId) ||
    step === "entreprise" ||
    step === "verif" ||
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
    case "bienvenue":
      return "verif";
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
): "signup-password" | "questionnaire" | "entreprise" | "verif" {
  return resume;
}

export type FlowScreenId =
  | "signup-password"
  | "questionnaire"
  | "entreprise"
  | "verif";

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

export function progressIndexForFlowScreen(
  screen: FlowScreenId | string,
  qStep: number,
): number | null {
  if (screen === "questionnaire") return qStep;
  if (screen === "entreprise") return QUESTIONNAIRE_STEP_COUNT;
  if (screen === "verif") return QUESTIONNAIRE_STEP_COUNT + 1;
  return null;
}