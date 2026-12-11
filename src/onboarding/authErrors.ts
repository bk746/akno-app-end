function payloadText(err: {
  error_description?: string;
  msg?: string;
  message?: string;
  error?: string;
}): string {
  return (
    err.error_description ??
    err.msg ??
    err.message ??
    err.error ??
    ""
  ).toLowerCase();
}

export function mapAuthError(err: unknown, context?: string): string {
  if (err instanceof Error && err.message === "ARTISAN_ROW_MISSING") {
    return "Profil artisan introuvable. Réessaie dans un instant ou contacte le support.";
  }

  if (typeof err === "string") {
    if (err === "ARTISAN_ROW_MISSING") {
      return "Profil artisan introuvable. Réessaie dans un instant ou contacte le support.";
    }
    return err;
  }

  const payload = err as {
    code?: string;
    message?: string;
    error?: string;
    error_description?: string;
    msg?: string;
  };
  const text = payloadText(payload);
  const code = String(payload.code ?? payload.error ?? "").toLowerCase();

  if (context === "email" && (text.includes("invalid") || code.includes("email"))) {
    return "Adresse e-mail invalide.";
  }

  if (
    text.includes("rate") ||
    text.includes("too many") ||
    code.includes("429") ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit"
  ) {
    return "Trop de tentatives. Patiente quelques minutes avant de réessayer.";
  }

  if (
    text.includes("expired") ||
    code.includes("otp_expired") ||
    code === "otp_expired"
  ) {
    return "Code expiré. Demande un nouveau code.";
  }

  if (
    context === "otp" &&
    (text.includes("invalid") ||
      text.includes("token") ||
      code.includes("otp") ||
      text.includes("verify"))
  ) {
    return "Code incorrect. Vérifie les chiffres reçus par e-mail.";
  }

  if (text.includes("invalid login") || text.includes("invalid credentials")) {
    return "E-mail ou mot de passe incorrect.";
  }

  if (text.includes("email")) {
    return "Adresse e-mail invalide.";
  }

  return "Une erreur est survenue. Réessaie.";
}