import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Plus, Search, Trash2 } from "lucide-react";
import {
  CATEGORIE_LABEL,
  CATEGORIE_ORDER,
  UNIT_LABEL,
  applyPrixCatalog,
  formatPrixHt,
  formatPrixLigne,
  margePercent,
  newArticleId,
  newCompagnonId,
  readPrixCatalog,
  venteFromAchatCoefficient,
  coefficientFromAchatVente,
  type ArticleCategorie,
  type ArticlePrix,
  type ArticleTva,
  type ArticleUnite,
  type Compagnon,
  type PrixCatalog,
} from "../../store/prix";
import { PushPage } from "../PushPage/PushPage";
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

const TVA_OPTIONS: ArticleTva[] = [20, 10, 5.5];

function parseNum(raw: string): number {
  const n = Number.parseFloat(raw.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function ArticleFiche({
  initial,
  isNew,
  onSave,
  onClose,
}: {
  initial: ArticlePrix;
  isNew: boolean;
  onSave: (a: ArticlePrix) => void;
  onClose: () => void;
}) {
  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(initial);
  const article = draft;

  useEffect(() => {
    if (isNew) startEdit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mode édition uniquement à l'ouverture
  }, []);

  const patch = (partial: Partial<ArticlePrix>) =>
    setDraft({ ...article, ...partial });

  const saveArticle = () => {
    if (!draft.nom.trim()) return;
    onSave(draft);
    endEdit();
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
        onEdit={startEdit}
        onCancel={isNew ? onClose : cancelEdit}
        onSave={saveArticle}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          {article.nom || "Nouvel article"}
        </ReglagesLargeTitle>
        <section style={CARD}>
          <ReglageChamp
            label="Nom"
            value={article.nom}
            editing={editing}
            onChange={(nom) => patch({ nom })}
          />
          <div style={{ padding: "8px 16px 0", fontSize: 17 }}>Catégorie</div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              padding: "8px 16px 12px",
            }}
          >
            {CATEGORIE_ORDER.map((cat) => (
              <button
                key={cat}
                type="button"
                disabled={!editing}
                onClick={() => patch({ categorie: cat })}
                style={pillStyle(article.categorie === cat, !editing)}
              >
                {CATEGORIE_LABEL[cat]}
              </button>
            ))}
          </div>
          <div style={{ padding: "0 16px 8px", fontSize: 17 }}>Unité</div>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 8,
              padding: "0 16px 12px",
            }}
          >
            {(Object.keys(UNIT_LABEL) as ArticleUnite[]).map((u) => (
              <button
                key={u}
                type="button"
                disabled={!editing}
                onClick={() => patch({ unite: u })}
                style={pillStyle(article.unite === u, !editing)}
              >
                {UNIT_LABEL[u]}
              </button>
            ))}
          </div>
          <ReglageChamp
            label="Prix achat HT"
            value={String(article.prixAchatHt)}
            displayValue={formatPrixHt(article.prixAchatHt)}
            editing={editing}
            inputMode="numeric"
            onChange={setAchat}
          />
          <ReglageChamp
            label="Coefficient"
            value={String(article.coefficient)}
            editing={editing}
            inputMode="numeric"
            onChange={setCoef}
          />
          <ReglageChamp
            label="Prix vente HT"
            value={String(article.prixVenteHt)}
            displayValue={formatPrixHt(article.prixVenteHt)}
            editing={editing}
            inputMode="numeric"
            onChange={setVente}
          />
          <div style={{ padding: "0 16px 8px", fontSize: 17 }}>TVA</div>
          <div
            style={{
              display: "flex",
              gap: 8,
              padding: "0 16px 14px",
            }}
          >
            {TVA_OPTIONS.map((t) => (
              <button
                key={t}
                type="button"
                disabled={!editing}
                onClick={() => patch({ tva: t })}
                style={pillStyle(article.tva === t, !editing)}
              >
                {t === 5.5 ? "5,5 %" : `${t} %`}
              </button>
            ))}
          </div>
          <ReglageChamp
            label="Marge"
            value=""
            displayValue={`${margePercent(article.prixAchatHt, article.prixVenteHt)} %`}
            editing={false}
            last
          />
        </section>
      </div>
    </div>
  );
}

function pillStyle(active: boolean, disabled: boolean): CSSProperties {
  return {
    margin: 0,
    padding: "6px 12px",
    border: "none",
    borderRadius: 14,
    background: active ? "#007aff" : "rgba(120,120,128,0.16)",
    color: active ? "#fff" : "#000",
    fontSize: 14,
    fontWeight: 500,
    opacity: disabled ? 0.55 : 1,
    cursor: disabled ? "default" : "pointer",
  };
}

function CompagnonRow({
  compagnon,
  editing,
  onChange,
  onDelete,
}: {
  compagnon: Compagnon;
  editing: boolean;
  onChange: (c: Compagnon) => void;
  onDelete: () => void;
}) {
  const startX = useRef(0);
  const [offset, setOffset] = useState(0);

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
        <ReglageChamp
          label="Nom"
          value={compagnon.nom}
          editing={editing}
          onChange={(nom) => onChange({ ...compagnon, nom })}
        />
        <ReglageChamp
          label="Taux vente / h"
          value={String(compagnon.tauxVente)}
          displayValue={formatPrixHt(compagnon.tauxVente)}
          editing={editing}
          inputMode="numeric"
          onChange={(v) =>
            onChange({ ...compagnon, tauxVente: parseNum(v) })
          }
        />
        <ReglageChamp
          label="Coût revient / h"
          value={String(compagnon.coutRevient)}
          displayValue={formatPrixHt(compagnon.coutRevient)}
          editing={editing}
          inputMode="numeric"
          onChange={(v) =>
            onChange({ ...compagnon, coutRevient: parseNum(v) })
          }
          last
        />
      </div>
    </div>
  );
}

export function ReglagesPrix() {
  const [catalog, setCatalog] = useState(() => readPrixCatalog());
  const [query, setQuery] = useState("");
  const [articleOpen, setArticleOpen] = useState<{
    article: ArticlePrix;
    isNew: boolean;
  } | null>(null);

  const { scrollRef, scrollProgress } = useReglagesScroll();
  const { editing, draft, setDraft, startEdit, cancelEdit, endEdit } =
    useReglagesEditDraft(catalog);

  const patchTaux = (partial: Partial<PrixCatalog["taux"]>) => {
    setDraft({
      ...draft,
      taux: { ...draft.taux, ...partial },
    });
  };

  const save = () => {
    const saved = applyPrixCatalog(draft);
    setCatalog(saved);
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

  const openNewArticle = () => {
    setArticleOpen({
      isNew: true,
      article: {
        id: newArticleId(),
        nom: "",
        categorie: "materiaux",
        unite: "u",
        prixAchatHt: 0,
        coefficient: 1.3,
        prixVenteHt: 0,
        tva: 20,
      },
    });
  };

  const saveArticle = (article: ArticlePrix) => {
    const exists = draft.articles.some((a) => a.id === article.id);
    const articles = exists
      ? draft.articles.map((a) => (a.id === article.id ? article : a))
      : [...draft.articles, article];
    const nextDraft = { ...draft, articles };
    setDraft(nextDraft);
    const saved = applyPrixCatalog(nextDraft);
    setCatalog(saved);
    setArticleOpen(null);
  };

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesSubNav
        title="Prix"
        scrollProgress={scrollProgress}
        editing={editing}
        onEdit={startEdit}
        onCancel={cancelEdit}
        onSave={save}
      />
      <div ref={scrollRef} style={SCROLL}>
        <ReglagesLargeTitle opacity={Math.max(0, 1 - scrollProgress)}>
          Prix et taux horaires
        </ReglagesLargeTitle>

        <p style={SECTION_TITLE}>Taux horaires</p>
        <section style={CARD}>
          <ReglageChamp
            label="Taux horaire vente"
            value={String(draft.taux.tauxHoraireVente)}
            displayValue={formatPrixHt(draft.taux.tauxHoraireVente)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ tauxHoraireVente: parseNum(v) })
            }
          />
          <ReglageChamp
            label="Coût horaire revient"
            value={String(draft.taux.coutHoraireRevient)}
            displayValue={formatPrixHt(draft.taux.coutHoraireRevient)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ coutHoraireRevient: parseNum(v) })
            }
          />
          <ReglageChamp
            label="Frais déplacement"
            value={String(draft.taux.fraisDeplacementForfait)}
            displayValue={formatPrixHt(draft.taux.fraisDeplacementForfait)}
            editing={editing}
            inputMode="numeric"
            onChange={(v) =>
              patchTaux({ fraisDeplacementForfait: parseNum(v) })
            }
            last={!editing && draft.taux.compagnons.length === 0}
          />
        </section>

        {draft.taux.compagnons.length > 0 || editing ? (
          <>
            <p style={SECTION_TITLE}>Compagnons</p>
            <section style={CARD}>
              {draft.taux.compagnons.map((c, i) => (
                <CompagnonRow
                  key={c.id}
                  compagnon={c}
                  editing={editing}
                  onChange={(next) => {
                    const compagnons = [...draft.taux.compagnons];
                    compagnons[i] = next;
                    patchTaux({ compagnons });
                  }}
                  onDelete={() => {
                    patchTaux({
                      compagnons: draft.taux.compagnons.filter(
                        (x) => x.id !== c.id,
                      ),
                    });
                  }}
                />
              ))}
              {editing ? (
                <button
                  type="button"
                  onClick={() =>
                    patchTaux({
                      compagnons: [
                        ...draft.taux.compagnons,
                        {
                          id: newCompagnonId(),
                          nom: "Nouveau compagnon",
                          tauxVente: draft.taux.tauxHoraireVente,
                          coutRevient: draft.taux.coutHoraireRevient,
                        },
                      ],
                    })
                  }
                  style={{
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
                  Ajouter un compagnon
                </button>
              ) : null}
            </section>
          </>
        ) : null}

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
                    setArticleOpen({ article, isNew: false })
                  }
                  style={{
                    position: "relative",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    width: "100%",
                    minHeight: 44,
                    margin: 0,
                    padding: "10px 16px",
                    border: "none",
                    background: "transparent",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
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
                    {article.nom}
                  </span>
                  <span
                    style={{
                      flexShrink: 0,
                      fontSize: 15,
                      color: "#000",
                    }}
                  >
                    {formatPrixLigne(article.prixVenteHt, article.unite)}
                  </span>
                  <span
                    style={{
                      flexShrink: 0,
                      fontSize: 13,
                      color: "rgba(60,60,67,0.6)",
                      minWidth: 44,
                      textAlign: "right",
                    }}
                  >
                    {margePercent(article.prixAchatHt, article.prixVenteHt)} %
                  </span>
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

      {articleOpen
        ? createPortal(
            <PushPage
              open
              onClose={() => setArticleOpen(null)}
              title=""
              transparentHeader
            >
              <ArticleFiche
                key={articleOpen.article.id}
                initial={articleOpen.article}
                isNew={articleOpen.isNew}
                onSave={saveArticle}
                onClose={() => setArticleOpen(null)}
              />
            </PushPage>,
            document.body,
          )
        : null}
    </div>
  );
}

export default ReglagesPrix;