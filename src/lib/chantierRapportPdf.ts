import { jsPDF } from "jspdf";
import {
  CO,
  accentRgb,
  contactLine,
  legalLine,
  legalName,
} from "./devisDoc";

export type RapportPhoto = {
  phase: "avant" | "pendant" | "apres";
  /** URL signée ou data URL. */
  src: string;
};

export type ChantierRapportInput = {
  title: string;
  client: string;
  address: string;
  phone: string;
  startDate: string;
  endDate: string;
  statusName: string;
  notes: string;
  include: { photos: boolean; heures: boolean; notes: boolean };
  photos: RapportPhoto[];
  hours: { name: string; minutes: number }[];
  journal: { date: string; text: string }[];
  checklist: { label: string; fait: boolean }[];
};

const MAX_PHOTOS = 12;
const MAX_EDGE = 1024;
const JPEG_Q = 0.7;
const MAX_BYTES = Math.floor(3.5 * 1024 * 1024);

const PHASE_LABEL: Record<RapportPhoto["phase"], string> = {
  avant: "Avant travaux",
  pendant: "Pendant",
  apres: "Après travaux",
};

function frDay(iso: string) {
  const d = new Date(iso.includes("T") ? iso : `${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function durationLabel(totalMinutes: number) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")}`;
}

async function fetchAsBitmap(src: string): Promise<ImageBitmap | null> {
  try {
    if (src.startsWith("data:")) {
      const res = await fetch(src);
      const blob = await res.blob();
      return await createImageBitmap(blob);
    }
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

function bitmapToJpeg(
  bitmap: ImageBitmap,
  maxEdge: number,
  quality: number,
): string | null {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, w, h);
  return canvas.toDataURL("image/jpeg", quality);
}

async function preparePhotos(
  photos: RapportPhoto[],
  maxEdge: number,
  quality: number,
  limit: number,
): Promise<{ phase: RapportPhoto["phase"]; dataUrl: string }[]> {
  const order: RapportPhoto["phase"][] = ["avant", "apres", "pendant"];
  const ranked = [...photos].sort(
    (a, b) => order.indexOf(a.phase) - order.indexOf(b.phase),
  );
  const out: { phase: RapportPhoto["phase"]; dataUrl: string }[] = [];
  for (const photo of ranked) {
    if (out.length >= limit) break;
    const bitmap = await fetchAsBitmap(photo.src);
    if (!bitmap) continue;
    const dataUrl = bitmapToJpeg(bitmap, maxEdge, quality);
    bitmap.close();
    if (dataUrl) out.push({ phase: photo.phase, dataUrl });
  }
  return out;
}

function renderPdf(
  input: ChantierRapportInput,
  photos: { phase: RapportPhoto["phase"]; dataUrl: string }[],
): jsPDF {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const M = 16;
  const CW = W - 2 * M;
  const BOT = 278;
  const ACC = accentRgb();
  const INK: [number, number, number] = [22, 22, 26];
  const MUT: [number, number, number] = [108, 108, 116];
  const LINE: [number, number, number] = [228, 228, 233];
  const font = (sz: number, b = false, c: number[] = INK) => {
    pdf.setFont("helvetica", b ? "bold" : "normal");
    pdf.setFontSize(sz);
    pdf.setTextColor(...(c as [number, number, number]));
  };
  const lh = (sz: number) => sz * 0.3528 * 1.38;
  const wrap = (s: string, w: number, sz: number, b = false) => {
    font(sz, b);
    return pdf.splitTextToSize(s || "", w) as string[];
  };
  const txt = (
    s: string | string[],
    x: number,
    y: number,
    o: {
      sz?: number;
      b?: boolean;
      c?: number[];
      al?: "right" | "left" | "center";
      w?: number;
    } = {},
  ) => {
    const sz = o.sz || 9;
    const lines =
      typeof s === "string" ? (o.w ? wrap(s, o.w, sz, o.b) : [s]) : s;
    font(sz, o.b, o.c || INK);
    pdf.text(lines, x, y, { align: o.al || "left", lineHeightFactor: 1.38 });
    return lines.length * lh(sz);
  };
  let y = 0;
  const newPage = () => {
    pdf.addPage();
    pdf.setFillColor(...ACC);
    pdf.rect(0, 0, W, 1.6, "F");
    y = 18;
  };
  const ensure = (h: number) => {
    if (y + h > BOT) newPage();
  };
  const cap = (s: string) => {
    ensure(8);
    y += txt(s.toUpperCase(), M, y, { sz: 7, b: true, c: ACC });
    y += 1.5;
  };

  pdf.setFillColor(...ACC);
  pdf.rect(0, 0, W, 1.6, "F");
  let lx = M;
  if (CO.logo) {
    try {
      const fmt = /^data:image\/png/i.test(CO.logo) ? "PNG" : "JPEG";
      pdf.addImage(CO.logo, fmt, M, 13, 20, 20, undefined, "FAST");
      lx = M + 25;
    } catch {
      lx = M;
    }
  }
  const lw = 120 - (lx - M);
  let hy = 17.5;
  hy +=
    txt(legalName() || "Votre entreprise", lx, hy, { sz: 13, b: true, w: lw }) -
    lh(13) +
    5.2;
  const [cl1, cl2] = contactLine();
  for (const s of [
    [CO.form, CO.owner].filter(Boolean).join(" · "),
    cl1,
    cl2,
  ].filter(Boolean) as string[]) {
    hy += txt(s, lx, hy, { sz: 8.3, c: MUT, w: lw });
  }
  const legal = legalLine();
  if (legal) hy += 1 + txt(legal, lx, hy + 1, { sz: 7, c: MUT, w: lw });
  txt("RAPPORT", W - M, 18.5, { sz: 9, b: true, c: ACC, al: "right" });
  txt("Fin de chantier", W - M, 27, { sz: 14, b: true, al: "right" });
  y = Math.max(hy, 36) + 4;

  const bw = (CW - 6) / 2;
  const clientLines = [
    input.client || "Client",
    input.phone ? `Tél. ${input.phone}` : "",
  ].filter(Boolean);
  const siteLines = wrap(input.address || "Adresse à préciser", bw - 10, 9);
  const leftLines = clientLines.flatMap((s, i) =>
    wrap(s, bw - 10, i === 0 ? 10.5 : 8.5, i === 0),
  );
  const bh =
    Math.max(
      10 + leftLines.length * lh(9),
      10 + siteLines.length * lh(9),
    ) + 4;
  ensure(bh + 16);
  pdf.setDrawColor(...LINE);
  pdf.setLineWidth(0.25);
  pdf.roundedRect(M, y, bw, bh, 2, 2, "S");
  pdf.roundedRect(M + bw + 6, y, bw, bh, 2, 2, "S");
  txt("CLIENT", M + 5, y + 6, { sz: 7, b: true, c: ACC });
  txt(leftLines, M + 5, y + 11, { sz: 9 });
  txt("ADRESSE DU CHANTIER", M + bw + 11, y + 6, { sz: 7, b: true, c: ACC });
  txt(siteLines, M + bw + 11, y + 11, { sz: 9, b: true });
  y += bh + 6;

  const meta = `Du ${frDay(input.startDate)} au ${frDay(input.endDate)} · ${input.statusName}`;
  y += txt(input.title || "Chantier", M, y, { sz: 13, b: true, w: CW });
  y += 1;
  y += txt(meta, M, y, { sz: 9, c: MUT, w: CW });
  y += 4;

  if (input.include.photos && photos.length > 0) {
    cap("Photos");
    const col = (CW - 8) / 3;
    const cell = col;
    for (let i = 0; i < photos.length; i += 3) {
      ensure(cell + 8);
      const row = photos.slice(i, i + 3);
      row.forEach((photo, idx) => {
        const x = M + idx * (col + 4);
        try {
          pdf.addImage(photo.dataUrl, "JPEG", x, y, cell, cell * 0.75, undefined, "FAST");
        } catch {
          /* image illisible */
        }
        txt(PHASE_LABEL[photo.phase], x, y + cell * 0.75 + 4, {
          sz: 7.5,
          c: MUT,
          w: cell,
        });
      });
      y += cell * 0.75 + 8;
    }
  }

  if (input.include.heures && input.hours.length > 0) {
    cap("Heures");
    const totals = new Map<string, number>();
    for (const row of input.hours) {
      totals.set(row.name, (totals.get(row.name) ?? 0) + row.minutes);
    }
    for (const [name, minutes] of totals) {
      ensure(6);
      y += txt(`${name} — ${durationLabel(minutes)}`, M, y, { sz: 10, w: CW });
      y += 1;
    }
    y += 2;
  }

  if (input.include.notes) {
    const note = input.notes.trim();
    if (note) {
      cap("Notes");
      const lines = wrap(note, CW, 9.5);
      ensure(lines.length * lh(9.5) + 2);
      y += txt(lines, M, y, { sz: 9.5 });
      y += 3;
    }
    if (input.journal.length > 0) {
      cap("Journal");
      for (const entry of input.journal) {
        const head = frDay(entry.date);
        const body = wrap(entry.text || "—", CW, 9);
        ensure(lh(8) + body.length * lh(9) + 3);
        y += txt(head, M, y, { sz: 8, c: MUT });
        y += txt(body, M, y, { sz: 9.5 });
        y += 2;
      }
    }
  }

  const done = input.checklist.filter((item) => item.fait && item.label.trim());
  if (done.length > 0) {
    cap("Checklist");
    for (const item of done) {
      ensure(6);
      y += txt(`• ${item.label.trim()}`, M, y, { sz: 10, w: CW });
      y += 1;
    }
  }

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p += 1) {
    pdf.setPage(p);
    font(8, false, MUT);
    pdf.text(`${legalName() || "Rapport de fin de chantier"} · ${p}/${pages}`, M, 290);
  }
  return pdf;
}

export async function makeChantierRapportPdf(
  input: ChantierRapportInput,
): Promise<jsPDF> {
  let edge = MAX_EDGE;
  let quality = JPEG_Q;
  let limit = MAX_PHOTOS;
  let photos = input.include.photos
    ? await preparePhotos(input.photos, edge, quality, limit)
    : [];
  let pdf = renderPdf(input, photos);
  let guard = 0;
  while (pdf.output("arraybuffer").byteLength > MAX_BYTES && guard < 8) {
    guard += 1;
    if (quality > 0.4) quality = Math.round((quality - 0.1) * 10) / 10;
    else if (edge > 640) edge = Math.round(edge * 0.8);
    else if (limit > 4) limit -= 2;
    else break;
    photos = input.include.photos
      ? await preparePhotos(input.photos, edge, quality, limit)
      : [];
    pdf = renderPdf(input, photos);
  }
  return pdf;
}

export function rapportPdfBase64(pdf: jsPDF): string {
  const dataUri = pdf.output("datauristring");
  const comma = dataUri.indexOf(",");
  return comma >= 0 ? dataUri.slice(comma + 1) : dataUri;
}
