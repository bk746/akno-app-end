import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { ChevronRight, Plus, Search, Trash2 } from "lucide-react";
import {
  CATEGORIE_LABEL,
  CATEGORIE_ORDER,
  UNIT_LABEL,
  applyPrixCatalog,
  upsertArticleInCatalog,
  computeOuvrageTotals,
  formatMargePercent,
  formatPrixHt,
  margeEuro,
  newArticleId,
  newCompagnonId,
  newComposantId,
  readPrixCatalog,
  loadPrixCatalogFromArtisans,
  venteFromAchatCoefficient,
  coefficientFromAchatVente,
  type ArticleCategorie,
  type ArticlePrix,
  type ArticleTva,
  type ArticleUnite,
  type Compagnon,
  type OuvrageComposant,
  type PrixCatalog,
} from "../../store/prix";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import { useDiscardConfirm, useLeaveSave } from "./useLeaveSave";
import {
  CARD,
  ReglageChamp,
  ReglagesLargeTitle,
  ReglagesSubNav,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SEP,
  SHELL,
  useReglagesEditDraft,
  useReglagesScroll,
} from "./ReglageChamp";
import { numberFormatter } from "../../lib/intlCache";

const TVA_OPTIONS: ArticleTva[] = [20, 10, 5.5];

function parseNum(raw: string): number {
  const cleaned = raw
    .replace(/\s/g, "")
    .replace(/€/g, "")
    .replace(",", ".");
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatDecimalFr(n: number, decimals = 2): string {
  return numberFormatter("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n);
}

function formatCoefFr(n: number): string {
  return numberFormatter("fr-FR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(n);
}

function formatMontantInputFr(n: number): string {
  return formatDecimalFr(n, 2);
}

function formatTauxH(amount: number): string {
  return `${formatPrixHt(amount)}/h`;
}

function articleSubtitle(article: ArticlePrix): string {
  const prix = `${formatPrixHt(article.prixVenteHt)}/${UNIT_LABEL[article.unite]}`;
  return `${prix} · marge ${formatMargePercent(article.prixAchatHt, article.prixVenteHt)}`;
}

function formatQty(q: number): string {
  return numberFormatter("fr-FR", {
    maximumFractionDigits: 2,
  }).format(q);
}

function composantUnitLabel(ref: ArticlePrix): string {
  return `${formatPrixHt(ref.prixVenteHt)}/${UNIT_LABEL[ref.unite]}`;
}

function OuvrageRecapCard({
  achatHt,
  venteHt,
}: {
  achatHt: number;
  venteHt: number;
}) {
  const marge = margeEuro(achatHt, venteHt);
  return (
    <section style={{ ...CARD, marginTop: 8, marginBottom: 20 }}>
      <ReglageChamp
        label="Coût de revient"
        value=""
        displayValue={formatPrixHt(achatHt)}
        editing={false}
      />
      <ReglageChamp
        label="Prix de vente"
        value=""
        displayValue={formatPrixHt(venteHt)}
        editing={false}
      />
      <ReglageChamp
        label="Marge"
        value=""
        displayValue={`${formatPrixHt(marge)} · ${formatMargePercent(achatHt, venteHt)}`}
        editing={false}
        last
      />
    </section>
  );
}

function ComposantPicker({
  articles,
  excludeId,
  onPick,
  onClose,
}: {
  articles: ArticlePrix[];
  excludeId: string;
  onPick: (articleId: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const pool = useMemo(() => {
    const list = articles.filter(
      (a) =>
        a.id !== excludeId &&
        (a.categorie === "main_oeuvre" || a.categorie === "materiaux"),
    );
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (a) =>
        a.nom.toLowerCase().includes(s) ||
        CATEGORIE_LABEL[a.categorie].toLowerCase().includes(s),
    );
  }, [articles, excludeId, q]);

  return (
    <PickerChrome
      title="Composant"
      scrollProgress={scrollProgress}
      onClose={onClose}
      scrollRef={scrollRef}
      largeTitle="Choisir un article"
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          margin: "0 16px 12px",
          padding: "8px 12px",
          borderRadius: 10,
          background: "rgba(120,120,128,0.16)",
        }}
      >
        <Search size={18} color="#8e8e93" aria-hidden />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Rechercher"
          style={{
            flex: 1,
            border: "none",
            background: "transparent",
            fontSize: 17,
            outline: "none",
          }}
        />
      </div>
      <section style={{ ...CARD, marginBottom: 24 }}>
        {pool.map((a, i) => (
          <button
            key={a.id}
            type="button"
            onClick={() => {
              onPick(a.id);
              onClose();
            }}
            style={{ ...ROW_BTN, minHeight: 58 }}
          >
            <span style={{ flex: 1, minWidth: 0 }}>
              <span
                style={{
                  display: "block",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: 17,
                }}
              >
                {a.nom}
              </span>
              <span
                style={{
                  display: "block",
                  marginTop: 2,
                  fontSize: 15,
                  color: "rgba(60,60,67,0.6)",
                }}
              >
                {CATEGORIE_LABEL[a.categorie]} · {composantUnitLabel(a)}
              </span>
            </span>
            {i < pool.length - 1 ? (
              <span aria-hidden style={{ ...SEP, left: 16 }} />
            ) : null}
          </button>
        ))}
      </section>
    </PickerChrome>
  );
}

function PickerChrome({
  title,
  scrollProgress,
  onClose,
  scrollRef,
  largeTitle,
  children,
}: {
  title: string;
  scrollProgress: number;
  onClose: () => void;
  scrollRef: RefObject<HTMLDivElement | null>;
  largeTitle: string;
  children: ReactNode;
}) {
  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title={title}
        scrollProgress={scrollProgress}
        editing={false}
        showEditControls={false}
        onEdit={() => {}}
        onCancel={onClose}
        onSave={onClose}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          {largeTitle}
        </ReglagesLargeTitle>
        {children}
      </div>
    </div>
  );
}

function ComposantLigne({
  line,
  refArticle,
  editing,
  onQtyChange,
  onDelete,
  last,
}: {
  line: OuvrageComposant;
  refArticle: ArticlePrix | undefined;
  editing: boolean;
  onQtyChange: (q: number) => void;
  onDelete: () => void;
  last: boolean;
}) {
  const startX = useRef(0);
  const [offset, setOffset] = useState(0);
  const nom = refArticle?.nom ?? "Article introuvable";
  const vente = refArticle?.prixVenteHt ?? 0;
  const total = vente * line.quantite;
  const subtitle = refArticle
    ? `${formatQty(line.quantite)} × ${composantUnitLabel(refArticle)}`
    : `${formatQty(line.quantite)} × —`;

  const onTouchStart = (e: React.TouchEvent) => {
    if (!editing) return;
    startX.current = e.touches[0]?.clientX ?? 0;
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!editing) return;
    const dx = (e.changedTouches[0]?.clientX ?? 0) - startX.current;
    if (dx < -60) setOffset(-72);
    else setOffset(0);
  };

  return (
    <div style={{ position: "relative", overflow: "hidden" }}>
      {editing ? (
        <button
          type="button"
          onClick={onDelete}
          style={{
            position: "absolute",
            right: 0,
            top: 0,
            bottom: 0,
            width: 72,
            border: "none",
            background: "#ff3b30",
            color: "#fff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          aria-label="Supprimer"
        >
          <Trash2 size={18} aria-hidden />
        </button>
      ) : null}
      <div
        style={{
          transform: `translateX(${offset}px)`,
          transition: "transform 0.2s ease",
          background: "#fff",
        }}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div style={{ ...ROW_BTN, alignItems: "center", minHeight: 58 }}>
          <span style={{ flex: 1, minWidth: 0, paddingRight: 4 }}>
            <span
              style={{
                display: "block",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontSize: 17,
              }}
            >
              {nom}
            </span>
            {editing ? (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  marginTop: 4,
                  fontSize: 15,
                  color: "rgba(60,60,67,0.6)",
                }}
              >
                Qté
                <input
                  type="text"
                  inputMode="decimal"
                  value={formatQty(line.quantite)}
                  onChange={(e) => onQtyChange(parseNum(e.target.value))}
                  style={{
                    width: 72,
                    padding: "4px 8px",
                    borderRadius: 8,
                    border: "1px solid rgba(120,120,128,0.3)",
                    fontSize: 15,
                  }}
                />
                <span>× {refArticle ? formatPrixHt(vente) : "—"}</span>
              </label>
            ) : (
              <span
                style={{
                  display: "block",
                  marginTop: 2,
                  fontSize: 15,
                  color: "rgba(60,60,67,0.6)",
                }}
              >
                {subtitle}
              </span>
            )}
          </span>
          <span
            style={{
              flexShrink: 0,
              fontSize: 17,
              color: "#000",
            }}
          >
            {formatPrixHt(total)}
          </span>
          {!last ? <span aria-hidden style={{ ...SEP, left: 16 }} /> : null}
        </div>
      </div>
    </div>
  );
}

function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const idx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const count = options.length;

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        width: "100%",
        padding: 2,
        borderRadius: 9,
        background: "rgba(120,120,128,0.16)",
        boxSizing: "border-box",
      }}
    >
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 2,
          bottom: 2,
          left: 2,
          width: `calc((100% - 4px) / ${count})`,
          borderRadius: 7,
          background: "#fff",
          boxShadow:
            "0 1px 2px rgba(0, 0, 0, 0.08), 0 0.5px 0 rgba(0, 0, 0, 0.04)",
          transform: `translateX(calc(${idx} * 100%))`,
          transition: "transform 0.22s cubic-bezier(0.4, 0, 0.2, 1)",
          pointerEvents: "none",
        }}
      />
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          style={{
            flex: 1,
            position: "relative",
            zIndex: 1,
            margin: 0,
            padding: "7px 2px",
            border: "none",
            background: "transparent",
            color: "#000",
            fontSize: 13,
            fontWeight: 600,
            lineHeight: 1.2,
            cursor: disabled ? "default" : "pointer",
            opacity: disabled ? 0.65 : 1,
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

function SegmentedField<T extends string | number>({
  label,
  options,
  value,
  onChange,
  editing,
  last,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  editing: boolean;
  last?: boolean;
}) {
  return (
    <div style={{ position: "relative", padding: "11px 16px 12px" }}>
      <span
        style={{
          display: "block",
          fontSize: 17,
          color: "#000",
          marginBottom: 8,
        }}
      >
        {label}
      </span>
      <SegmentedControl
        options={options}
        value={value}
        onChange={onChange}
        disabled={!editing}
      />
      {!last ? <span aria-hidden style={{ ...SEP, left: 0 }} /> : null}
    </div>
  );
}

const UNIT_OPTIONS = (Object.keys(UNIT_LABEL) as ArticleUnite[]).map((u) => ({
  value: u,
  label: UNIT_LABEL[u],
}));

const CATEGORIE_OPTIONS = CATEGORIE_ORDER.map((cat) => ({
  value: cat,
  label: CATEGORIE_LABEL[cat],
}));

const TVA_SEGMENT_OPTIONS = TVA_OPTIONS.map((t) => ({
  value: t,
  label: t === 5.5 ? "5,5 %" : `${t} %`,
}));

const ROW_BTN: CSSProperties = {
  position: "relative",
  display: "flex",
  alignItems: "center",
  gap: 8,
  width: "100%",
  margin: 0,
  padding: "10px 12px 10px 16px",
  border: "none",
  background: "transparent",
  textAlign: "left",
  cursor: "pointer",
  boxSizing: "border-box",
};

function ArticleFiche({
  initial,
  isNew,
  allArticles,
  onSave,
  onClose,
}: {
  initial: ArticlePrix;
  isNew: boolean;
  allArticles: ArticlePrix[];
  onSave: (a: ArticlePrix) => void;
  onClose: () => void;
}) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(initial);
  const article = draft;
  const nav = useReglagesNav();
  const articlesById = useMemo(
    () => new Map(allArticles.map((a) => [a.id, a])),
    [allArticles],
  );
  const hasComposants = (draft.composants?.length ?? 0) > 0;

  useEffect(() => {
    if (isNew) startEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mode édition uniquement à l'ouverture
  }, []);

  const applyComposants = (composants: OuvrageComposant[] | undefined) => {
    const base = { ...draft, composants };
    const totals = computeOuvrageTotals(base, articlesById);
    setDraft({ ...base, ...totals });
  };

  useEffect(() => {
    if (draft.categorie !== "ouvrages" || !draft.composants?.length) return;
    const totals = computeOuvrageTotals(draft, articlesById);
    setDraft((prev) => {
      if (
        prev.prixAchatHt === totals.prixAchatHt &&
        prev.prixVenteHt === totals.prixVenteHt &&
        prev.coefficient === totals.coefficient
      ) {
        return prev;
      }
      return { ...prev, ...totals };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recalcul si prix composants changent
  }, [allArticles]);

  const patch = (partial: Partial<ArticlePrix>) => {
    const next = { ...article, ...partial };
    if (partial.categorie && partial.categorie !== "ouvrages") {
      next.composants = undefined;
    }
    if (next.composants?.length) {
      const totals = computeOuvrageTotals(next, articlesById);
      setDraft({ ...next, ...totals });
    } else {
      setDraft(next);
    }
  };

  const persistArticle = () => {
    const toSave =
      draft.composants?.length && draft.categorie === "ouvrages"
        ? { ...draft, ...computeOuvrageTotals(draft, articlesById) }
        : draft;
    onSave(toSave);
  };

  /* AD-97 · quitter la fiche en mode Modifier (glissement, flèche ronde, fermeture, arrière-plan)
     enregistre l'article ; sans nom : feuille « Enregistrer les modifications ? ». */
  const editBaselineRef = useRef<ArticlePrix>(initial);
  const { markSaved, dirty, sheet } = useLeaveSave({
    value: draft,
    baseline: editBaselineRef.current,
    active: editing,
    canSave: !!draft.nom.trim(),
    save: persistArticle,
    discard: () => {
      if (!isNew) cancelEdit();
    },
  });
  const { confirmDiscard, sheet: discardSheet } = useDiscardConfirm();

  const saveArticle = () => {
    if (!draft.nom.trim()) return;
    persistArticle();
    markSaved();
    endEdit();
    nav.pop();
  };

  const beginEdit = () => {
    editBaselineRef.current = draft;
    startEdit();
  };

  const setAchat = (v: string) => {
    const prixAchatHt = parseNum(v);
    const prixVenteHt = venteFromAchatCoefficient(
      prixAchatHt,
      article.coefficient,
    );
    patch({ prixAchatHt, prixVenteHt });
  };

  const setCoef = (v: string) => {
    const coefficient = parseNum(v) || 1;
    const prixVenteHt = venteFromAchatCoefficient(
      article.prixAchatHt,
      coefficient,
    );
    patch({ coefficient, prixVenteHt });
  };

  const setVente = (v: string) => {
    const prixVenteHt = parseNum(v);
    const coefficient = coefficientFromAchatVente(
      article.prixAchatHt,
      prixVenteHt,
    );
    patch({ prixVenteHt, coefficient });
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Article"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={beginEdit}
        onCancel={() => confirmDiscard(dirty, isNew ? onClose : cancelEdit)}
        onSave={saveArticle}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          {article.nom || "Nouvel article"}
        </ReglagesLargeTitle>
        <style>
          {`
            [data-article-fiche] input::placeholder {
              color: rgba(60, 60, 67, 0.35);
            }
          `}
        </style>
        <section style={CARD} data-article-fiche>
          <ReglageChamp
            label="Nom"
            value={article.nom}
            editing={editing}
            placeholder="Ex. Pose prise électrique"
            onChange={(nom) => patch({ nom })}
          />
          <SegmentedField
            label="Catégorie"
            options={CATEGORIE_OPTIONS}
            value={article.categorie}
            onChange={(categorie) => patch({ categorie })}
            editing={editing}
          />
          <SegmentedField
            label="Unité"
            options={UNIT_OPTIONS}
            value={article.unite}
            onChange={(unite) => patch({ unite })}
            editing={editing}
          />
          {!hasComposants ? (
            <>
              <ReglageChamp
                label="Prix achat HT"
                value={formatMontantInputFr(article.prixAchatHt)}
                displayValue={formatPrixHt(article.prixAchatHt)}
                editing={editing}
                inputMode="numeric"
                onChange={setAchat}
              />
              <ReglageChamp
                label="Coefficient"
                value={formatCoefFr(article.coefficient)}
                displayValue={formatCoefFr(article.coefficient)}
                editing={editing}
                inputMode="numeric"
                onChange={setCoef}
              />
              <ReglageChamp
                label="Prix vente HT"
                value={formatMontantInputFr(article.prixVenteHt)}
                displayValue={formatPrixHt(article.prixVenteHt)}
                editing={editing}
                inputMode="numeric"
                onChange={setVente}
              />
            </>
          ) : null}
          <SegmentedField
            label="TVA"
            options={TVA_SEGMENT_OPTIONS}
            value={article.tva}
            onChange={(tva) => patch({ tva })}
            editing={editing}
            last={hasComposants}
          />
          {!hasComposants ? (
            <ReglageChamp
              label="Marge"
              value=""
              displayValue={formatMargePercent(
                article.prixAchatHt,
                article.prixVenteHt,
              )}
              editing={false}
              last
            />
          ) : null}
        </section>

        {article.categorie === "ouvrages" ? (
          <>
            <p style={SECTION_TITLE}>Composants</p>
            <section style={CARD}>
              {(article.composants ?? []).map((line, i, arr) => (
                <ComposantLigne
                  key={line.id}
                  line={line}
                  refArticle={articlesById.get(line.articleId)}
                  editing={editing}
                  onQtyChange={(quantite) => {
                    const composants = (article.composants ?? []).map((c) =>
                      c.id === line.id ? { ...c, quantite } : c,
                    );
                    applyComposants(composants);
                  }}
                  onDelete={() => {
                    const composants = (article.composants ?? []).filter(
                      (c) => c.id !== line.id,
                    );
                    applyComposants(
                      composants.length > 0 ? composants : undefined,
                    );
                  }}
                  last={i === arr.length - 1}
                />
              ))}
              {editing ? (
                <button
                  type="button"
                  onClick={() =>
                    nav.push(
                      `composant-picker-${article.id}`,
                      <ComposantPicker
                        articles={allArticles}
                        excludeId={article.id}
                        onPick={(articleId) => {
                          const composants = [
                            ...(article.composants ?? []),
                            {
                              id: newComposantId(),
                              articleId,
                              quantite: 1,
                            },
                          ];
                          applyComposants(composants);
                          nav.pop();
                        }}
                        onClose={() => nav.pop()}
                      />,
                    )
                  }
                  style={{
                    position: "relative",
                    width: "100%",
                    margin: 0,
                    padding: "14px 16px",
                    border: "none",
                    background: "transparent",
                    color: "#007aff",
                    fontSize: 17,
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  {(article.composants?.length ?? 0) > 0 ? (
                    <span aria-hidden style={{ ...SEP, left: 16 }} />
                  ) : null}
                  Ajouter un composant
                </button>
              ) : null}
            </section>
            {hasComposants ? (
              <OuvrageRecapCard
                achatHt={article.prixAchatHt}
                venteHt={article.prixVenteHt}
              />
            ) : null}
          </>
        ) : null}
      </div>
      {sheet}
      {discardSheet}
    </div>
  );
}

function CompagnonFiche({
  initial,
  isNew,
  onSave,
  onClose,
}: {
  initial: Compagnon;
  isNew: boolean;
  onSave: (c: Compagnon) => void;
  onClose: () => void;
}) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(initial);

  useEffect(() => {
    if (isNew) startEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- édition à l'ouverture
  }, []);

  const nav = useReglagesNav();
  /* AD-97 · même règle que la fiche article. */
  const editBaselineRef = useRef<Compagnon>(initial);
  const { markSaved, dirty, sheet } = useLeaveSave({
    value: draft,
    baseline: editBaselineRef.current,
    active: editing,
    canSave: !!draft.nom.trim(),
    save: () => onSave(draft),
    discard: () => {
      if (!isNew) cancelEdit();
    },
  });
  const { confirmDiscard, sheet: discardSheet } = useDiscardConfirm();

  const save = () => {
    if (!draft.nom.trim()) return;
    onSave(draft);
    markSaved();
    endEdit();
    nav.pop();
  };

  const beginEdit = () => {
    editBaselineRef.current = draft;
    startEdit();
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Compagnon"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={beginEdit}
        onCancel={() => confirmDiscard(dirty, isNew ? onClose : cancelEdit)}
        onSave={save}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          {draft.nom || "Nouveau compagnon"}
        </ReglagesLargeTitle>
        <section style={CARD}>
          <ReglageChamp
            label="Nom"
            value={draft.nom}
            editing={editing}
            onChange={(nom) => setDraft({ ...draft, nom })}
          />
          <ReglageChamp
            label="Taux de vente"
            value={String(draft.tauxVente)}
            displayValue={formatTauxH(draft.tauxVente)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              setDraft({ ...draft, tauxVente: parseNum(v) })
            }
          />
          <ReglageChamp
            label="Coût de revient"
            value={String(draft.coutRevient)}
            displayValue={formatTauxH(draft.coutRevient)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              setDraft({ ...draft, coutRevient: parseNum(v) })
            }
            last
          />
        </section>
      </div>
      {sheet}
      {discardSheet}
    </div>
  );
}

export function ReglagesPrix() {
  const nav = useReglagesNav();
  const [catalog, setCatalog] = useState(() => readPrixCatalog());
  // AD-51 · catalogue relu dans artisans.tarifs à l'ouverture (même catalogue sur tous les appareils).
  useEffect(() => {
    let alive = true;
    void loadPrixCatalogFromArtisans().then((c) => {
      if (alive && c) setCatalog(c);
    });
    return () => {
      alive = false;
    };
  }, []);
  const [query, setQuery] = useState("");

  const { scrollRef } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(catalog);

  const patchTaux = (partial: Partial<PrixCatalog["taux"]>) => {
    setDraft({
      ...draft,
      taux: { ...draft.taux, ...partial },
    });
  };

  /* AD-97 · quitter en mode Modifier enregistre les taux (avant : la flèche retour les jetait). */
  const persistTaux = () => {
    const saved = applyPrixCatalog(draft);
    setCatalog(saved);
  };
  const { leave, markSaved, sheet } = useLeaveSave({
    value: draft,
    baseline: catalog,
    active: editing,
    save: persistTaux,
    discard: cancelEdit,
  });

  const save = () => {
    persistTaux();
    markSaved();
    endEdit();
  };

  const filteredArticles = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return draft.articles;
    return draft.articles.filter(
      (a) =>
        a.nom.toLowerCase().includes(q) ||
        CATEGORIE_LABEL[a.categorie].toLowerCase().includes(q),
    );
  }, [draft.articles, query]);

  const grouped = useMemo(() => {
    const map = new Map<ArticleCategorie, ArticlePrix[]>();
    for (const cat of CATEGORIE_ORDER) map.set(cat, []);
    for (const a of filteredArticles) {
      map.get(a.categorie)?.push(a);
    }
    return CATEGORIE_ORDER.map((cat) => ({
      cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filteredArticles]);

  const persistDraft = (nextDraft: PrixCatalog) => {
    setDraft(nextDraft);
    const saved = applyPrixCatalog(nextDraft);
    setCatalog(saved);
  };

  const saveCompagnon = (compagnon: Compagnon) => {
    const exists = draft.taux.compagnons.some((c) => c.id === compagnon.id);
    const compagnons = exists
      ? draft.taux.compagnons.map((c) =>
          c.id === compagnon.id ? compagnon : c,
        )
      : [...draft.taux.compagnons, compagnon];
    persistDraft({ ...draft, taux: { ...draft.taux, compagnons } });
  };

  const saveArticle = (article: ArticlePrix) => {
    persistDraft(upsertArticleInCatalog(draft, article));
  };

  const openArticleFiche = (article: ArticlePrix, isNew: boolean) => {
    nav.push(
      `article-${article.id}`,
      <ArticleFiche
        key={article.id}
        initial={article}
        isNew={isNew}
        allArticles={draft.articles}
        onSave={(a) => saveArticle(a)}
        onClose={() => nav.pop()}
      />,
    );
  };

  const openNewArticle = () => {
    openArticleFiche(
      {
        id: newArticleId(),
        nom: "",
        categorie: "materiaux",
        unite: "u",
        prixAchatHt: 0,
        coefficient: 1.3,
        prixVenteHt: 0,
        tva: 20,
      },
      true,
    );
  };

  const openNewCompagnon = () => {
    openCompagnonFiche(
      {
        id: newCompagnonId(),
        nom: "",
        tauxVente: draft.taux.tauxHoraireVente,
        coutRevient: draft.taux.coutHoraireRevient,
      },
      true,
    );
  };

  const openCompagnonFiche = (compagnon: Compagnon, isNew: boolean) => {
    nav.push(
      `compagnon-${compagnon.id}`,
      <CompagnonFiche
        key={compagnon.id}
        initial={compagnon}
        isNew={isNew}
        onSave={(c) => saveCompagnon(c)}
        onClose={() => nav.pop()}
      />,
    );
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav
        title="Prix"
        onBack={leave}
        onOk={editing ? save : startEdit}
        okLabel={editing ? "OK" : "Modifier"}
      />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>

        <p style={SECTION_TITLE}>Taux horaires</p>
        <section style={CARD}>
          <ReglageChamp
            label="Taux de vente"
            value={String(draft.taux.tauxHoraireVente)}
            displayValue={formatTauxH(draft.taux.tauxHoraireVente)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ tauxHoraireVente: parseNum(v) })
            }
          />
          <ReglageChamp
            label="Coût de revient"
            value={String(draft.taux.coutHoraireRevient)}
            displayValue={formatTauxH(draft.taux.coutHoraireRevient)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ coutHoraireRevient: parseNum(v) })
            }
          />
          <ReglageChamp
            label="Déplacement"
            value={String(draft.taux.fraisDeplacementForfait)}
            displayValue={formatPrixHt(draft.taux.fraisDeplacementForfait)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ fraisDeplacementForfait: parseNum(v) })
            }
            last
          />
        </section>

        <p style={SECTION_TITLE}>Compagnons</p>
        <section style={CARD}>
          {draft.taux.compagnons.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() =>
                openCompagnonFiche(c, false)
              }
              style={{ ...ROW_BTN, minHeight: 44 }}
            >
              <span
                style={{
                  flex: 1,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontSize: 17,
                  color: "#000",
                }}
              >
                {c.nom}
              </span>
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 17,
                  color: "rgba(60,60,67,0.6)",
                }}
              >
                {formatTauxH(c.tauxVente)}
              </span>
              <ChevronRight
                size={18}
                strokeWidth={2}
                color="rgba(60,60,67,0.3)"
                aria-hidden
              />
              {i < draft.taux.compagnons.length - 1 ? (
                <span aria-hidden style={{ ...SEP, left: 16 }} />
              ) : null}
            </button>
          ))}
          <button
            type="button"
            onClick={openNewCompagnon}
            style={{
              position: "relative",
              width: "100%",
              margin: 0,
              padding: "14px 16px",
              border: "none",
              background: "transparent",
              color: "#007aff",
              fontSize: 17,
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            {draft.taux.compagnons.length > 0 ? (
              <span aria-hidden style={{ ...SEP, left: 16 }} />
            ) : null}
            Ajouter un compagnon
          </button>
        </section>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            margin: "8px 16px 12px",
            padding: "8px 12px",
            borderRadius: 10,
            background: "rgba(120,120,128,0.16)",
          }}
        >
          <Search size={18} color="#8e8e93" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher un article"
            style={{
              flex: 1,
              border: "none",
              background: "transparent",
              fontSize: 17,
              outline: "none",
            }}
          />
        </div>

        {grouped.map(({ cat, items }) => (
          <div key={cat}>
            <p style={SECTION_TITLE}>{CATEGORIE_LABEL[cat]}</p>
            <section style={{ ...CARD, marginBottom: 16 }}>
              {items.map((article, i) => (
                <button
                  key={article.id}
                  type="button"
                  onClick={() =>
                    openArticleFiche(article, false)
                  }
                  style={{ ...ROW_BTN, alignItems: "center", minHeight: 58 }}
                >
                  <span style={{ flex: 1, minWidth: 0, paddingRight: 4 }}>
                    <span
                      style={{
                        display: "block",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        fontSize: 17,
                        color: "#000",
                      }}
                    >
                      {article.nom}
                    </span>
                    <span
                      style={{
                        display: "block",
                        marginTop: 2,
                        fontSize: 15,
                        color: "rgba(60,60,67,0.6)",
                      }}
                    >
                      {articleSubtitle(article)}
                    </span>
                  </span>
                  <ChevronRight
                    size={18}
                    strokeWidth={2}
                    color="rgba(60,60,67,0.3)"
                    aria-hidden
                  />
                  {i < items.length - 1 ? (
                    <span aria-hidden style={{ ...SEP, left: 16 }} />
                  ) : null}
                </button>
              ))}
            </section>
          </div>
        ))}

        <button
          type="button"
          onClick={openNewArticle}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            width: "calc(100% - 32px)",
            margin: "8px 16px 24px",
            padding: "14px 16px",
            border: "none",
            borderRadius: 12,
            background: "#007aff",
            color: "#fff",
            fontSize: 17,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Plus size={20} aria-hidden />
          Nouvel article
        </button>
      </div>
      {sheet}
    </div>
  );
}

export default ReglagesPrix;