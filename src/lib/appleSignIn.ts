import { Capacitor } from "@capacitor/core";
import { SignInWithApple } from "@capacitor-community/apple-sign-in";
import { supabase } from "./supabase";
import { isNative, PROD_ORIGIN } from "./native";

const CHARSET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._";

function randomRawNonce(length = 32): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += CHARSET[bytes[i]! % CHARSET.length];
  }
  return out;
}

/** SHA-256 hex, attendu par `ASAuthorizationAppleIDRequest.nonce`. */
async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Sign in with Apple natif iOS (feuille système + Face ID), puis session Supabase via identity token.
 * Ne s'exécute que sur plateforme native iOS avec le plugin disponible.
 */
export async function signInWithAppleNative(): Promise<Error | null> {
  if (!isNative()) return new Error("non_native");

  const rawNonce = randomRawNonce();
  const hashedNonce = await sha256Hex(rawNonce);

  let identityToken: string;
  try {
    const result = await SignInWithApple.authorize({
      clientId: "com.akno.app",
      redirectURI: `${PROD_ORIGIN}/auth/callback`,
      scopes: "email name",
      state: randomRawNonce(16),
      nonce: hashedNonce,
    });
    identityToken = result.response.identityToken;
    if (!identityToken) return new Error("missing_identity_token");
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: "apple",
    token: identityToken,
    nonce: rawNonce,
  });
  if (error) return error;
  return null;
}

/** Évite d'ouvrir SFSafariViewController pour Apple quand le natif est disponible. */
export function appleNativeSignInAvailable(): boolean {
  if (!isNative()) return false;
  try {
    return Capacitor.isPluginAvailable("SignInWithApple");
  } catch {
    return false;
  }
}
