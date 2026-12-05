export const ONBOARDING_PHONE_STORAGE_KEY = "akno_onboarding_phone";

export function isOnboardingPending(
  userMetadata: Record<string, unknown> | undefined,
): boolean {
  return userMetadata?.onboarding_pending === true;
}