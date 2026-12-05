export type PasswordStrength = "weak" | "medium" | "strong";

export function hasMinLength(password: string): boolean {
  return password.length >= 8;
}

export function hasUppercase(password: string): boolean {
  return /[A-ZÀ-ÖØ-Þ]/.test(password);
}

export function hasDigit(password: string): boolean {
  return /\d/.test(password);
}

export function hasSymbol(password: string): boolean {
  return /[^A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(password);
}

function charClassCount(password: string): number {
  let classes = 0;
  if (/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(password)) classes += 1;
  if (/\d/.test(password)) classes += 1;
  if (/[^A-Za-zÀ-ÖØ-öø-ÿ0-9]/.test(password)) classes += 1;
  return classes;
}

export function scorePasswordStrength(password: string): PasswordStrength {
  if (!password) return "weak";
  const len = hasMinLength(password);
  const classes = charClassCount(password);

  if (!len || classes <= 1) return "weak";

  const strong =
    len &&
    hasUppercase(password) &&
    hasDigit(password) &&
    hasSymbol(password);

  if (strong) return "strong";

  if (len && classes >= 2) return "medium";

  return "weak";
}

export const STRENGTH_COLOR: Record<PasswordStrength, string> = {
  weak: "#FF453A",
  medium: "#FF9F0A",
  strong: "#30D158",
};

/** Remplissage barre (scaleX). */
export const STRENGTH_SCALE: Record<PasswordStrength, number> = {
  weak: 1 / 3,
  medium: 2 / 3,
  strong: 1,
};

export const SECURITY_HELP_LABEL: Record<PasswordStrength, string> = {
  weak: "Sécurité : faible",
  medium: "Sécurité : moyenne",
  strong: "Sécurité : bonne",
};