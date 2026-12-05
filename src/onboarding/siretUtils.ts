/** Chiffres seuls, max 14. */
export function parseSiretInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 14);
}

/** Affichage 3-3-3-5. */
export function formatSiretDisplay(digits: string): string {
  const d = parseSiretInput(digits);
  const a = d.slice(0, 3);
  const b = d.slice(3, 6);
  const c = d.slice(6, 9);
  const e = d.slice(9, 14);
  return [a, b, c, e].filter(Boolean).join(" ");
}

function luhnValid(num: string): boolean {
  if (!/^\d+$/.test(num)) return false;
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let digit = Number(num[num.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function isCompleteSiret(digits: string): boolean {
  return digits.length === 14;
}

export function isValidSiret(digits: string): boolean {
  return isCompleteSiret(digits) && luhnValid(digits);
}