import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
  entrepriseInitials,
  readFacturationSettingsFromStorage,
} from "../../store/facturationSettings";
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

const ACCENT = "#0a84ff";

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
  color: #1c1c1e;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  font-size: 10px;
  line-height: 1.45;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12);
  padding: 7% 7% 6%;
}

.apercu-doc__head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  margin-bottom: 12px;
}

.apercu-doc__brand-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
  max-width: 58%;
}

.apercu-doc__logo {
  display: block;
  width: 44px;
  height: 44px;
  object-fit: contain;
  object-position: center;
  flex-shrink: 0;
}

.apercu-doc__logo-mark {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: ${ACCENT};
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.apercu-doc__company-name {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.25;
  color: #1c1c1e;
}

.apercu-doc__meta-wrap {
  flex: none;
  text-align: right;
  max-width: 42%;
}

.apercu-doc__doc-kind {
  margin: 0 0 8px;
  font-size: 28px;
  font-weight: 700;
  letter-spacing: 0.12em;
  line-height: 1;
  color: #1c1c1e;
}

.apercu-doc__meta-grid {
  display: grid;
  grid-template-columns: auto auto;
  gap: 3px 12px;
  justify-content: end;
  margin: 0;
  font-size: 9px;
  color: #8e8e93;
}

.apercu-doc__meta-grid dt {
  margin: 0;
  text-align: right;
}

.apercu-doc__meta-grid dd {
  margin: 0;
  text-align: left;
  color: #3a3a3c;
  font-variant-numeric: tabular-nums;
}

.apercu-doc__accent-rule {
  height: 2px;
  margin: 0 0 16px;
  background: ${ACCENT};
  border: none;
}

.apercu-doc__party-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 14px;
}

.apercu-doc__party-card {
  padding: 10px 12px;
  border-radius: 10px;
  background: #f7f7f9;
}

.apercu-doc__party-title {
  margin: 0 0 8px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #8e8e93;
}

.apercu-doc__party-rows {
  margin: 0;
  font-size: 9.5px;
  color: #1c1c1e;
  line-height: 1.4;
}

.apercu-doc__party-row {
  display: grid;
  grid-template-columns: 72px 1fr;
  gap: 6px;
  margin-bottom: 4px;
}

.apercu-doc__party-row:last-child {
  margin-bottom: 0;
}

.apercu-doc__party-label {
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8e8e93;
}

.apercu-doc__party-value {
  margin: 0;
  word-break: break-word;
}

.apercu-doc__object {
  margin-bottom: 14px;
}

.apercu-doc__object-line {
  margin: 0;
  font-size: 11px;
  font-weight: 600;
  color: #1c1c1e;
}

.apercu-doc__object-chantier {
  margin: 4px 0 0;
  font-size: 9.5px;
  color: #636366;
}

.apercu-doc__table {
  width: 100%;
  border-collapse: collapse;
  margin-bottom: 16px;
  font-size: 9px;
}

.apercu-doc__table thead th {
  padding: 7px 6px;
  background: #1c1c1e;
  color: #fff;
  font-size: 7.5px;
  font-weight: 600;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  text-align: left;
}

.apercu-doc__table thead th.num {
  text-align: right;
}

.apercu-doc__table td {
  padding: 6px;
  vertical-align: top;
  border-bottom: 0.5px solid #e5e5ea;
}

.apercu-doc__table td.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.apercu-doc__table tbody tr.apercu-doc__row--alt td {
  background: #fafafa;
}

.apercu-doc__table tbody tr.apercu-doc__row--alt td.apercu-doc__cell-designation {
  background: #fafafa;
}

.apercu-doc__cell-designation {
  width: 34%;
  min-width: 0;
}

.apercu-doc__line-title {
  margin: 0;
  font-size: 9.5px;
  font-weight: 500;
  color: #1c1c1e;
}

.apercu-doc__section-band td {
  padding: 8px 6px;
  background: #efeff2 !important;
  border-bottom: 0.5px solid #d8d8dc;
}

.apercu-doc__section-title {
  font-size: 10px;
  font-weight: 600;
  color: #1c1c1e;
}

.apercu-doc__section-subtotal {
  text-align: right;
  font-size: 9px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: #3a3a3c;
}

.apercu-doc__totals {
  margin-left: auto;
  width: 54%;
  font-size: 9.5px;
  margin-bottom: 16px;
}

.apercu-doc__total-line {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  border-bottom: 0.5px solid #e5e5ea;
  font-variant-numeric: tabular-nums;
  color: #3a3a3c;
}

.apercu-doc__total-line:last-child {
  border-bottom: none;
}

.apercu-doc__total-ttc {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  background: ${ACCENT};
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.apercu-doc__total-net {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.apercu-doc__conditions {
  margin-bottom: 14px;
}

.apercu-doc__conditions-title {
  margin: 0 0 6px;
  font-size: 8px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #8e8e93;
}

.apercu-doc__conditions-body {
  font-size: 9px;
  line-height: 1.45;
  color: #48484a;
}

.apercu-doc__conditions-body p {
  margin: 0 0 5px;
}

.apercu-doc__conditions-body p:last-child {
  margin-bottom: 0;
}

.apercu-doc__bon {
  margin-top: 14px;
  margin-bottom: 18px;
  border: 0.5px solid #c7c7cc;
  border-radius: 6px;
  overflow: hidden;
}

.apercu-doc__bon-title {
  margin: 0;
  padding: 8px 10px;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #1c1c1e;
  border-bottom: 0.5px solid #e5e5ea;
  background: #fafafa;
}

.apercu-doc__bon-cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  min-height: 52px;
}

.apercu-doc__bon-col {
  padding: 10px;
  font-size: 9px;
  color: #48484a;
}

.apercu-doc__bon-col + .apercu-doc__bon-col {
  border-left: 0.5px solid #e5e5ea;
}

.apercu-doc__bon-col-label {
  display: block;
  margin-bottom: 20px;
  font-size: 8px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #8e8e93;
}

.apercu-doc__footer {
  margin-top: auto;
  padding-top: 12px;
  border-top: 0.5px solid #e5e5ea;
  text-align: center;
  font-size: 7.5px;
  line-height: 1.5;
  color: #8e8e93;
}

.apercu-doc__footer-line {
  margin: 0;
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

  const onTouchStart = useCallback(
    (e: ReactTouchEvent) => {
      if (e.touches.length === 2) {
        pinchRef.current = {
          startDist: touchDistance(e.touches[0], e.touches[1]),
          startScale: scale,
        };
      }
    },
    [scale],
  );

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

function PartyField({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null;
  return (
    <div className="apercu-doc__party-row">
      <span className="apercu-doc__party-label">{label}</span>
      <p className="apercu-doc__party-value">{value}</p>
    </div>
  );
}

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
  const assurance = settings.assurance;
  const companyName =
    entreprise.raisonSociale.trim() || "Mon entreprise";
  const initials = entrepriseInitials(companyName);

  const docNumber = useMemo(() => {
    if (props.type === "devis") {
      const p = settings.devis.prefix.trim();
      const n = settings.devis.nextNumber.trim();
      return [p, n].filter(Boolean).join("") || "Provisoire";
    }
    const p = settings.factures.prefix.trim();
    const n = settings.factures.nextNumber.trim();
    return [p, n].filter(Boolean).join("") || "Provisoire";
  }, [
    props.type,
    settings.devis.nextNumber,
    settings.devis.prefix,
    settings.factures.nextNumber,
    settings.factures.prefix,
  ]);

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

  const hasConditions =
    props.paymentConditions.trim().length > 0 ||
    props.secondaryMentions.trim().length > 0 ||
    props.clientNote.trim().length > 0;

  const decennaleFooter = useMemo(() => {
    const insurer = assurance.assureur.trim();
    const policy = assurance.numeroContrat.trim();
    if (insurer && policy) {
      return `Assurance décennale — ${insurer}, police n° ${policy}`;
    }
    if (insurer) return `Assurance décennale — ${insurer}`;
    if (policy) return `Assurance décennale — police n° ${policy}`;
    return "";
  }, [assurance.assureur, assurance.numeroContrat]);

  const footerParts = useMemo(() => {
    const parts: string[] = [];
    if (companyName) parts.push(companyName);
    if (entreprise.siret.trim()) parts.push(`SIRET ${entreprise.siret.trim()}`);
    if (entreprise.tvaIntra.trim()) parts.push(`TVA ${entreprise.tvaIntra.trim()}`);
    if (decennaleFooter) parts.push(decennaleFooter);
    parts.push("Page 1/1");
    return parts;
  }, [
    companyName,
    decennaleFooter,
    entreprise.siret,
    entreprise.tvaIntra,
  ]);

  const pageHeight = pageWidth > 0 ? pageWidth * 1.414 : 0;
  const stageW = pageWidth * scale;
  const stageH = pageHeight * scale;

  let zebra = 0;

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
                  display: "flex",
                  flexDirection: "column",
                }}
              >
                <header className="apercu-doc__head">
                  <div className="apercu-doc__brand-row">
                    {entreprise.logoDataUrl ? (
                      <img
                        src={entreprise.logoDataUrl}
                        alt=""
                        className="apercu-doc__logo"
                      />
                    ) : (
                      <div className="apercu-doc__logo-mark" aria-hidden>
                        {initials}
                      </div>
                    )}
                    <p className="apercu-doc__company-name">{companyName}</p>
                  </div>
                  <div className="apercu-doc__meta-wrap">
                    <p className="apercu-doc__doc-kind">
                      {props.type === "devis" ? "DEVIS" : "FACTURE"}
                    </p>
                    <dl className="apercu-doc__meta-grid">
                      <dt>N°</dt>
                      <dd>{docNumber}</dd>
                      <dt>Date</dt>
                      <dd>{formatDateFr()}</dd>
                      {props.type === "devis" ? (
                        <>
                          <dt>Validité</dt>
                          <dd>{props.validityDays} jours</dd>
                        </>
                      ) : (
                        <>
                          <dt>Échéance</dt>
                          <dd>{formatDateFr(props.dueIso)}</dd>
                          <dt>Type</dt>
                          <dd>{props.factureKindLabel}</dd>
                        </>
                      )}
                    </dl>
                  </div>
                </header>

                <hr className="apercu-doc__accent-rule" />

                <div className="apercu-doc__party-grid">
                  <PartyCard title="Émetteur">
                    <PartyField label="Adresse" value={entreprise.adresse} />
                    <PartyField label="Téléphone" value={entreprise.telephone} />
                    <PartyField label="E-mail" value={entreprise.email} />
                    <PartyField
                      label="SIRET"
                      value={
                        entreprise.siret.trim()
                          ? entreprise.siret.trim()
                          : ""
                      }
                    />
                    <PartyField
                      label="TVA"
                      value={
                        entreprise.tvaIntra.trim()
                          ? entreprise.tvaIntra.trim()
                          : ""
                      }
                    />
                  </PartyCard>
                  <PartyCard title="Client">
                    <PartyField label="Nom" value={props.clientName} />
                  </PartyCard>
                </div>

                {props.subject.trim() ||
                props.chantierName ||
                props.chantierAddress ? (
                  <ObjectBlock
                    subject={props.subject}
                    chantierName={props.chantierName}
                    chantierAddress={props.chantierAddress}
                  />
                ) : null}

                <table className="apercu-doc__table">
                  <thead>
                    <tr>
                      <th className="apercu-doc__cell-designation">Désignation</th>
                      <th className="num">Qté</th>
                      <th>Unité</th>
                      <th className="num">P.U. HT</th>
                      <th className="num">TVA</th>
                      <th className="num">Total HT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionBlocks.map(({ section, lines, subtotalHt }) => {
                      const showSubtotal =
                        sectionBlocks.length > 1 ||
                        section.title.trim().length > 0;
                      const rows: ReactNode[] = [];
                      if (section.title.trim()) {
                        rows.push(
                          <tr key={`sec-${section.id}`} className="apercu-doc__section-band">
                            <td colSpan={4} className="apercu-doc__section-title">
                              {section.title}
                            </td>
                            <td colSpan={2} className="apercu-doc__section-subtotal">
                              {showSubtotal && lines.length > 0
                                ? `Sous-total HT ${formatMontantFr(subtotalHt)}`
                                : ""}
                            </td>
                          </tr>,
                        );
                      }
                      for (const line of lines) {
                        const alt = zebra % 2 === 1;
                        zebra += 1;
                        rows.push(
                          <tr
                            key={line.id}
                            className={alt ? "apercu-doc__row--alt" : undefined}
                          >
                            <td className="apercu-doc__cell-designation">
                              <p className="apercu-doc__line-title">
                                {line.designation}
                              </p>
                            </td>
                            <td className="num">{formatQty(line.quantity)}</td>
                            <td>{UNIT_LABEL[line.unite]}</td>
                            <td className="num">
                              {formatMontantFr(line.unitPriceHt)}
                            </td>
                            <td className="num">{line.tva} %</td>
                            <td className="num">{formatMontantFr(lineHt(line))}</td>
                          </tr>,
                        );
                      }
                      if (
                        showSubtotal &&
                        lines.length > 0 &&
                        !section.title.trim()
                      ) {
                        rows.push(
                          <tr key={`sub-${section.id}`} className="apercu-doc__section-band">
                            <td colSpan={4} className="apercu-doc__section-title">
                              Sous-total
                            </td>
                            <td colSpan={2} className="apercu-doc__section-subtotal">
                              {formatMontantFr(subtotalHt)}
                            </td>
                          </tr>,
                        );
                      }
                      return rows;
                    })}
                  </tbody>
                </table>

                <TotalsBlock
                  type={props.type}
                  totals={props.totals}
                  remiseLabel={remiseLabel}
                  remiseValue={props.remise.value}
                  acomptePercent={props.acomptePercent}
                />

                {hasConditions ? (
                  <div className="apercu-doc__conditions">
                    <p className="apercu-doc__conditions-title">Conditions</p>
                    <div className="apercu-doc__conditions-body">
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
                  </div>
                ) : null}

                {props.type === "devis" && props.showBonPourAccord ? (
                  <BonPourAccordBlock />
                ) : null}

                <footer className="apercu-doc__footer">
                  <p className="apercu-doc__footer-line">{footerParts.join(" · ")}</p>
                </footer>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function PartyCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="apercu-doc__party-card">
      <p className="apercu-doc__party-title">{title}</p>
      <div className="apercu-doc__party-rows">{children}</div>
    </div>
  );
}

function ObjectBlock({
  subject,
  chantierName,
  chantierAddress,
}: {
  subject: string;
  chantierName: string | null;
  chantierAddress: string | null;
}) {
  const addr = chantierAddress?.trim();
  const chantierLine =
    chantierName && addr
      ? `${chantierName} — ${addr}`
      : addr || chantierName || "";
  return (
    <div className="apercu-doc__object">
      {subject.trim() ? (
        <p className="apercu-doc__object-line">Objet : {subject.trim()}</p>
      ) : null}
      {chantierLine ? (
        <p className="apercu-doc__object-chantier">{chantierLine}</p>
      ) : null}
    </div>
  );
}

function BonPourAccordBlock() {
  return (
    <div className="apercu-doc__bon">
      <p className="apercu-doc__bon-title">Bon pour accord</p>
      <div className="apercu-doc__bon-cols">
        <div className="apercu-doc__bon-col">
          <span className="apercu-doc__bon-col-label">Date</span>
        </div>
        <div className="apercu-doc__bon-col">
          <span className="apercu-doc__bon-col-label">
            Lu et approuvé — Signature
          </span>
        </div>
      </div>
    </div>
  );
}

function TotalsBlock({
  type,
  totals,
  remiseLabel,
  remiseValue,
  acomptePercent,
}: {
  type: ApercuDocType;
  totals: ApercuTotals;
  remiseLabel: string;
  remiseValue: number;
  acomptePercent: number;
}) {
  return (
    <div className="apercu-doc__totals">
      <div className="apercu-doc__total-line">
        <span>Total HT</span>
        <span>{formatMontantFr(totals.totalHtBrut)}</span>
      </div>
      {remiseValue > 0 ? (
        <>
          <div className="apercu-doc__total-line">
            <span>Remise</span>
            <span>{remiseLabel}</span>
          </div>
          <div className="apercu-doc__total-line">
            <span>HT après remise</span>
            <span>{formatMontantFr(totals.totalHtNet)}</span>
          </div>
        </>
      ) : null}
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
      <div className="apercu-doc__total-ttc">
        <span>Total TTC</span>
        <span>{formatMontantFr(totals.totalTtc)}</span>
      </div>
      {type === "devis" ? (
        <>
          {acomptePercent > 0 ? (
            <div className="apercu-doc__total-line">
              <span>Acompte ({acomptePercent} %)</span>
              <span>{formatMontantFr(totals.acompteAmount)}</span>
            </div>
          ) : null}
          <div className="apercu-doc__total-net">
            <span>Net à payer</span>
            <span>{formatMontantFr(totals.netAPayer)}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}