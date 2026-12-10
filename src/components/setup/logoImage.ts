export type LoadedLogo = {
  /** Source dessinable, orientation EXIF déjà corrigée. */
  source: CanvasImageSource;
  width: number;
  height: number;
  /** Image d'origine pour re-recadrer pendant la session. */
  blob: Blob;
};

/** Charge une image (fichier ou URL) en respectant l'orientation EXIF. */
export async function loadLogoImage(input: Blob | string): Promise<LoadedLogo> {
  let blob: Blob;
  if (typeof input === "string") {
    const res = await fetch(input, { mode: "cors" });
    if (!res.ok) throw new Error("logo_fetch_failed");
    blob = await res.blob();
  } else {
    blob = input;
  }

  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, blob };
    } catch {
      /* repli <img> ci-dessous */
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("logo_decode_failed"));
      img.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, blob };
  } finally {
    // L'image décodée reste utilisable après la révocation de l'URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
