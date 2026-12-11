/* AD-51 · Logo de l'entreprise : redimensionné et compressé avant l'envoi (une photo d'iPhone fait
   souvent 3 à 8 Mo, ce qui alourdissait le PDF et l'envoi des devis). */

export const LOGO_MAX_SIDE = 800;
/** Fichier d'origine refusé au-delà (avant compression). */
export const LOGO_MAX_INPUT_BYTES = 15 * 1024 * 1024;
/** Image compressée refusée au-delà (data URL). */
export const LOGO_MAX_OUTPUT_CHARS = 1_400_000;

/** Taille cible en gardant les proportions (jamais agrandie). */
export function logoTargetSize(width: number, height: number, max = LOGO_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: max, height: max };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Problème bloquant sur le fichier choisi, ou null. */
export function logoFileProblem(file: { type: string; size: number }): string | null {
  if (!/^image\//i.test(file.type)) return "Choisis une image (PNG ou JPEG).";
  if (file.size > LOGO_MAX_INPUT_BYTES) return "Image trop lourde (15 Mo maximum).";
  return null;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("image"));
    };
    img.src = url;
  });
}

/** Redimensionne (800 px max) et compresse. PNG conservé (transparence), sinon JPEG. */
export async function compressLogoFile(file: File): Promise<{ dataUrl: string } | { error: string }> {
  const problem = logoFileProblem(file);
  if (problem) return { error: problem };
  try {
    const img = await loadImage(file);
    const { width, height } = logoTargetSize(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "Impossible de lire cette image." };
    const png = /png/i.test(file.type);
    if (!png) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = png ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.85);
    if (dataUrl.length > LOGO_MAX_OUTPUT_CHARS) return { error: "Logo trop lourd, choisis une image plus simple." };
    return { dataUrl };
  } catch {
    return { error: "Impossible de lire cette image." };
  }
}
