import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { readFacturationSettingsFromStorage } from "../../store/facturationSettings";
import { UNIT_LABEL, type ArticleUnite } from "../../store/prix";

export type ApercuDocType = "devis" | "facture";

export type ApercuLineSection = { id: string; title: string };

export type ApercuLine = {
  id: string;
  sectionId: string;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tva: number;
  unite: ArticleUnite;
};

export type ApercuTotals = {
  totalHtBrut: number;
  remiseAmount: number;
  totalHtNet: number;
  tvaByRate: Partial<Record<"20" | "10" | "5.5", number>>;
  totalTtc: number;
  acompteAmount: number;
  netAPayer: number;
};

export type ApercuDocProps = {
  type: ApercuDocType;
  clientName: string;
  chantierName: string | null;
  chantierAddress: string | null;
  subject: string;
  validityDays: number;
  dueIso: string;
  factureKindLabel: string;
  sections: ApercuLineSection[];
  lines: ApercuLine[];
  remise: { mode: "percent" | "euro"; value: number };
  acomptePercent: number;
  totals: ApercuTotals;
  paymentConditions: string;
  secondaryMentions: string;
  clientNote: string;
  showBonPourAccord: boolean;
};

const STYLES = `
.apercu-doc {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: #f2f2f7;
}

.apercu-doc__scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-x pan-y;
  padding: 16px 16px 32px;
}

.apercu-doc__stage {
  position: relative;
  margin: 0 auto;
}

.apercu-doc__page {
  box-sizing: border-box;
  background: #fff;
  color: #111;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  font-size: 9px;
  line-height: 1.35;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12);
  padding: 28px 26px 32px;
}

.apercu-doc__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 18px;
}

.apercu-doc__brand {
  flex: 1;
  min-width: 0;
  max-width: 55%;
}

.apercu-doc__logo {
  display: block;
  max-width: 88px;
  max-height: 40px;
  margin-bottom: 6px;
  object-fit: contain;
  object-position: left center;
}

.apercu-doc__company-name {
  margin: 0 0 4px;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
}

.apercu-doc__company-lines {
  margin: 0;
  font-size: 8.5px;
  color: #333;
  white-space: pre-line;
}

.apercu-doc__meta {
  flex: none;
  max-width: 42%;
  text-align: right;
  font-size: 8.5px;
}

.apercu-doc__doc-kind {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.06em;
}

.apercu-doc__block {
  margin-bottom: 12px;
}

.apercu-doc__block-title {
  margin: 0 0 3px;
  font-size: 7.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #666;
}

.apercu-doc__block-text {
  margin: 0;
  font-size: 9.5px;
  color: #111;
}

.apercu-doc__table {
  width: 100%;
  border-collapse: collapse;
  margin: 10px 0 14px;
  font-size: 8.5px;
}

.apercu-doc__table th {
  padding: 5px 4px;
  border-bottom: 0.5px solid #ccc;
  font-weight: 600;
  text-align: left;
  color: #444;
}

.apercu-doc__table th.num,
.apercu-doc__table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.apercu-doc__table td {
  padding: 5px 4px;
  border-bottom: 0.5px solid #eee;
  vertical-align: top;
}

.apercu-doc__section-row td {
  padding-top: 10px;
  border-bottom: none;
  font-weight: 700;
  font-size: 9px;
}

.apercu-doc__section-sub td {
  border-bottom: 0.5px solid #ddd;
  font-weight: 600;
  font-size: 8.5px;
}

.apercu-doc__totals {
  margin-left: auto;
  width: 52%;
  font-size: 8.5px;
}

.apercu-doc__total-line {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
  font-variant-numeric: tabular-nums;
}

.apercu-doc__total-line--emph {
  font-weight: 700;
  font-size: 9.5px;
  padding-top: 4px;
}

.apercu-doc__legal {
  margin-top: 14px;
  font-size: 8px;
  color: #333;
  line-height: 1.4;
}

.apercu-doc__legal p {
  margin: 0 0 6px;
}

.apercu-doc__bon {
  margin-top: 16px;
  padding: 12px 14px;
  border: 0.5px solid #999;
  border-radius: 4px;
  font-size: 8.5px;
}

.apercu-doc__bon-title {
  margin: 0 0 8px;
  font-weight: 700;
  text-transform: uppercase;
  font-size: 9px;
  letter-spacing: 0.03em;
}

.apercu-doc__bon-lines {
  display: flex;
  gap: 24px;
  margin-top: 28px;
  font-size: 8px;
  color: #444;
}
`;

function formatMontantFr(amount: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatQty(q: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(q);
}

function formatDateFr(iso?: string): string {
  const d = iso ? new Date(`${iso}T12:00:00`) : new Date();
  return new Intl.DateTimeFormat("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
}

function tvaLabel(rate: "20" | "10" | "5.5"): string {
  return rate === "5.5" ? "5,5 %" : `${rate} %`;
}

function lineHt(line: ApercuLine): number {
  return line.quantity * line.unitPriceHt;
}

function touchDistance(t1: React.Touch, t2: React.Touch): number {
  const dx = t1.clientX - t2.clientX;
  const dy = t1.clientY - t2.clientY;
  return Math.hypot(dx, dy);
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function usePinchZoom(min = 1, max = 3) {
  const [scale, setScale] = useState(1);
  const pinchRef = useRef<{ startDist: number; startScale: number } | null>(null);

  const onTouchStart = useCallback((e: ReactTouchEvent) => {
    if (e.touches.length === 2) {
      pinchRef.current = {
        startDist: touchDistance(e.touches[0], e.touches[1]),
        startScale: scale,
      };
    }
  }, [scale]);

  const onTouchMove = useCallback(
    (e: ReactTouchEvent) => {
      if (e.touches.length !== 2 || !pinchRef.current) return;
      e.preventDefault();
      const dist = touchDistance(e.touches[0], e.touches[1]);
      const ratio = dist / pinchRef.current.startDist;
      setScale(clamp(pinchRef.current.startScale * ratio, min, max));
    },
    [max, min],
  );

  const onTouchEnd = useCallback(() => {
    if (pinchRef.current) pinchRef.current = null;
  }, []);

  return { scale, onTouchStart, onTouchMove, onTouchEnd };
}

const DEFAULT_SECTION_ID = "sec-default";

export function ApercuDoc(props: ApercuDocProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(0);
  const { scale, onTouchStart, onTouchMove, onTouchEnd } = usePinchZoom(1, 3);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setPageWidth(Math.max(0, el.clientWidth - 32));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const settings = useMemo(() => readFacturationSettingsFromStorage(), []);
  const entreprise = settings.entreprise;
  const companyName =
    entreprise.raisonSociale.trim() || "Mon entreprise";

  const docNumber = useMemo(() => {
    if (props.type === "devis") {
      const p = settings.devis.prefix.trim();
      const n = settings.devis.nextNumber.trim();
      return [p, n].filter(Boolean).join("") || "Provisoire";
    }
    const p = settings.factures.prefix.trim();
    const n = settings.factures.nextNumber.trim();
    return [p, n].filter(Boolean).join("") || "Provisoire";
  }, [props.type, settings.devis.nextNumber, settings.devis.prefix, settings.factures.nextNumber, settings.factures.prefix]);

  const companyLines = useMemo(() => {
    const lines: string[] = [];
    if (entreprise.adresse.trim()) lines.push(entreprise.adresse.trim());
    if (entreprise.telephone.trim()) lines.push(`Tél. ${entreprise.telephone.trim()}`);
    if (entreprise.email.trim()) lines.push(entreprise.email.trim());
    if (entreprise.siret.trim()) lines.push(`SIRET ${entreprise.siret.trim()}`);
    if (entreprise.tvaIntra.trim()) lines.push(`TVA ${entreprise.tvaIntra.trim()}`);
    return lines.join("\n");
  }, [entreprise]);

  const sectionBlocks = useMemo(() => {
    const ordered = props.sections.filter(
      (s) => s.id === DEFAULT_SECTION_ID || s.title.trim().length > 0,
    );
    const withLines = ordered.filter((s) =>
      props.lines.some((l) => l.sectionId === s.id),
    );
    const use = withLines.length > 0 ? withLines : ordered.slice(0, 1);
    return use.map((section) => ({
      section,
      lines: props.lines.filter((l) => l.sectionId === section.id),
      subtotalHt: props.lines
        .filter((l) => l.sectionId === section.id)
        .reduce((acc, l) => acc + lineHt(l), 0),
    }));
  }, [props.lines, props.sections]);

  const remiseLabel =
    props.remise.value <= 0
      ? formatMontantFr(0)
      : props.remise.mode === "percent"
        ? `${props.remise.value} % (${formatMontantFr(props.totals.remiseAmount)})`
        : formatMontantFr(props.remise.value);

  const pageHeight = pageWidth > 0 ? pageWidth * 1.414 : 0;
  const stageW = pageWidth * scale;
  const stageH = pageHeight * scale;

  return (
    <>
      <style>{STYLES}</style>
      <div className="apercu-doc">
        <div
          ref={viewportRef}
          className="apercu-doc__scroll"
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
        >
          {pageWidth > 0 ? (
            <div
              className="apercu-doc__stage"
              style={{ width: stageW, height: stageH }}
            >
              <div
                className="apercu-doc__page"
                style={{
                  width: pageWidth,
                  minHeight: pageHeight,
                  transform: `scale(${scale})`,
                  transformOrigin: "top left",
                }}
              >
                <header className="apercu-doc__head">
                  <div className="apercu-doc__brand">
                    {entreprise.logoDataUrl ? (
                      <img
                        src={entreprise.logoDataUrl}
                        alt=""
                        className="apercu-doc__logo"
                      />
                    ) : null}
                    <p className="apercu-doc__company-name">{companyName}</p>
                    {companyLines ? (
                      <p className="apercu-doc__company-lines">{companyLines}</p>
                    ) : null}
                  </div>
                  <div className="apercu-doc__meta">
                    <p className="apercu-doc__doc-kind">
                      {props.type === "devis" ? "DEVIS" : "FACTURE"}
                    </p>
                    <p style={{ margin: 0 }}>N° {docNumber}</p>
                    <p style={{ margin: "4px 0 0" }}>
                      Date : {formatDateFr()}
                    </p>
                    {props.type === "devis" ? (
                      <p style={{ margin: "4px 0 0" }}>
                        Validité : {props.validityDays} jours
                      </p>
                    ) : (
                      <>
                        <p style={{ margin: "4px 0 0" }}>
                          Échéance : {formatDateFr(props.dueIso)}
                        </p>
                        <p style={{ margin: "4px 0 0" }}>
                          Type : {props.factureKindLabel}
                        </p>
                      </>
                    )}
                  </div>
                </header>

                <ClientSubjectBlocks
                  clientName={props.clientName}
                  subject={props.subject}
                  chantierName={props.chantierName}
                  chantierAddress={props.chantierAddress}
                />

                <table className="apercu-doc__table">
                  <thead>
                    <tr>
                      <th>Désignation</th>
                      <th className="num">Qté</th>
                      <th>Unité</th>
                      <th className="num">P.U. HT</th>
                      <th className="num">TVA</th>
                      <th className="num">Total HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionBlocks.map(({ section, lines, subtotalHt }) => (
                      <SectionTableRows
                        key={section.id}
                        sectionTitle={section.title}
                        lines={lines}
                        subtotalHt={subtotalHt}
                        showSubtotal={sectionBlocks.length > 1 || section.title.trim().length > 0}
                      />
                    ))}
                  </tbody>
                </table>

                <TotalsBlock
                  type={props.type}
                  totals={props.totals}
                  remiseLabel={remiseLabel}
                  acomptePercent={props.acomptePercent}
                />

                <div className="apercu-doc__legal">
                  {props.paymentConditions.trim() ? (
                    <p>{props.paymentConditions}</p>
                  ) : null}
                  {props.secondaryMentions.trim() ? (
                    <p>{props.secondaryMentions}</p>
                  ) : null}
                  {props.clientNote.trim() ? (
                    <p>{props.clientNote}</p>
                  ) : null}
                </div>

                {props.type === "devis" && props.showBonPourAccord ? (
                  <div className="apercu-doc__bon">
                    <p className="apercu-doc__bon-title">Bon pour accord</p>
                    <p style={{ margin: 0 }}>
                      Je soussigné(e) accepte le présent devis et les conditions
                      ci-dessus.
                    </p>
                    <div className="apercu-doc__bon-lines">
                      <span>Date : ____________________</span>
                      <span>Signature :</span>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function ClientSubjectBlocks({
  clientName,
  subject,
  chantierName,
  chantierAddress,
}: {
  clientName: string;
  subject: string;
  chantierName: string | null;
  chantierAddress: string | null;
}) {
  return (
    <>
      <div className="apercu-doc__block">
        <p className="apercu-doc__block-title">Client</p>
        <p className="apercu-doc__block-text">{clientName}</p>
      </div>
      {subject.trim() ? (
        <div className="apercu-doc__block">
          <p className="apercu-doc__block-title">Objet</p>
          <p className="apercu-doc__block-text">{subject.trim()}</p>
        </div>
      ) : null}
      {chantierName ? (
        <div className="apercu-doc__block">
          <p className="apercu-doc__block-title">Chantier</p>
          <p className="apercu-doc__block-text">
            {chantierName}
            {chantierAddress ? (
              <>
                <br />
                {chantierAddress}
              </>
            ) : null}
          </p>
        </div>
      ) : null}
    </>
  );
}

function SectionTableRows({
  sectionTitle,
  lines,
  subtotalHt,
  showSubtotal,
}: {
  sectionTitle: string;
  lines: ApercuLine[];
  subtotalHt: number;
  showSubtotal: boolean;
}) {
  return (
    <>
      {sectionTitle.trim() ? (
        <tr className="apercu-doc__section-row">
          <td colSpan={6}>{sectionTitle}</td>
        </tr>
      ) : null}
      {lines.map((line) => (
        <tr key={line.id}>
          <td>{line.designation}</td>
          <td className="num">{formatQty(line.quantity)}</td>
          <td>{UNIT_LABEL[line.unite]}</td>
          <td className="num">{formatMontantFr(line.unitPriceHt)}</td>
          <td className="num">{line.tva} %</td>
          <td className="num">{formatMontantFr(lineHt(line))}</td>
        </tr>
      ))}
      {showSubtotal && lines.length > 0 ? (
        <tr className="apercu-doc__section-sub">
          <td colSpan={5}>Sous-total HT</td>
          <td className="num">{formatMontantFr(subtotalHt)}</td>
        </tr>
      ) : null}
    </>
  );
}

function TotalsBlock({
  type,
  totals,
  remiseLabel,
  acomptePercent,
}: {
  type: ApercuDocType;
  totals: ApercuTotals;
  remiseLabel: string;
  acomptePercent: number;
}) {
  return (
    <div className="apercu-doc__totals">
      <div className="apercu-doc__total-line">
        <span>Total HT</span>
        <span>{formatMontantFr(totals.totalHtBrut)}</span>
      </div>
      <div className="apercu-doc__total-line">
        <span>Remise</span>
        <span>{remiseLabel}</span>
      </div>
      <div className="apercu-doc__total-line">
        <span>HT après remise</span>
        <span>{formatMontantFr(totals.totalHtNet)}</span>
      </div>
      {(["20", "10", "5.5"] as const).map((rate) => {
        const v = totals.tvaByRate[rate];
        if (v == null || v < 0.005) return null;
        return (
          <div key={rate} className="apercu-doc__total-line">
            <span>TVA {tvaLabel(rate)}</span>
            <span>{formatMontantFr(v)}</span>
          </div>
        );
      })}
      <div className="apercu-doc__total-line apercu-doc__total-line--emph">
        <span>Total TTC</span>
        <span>{formatMontantFr(totals.totalTtc)}</span>
      </div>
      {type === "devis" ? (
        <>
          <div className="apercu-doc__total-line">
            <span>Acompte ({acomptePercent} %)</span>
            <span>{formatMontantFr(totals.acompteAmount)}</span>
          </div>
          <div className="apercu-doc__total-line apercu-doc__total-line--emph">
            <span>Net à payer</span>
            <span>{formatMontantFr(totals.netAPayer)}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}