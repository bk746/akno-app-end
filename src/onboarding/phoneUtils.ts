const FR_MOBILE_DIGITS = 9;

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/** Affichage utilisateur : +33 6 12 34 56 78 */
export function formatFrenchPhoneDisplay(nationalDigits: string): string {
  const d = digitsOnly(nationalDigits).slice(0, FR_MOBILE_DIGITS);
  const parts: string[] = [];
  if (d.length > 0) parts.push(d.slice(0, 1));
  if (d.length > 1) parts.push(d.slice(1, 3));
  if (d.length > 3) parts.push(d.slice(3, 5));
  if (d.length > 5) parts.push(d.slice(5, 7));
  if (d.length > 7) parts.push(d.slice(7, 9));
  return parts.join(" ");
}

export function parsePhoneInput(raw: string): string {
  let d = digitsOnly(raw);
  if (d.startsWith("33")) {
    d = d.slice(2);
  }
  if (d.startsWith("0")) {
    d = d.slice(1);
  }
  return d.slice(0, FR_MOBILE_DIGITS);
}

export function isValidFrenchMobile(nationalDigits: string): boolean {
  const d = digitsOnly(nationalDigits);
  if (d.length !== FR_MOBILE_DIGITS) return false;
  const first = d[0];
  return first === "6" || first === "7";
}

export function toE164French(nationalDigits: string): string {
  return `+33${digitsOnly(nationalDigits)}`;
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}