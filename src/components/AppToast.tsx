/* AD-51 · Petit message de confirmation en haut de l'écran (retour de paiement Stripe, etc.).
   Déclenché par l'événement « akno-toast » : showToast("Forfait Pro activé."). */
import { useEffect, useState } from "react";

type Toast = { text: string; tone: "ok" | "error" };

export function showToast(text: string, tone: Toast["tone"] = "ok") {
  window.dispatchEvent(new CustomEvent<Toast>("akno-toast", { detail: { text, tone } }));
}

export function AppToastHost() {
  const [toast, setToast] = useState<Toast | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const on = (e: Event) => {
      const d = (e as CustomEvent<Toast>).detail;
      if (!d?.text) return;
      setToast(d);
      if (t) clearTimeout(t);
      t = setTimeout(() => setToast(null), 4000);
    };
    window.addEventListener("akno-toast", on);
    return () => {
      window.removeEventListener("akno-toast", on);
      if (t) clearTimeout(t);
    };
  }, []);
  if (!toast) return null;
  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      onClick={() => setToast(null)}
      style={{
        position: "fixed",
        top: "calc(env(safe-area-inset-top, 0px) + 10px)",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2147483000,
        maxWidth: "calc(100vw - 40px)",
        padding: "12px 18px",
        borderRadius: 22,
        background: "rgba(28, 28, 30, 0.92)",
        color: toast.tone === "error" ? "#ff6961" : "#fff",
        fontSize: 15,
        lineHeight: "20px",
        fontWeight: 500,
        textAlign: "center",
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
        WebkitBackdropFilter: "blur(20px)",
        backdropFilter: "blur(20px)",
      }}
    >
      {toast.text}
    </div>
  );
}
