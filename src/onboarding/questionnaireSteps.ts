export const QUESTIONNAIRE_STEP_COUNT = 5;

export type QuestionnaireStepId = "q1" | "q2" | "q3" | "q4" | "q5";

const STEP_ORDER: QuestionnaireStepId[] = ["q1", "q2", "q3", "q4", "q5"];

export function questionnaireStepIndex(id: QuestionnaireStepId): number {
  return STEP_ORDER.indexOf(id);
}

export function questionnaireStepId(index: number): QuestionnaireStepId {
  return STEP_ORDER[Math.max(0, Math.min(QUESTIONNAIRE_STEP_COUNT - 1, index))];
}

export function resolveQuestionnaireResumeStep(
  onboardingStep: unknown,
): number {
  if (typeof onboardingStep !== "string") return 0;
  if (onboardingStep === "password") return 0;
  const idx = STEP_ORDER.indexOf(onboardingStep as QuestionnaireStepId);
  return idx >= 0 ? idx : 0;
}

export function resolveResumeScreen(
  onboardingStep: unknown,
): "signup-password" | "questionnaire" {
  if (typeof onboardingStep !== "string" || onboardingStep === "password") {
    return "signup-password";
  }
  if (STEP_ORDER.includes(onboardingStep as QuestionnaireStepId)) {
    return "questionnaire";
  }
  return "signup-password";
}