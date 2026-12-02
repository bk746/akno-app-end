export type ArticleCategorie = "main_oeuvre" | "materiaux" | "ouvrages";

export type ArticleUnite = "h" | "m²" | "ml" | "u" | "forfait";

export type ArticleTva = 20 | 10 | 5.5;

export type Compagnon = {
  id: string;
  nom: string;
  tauxVente: number;
  coutRevient: number;
};

export type TauxHoraires = {
  tauxHoraireVente: number;
  coutHoraireRevient: number;
  fraisDeplacementForfait: number;
  compagnons: Compagnon[];
};

export type OuvrageComposant = {
  id: string;
  articleId: string;
  quantite: number;
};

export type ArticlePrix = {
  id: string;
  nom: string;
  categorie: ArticleCategorie;
  unite: ArticleUnite;
  prixAchatHt: number;
  coefficient: number;
  prixVenteHt: number;
  tva: ArticleTva;
  composants?: OuvrageComposant[];
};

export type PrixCatalog = {
  taux: TauxHoraires;
  articles: ArticlePrix[];
};

export const CATEGORIE_LABEL: Record<ArticleCategorie, string> = {
  main_oeuvre: "Main d'œuvre",
  materiaux: "Matériaux",
  ouvrages: "Ouvrages",
};

export const CATEGORIE_ORDER: ArticleCategorie[] = [
  "main_oeuvre",
  "materiaux",
  "ouvrages",
];

export const UNIT_LABEL: Record<ArticleUnite, string> = {
  h: "h",
  "m²": "m²",
  ml: "ml",
  u: "u",
  forfait: "forfait",
};

export const STORAGE_KEY_PRIX = "akno.prixCatalog.v1";

export function venteFromAchatCoefficient(
  achatHt: number,
  coefficient: number,
): number {
  return Math.round(achatHt * coefficient * 100) / 100;
}

export function coefficientFromAchatVente(
  achatHt: number,
  prixVenteHt: number,
): number {
  if (achatHt <= 0) return 1;
  return Math.round((prixVenteHt / achatHt) * 100) / 100;
}

export function margePercent(achatHt: number, prixVenteHt: number): number {
  if (prixVenteHt <= 0) return 0;
  return Math.round(((prixVenteHt - achatHt) / prixVenteHt) * 100);
}

export function margeEuro(achatHt: number, prixVenteHt: number): number {
  return Math.round((prixVenteHt - achatHt) * 100) / 100;
}

export function formatMargePercent(achatHt: number, prixVenteHt: number): string {
  return `${margePercent(achatHt, prixVenteHt)} %`;
}

export function isOuvrageCompose(article: ArticlePrix): boolean {
  return (
    article.categorie === "ouvrages" &&
    Array.isArray(article.composants) &&
    article.composants.length > 0
  );
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeOuvrageTotals(
  ouvrage: ArticlePrix,
  articlesById: Map<string, ArticlePrix>,
): Pick<ArticlePrix, "prixAchatHt" | "prixVenteHt" | "coefficient"> {
  if (!ouvrage.composants?.length) {
    return {
      prixAchatHt: ouvrage.prixAchatHt,
      prixVenteHt: ouvrage.prixVenteHt,
      coefficient: ouvrage.coefficient,
    };
  }
  let prixAchatHt = 0;
  let prixVenteHt = 0;
  for (const line of ouvrage.composants) {
    const ref = articlesById.get(line.articleId);
    if (!ref) continue;
    prixAchatHt += ref.prixAchatHt * line.quantite;
    prixVenteHt += ref.prixVenteHt * line.quantite;
  }
  prixAchatHt = roundMoney(prixAchatHt);
  prixVenteHt = roundMoney(prixVenteHt);
  return {
    prixAchatHt,
    prixVenteHt,
    coefficient: coefficientFromAchatVente(prixAchatHt, prixVenteHt),
  };
}

export function syncOuvragesInCatalog(catalog: PrixCatalog): PrixCatalog {
  const byId = new Map(catalog.articles.map((a) => [a.id, a]));
  for (const article of catalog.articles) {
    if (!isOuvrageCompose(article)) continue;
    Object.assign(article, computeOuvrageTotals(article, byId));
  }
  return catalog;
}

export function formatPrixHt(amount: number): string {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPrixLigne(venteHt: number, unite: ArticleUnite): string {
  return `${formatPrixHt(venteHt)} / ${UNIT_LABEL[unite]}`;
}

const DEFAULT_COMPAGNONS: Compagnon[] = [
  {
    id: "c-01",
    nom: "Lucas Martin",
    tauxVente: 48,
    coutRevient: 28,
  },
  {
    id: "c-02",
    nom: "Amina Benali",
    tauxVente: 42,
    coutRevient: 24,
  },
];

export const DEFAULT_PRIX_CATALOG: PrixCatalog = {
  taux: {
    tauxHoraireVente: 52,
    coutHoraireRevient: 30,
    fraisDeplacementForfait: 35,
    compagnons: DEFAULT_COMPAGNONS,
  },
  articles: [
    {
      id: "p-001",
      nom: "Heure électricien qualifié",
      categorie: "main_oeuvre",
      unite: "h",
      prixAchatHt: 30,
      coefficient: 1.3,
      prixVenteHt: 39,
      tva: 10,
    },
    {
      id: "p-002",
      nom: "Déplacement atelier → chantier",
      categorie: "main_oeuvre",
      unite: "forfait",
      prixAchatHt: 20,
      coefficient: 1.3,
      prixVenteHt: 26,
      tva: 10,
    },
    {
      id: "p-003",
      nom: "Câble U-1000 R2V 3G2,5",
      categorie: "materiaux",
      unite: "ml",
      prixAchatHt: 1.2,
      coefficient: 1.35,
      prixVenteHt: 1.62,
      tva: 20,
    },
    {
      id: "p-004",
      nom: "Tableau 2 rangées + différentiel",
      categorie: "materiaux",
      unite: "u",
      prixAchatHt: 185,
      coefficient: 1.3,
      prixVenteHt: 240.5,
      tva: 20,
    },
    {
      id: "p-005",
      nom: "Pose prise électrique",
      categorie: "ouvrages",
      unite: "u",
      prixAchatHt: 0,
      coefficient: 1,
      prixVenteHt: 0,
      tva: 10,
      composants: [
        { id: "oc-01", articleId: "p-001", quantite: 0.5 },
        { id: "oc-02", articleId: "p-003", quantite: 4 },
      ],
    },
    {
      id: "p-006",
      nom: "Pose carrelage m²",
      categorie: "ouvrages",
      unite: "m²",
      prixAchatHt: 0,
      coefficient: 1,
      prixVenteHt: 0,
      tva: 10,
      composants: [
        { id: "oc-03", articleId: "p-001", quantite: 0.85 },
        { id: "oc-04", articleId: "p-003", quantite: 0.5 },
      ],
    },
  ],
};

function clonePrixCatalog(base: PrixCatalog): PrixCatalog {
  return {
    taux: {
      ...base.taux,
      compagnons: base.taux.compagnons.map((c) => ({ ...c })),
    },
    articles: base.articles.map((a) => ({
      ...a,
      composants: a.composants?.map((c) => ({ ...c })),
    })),
  };
}

function mergeDefaultOuvrageComposants(catalog: PrixCatalog): void {
  for (const def of DEFAULT_PRIX_CATALOG.articles) {
    if (!def.composants?.length) continue;
    const idx = catalog.articles.findIndex((a) => a.id === def.id);
    if (idx < 0) continue;
    if (!catalog.articles[idx].composants?.length) {
      catalog.articles[idx].composants = def.composants.map((c) => ({ ...c }));
      if (def.nom) catalog.articles[idx].nom = def.nom;
    }
  }
}

function migratePrix(raw: unknown): PrixCatalog | null {
  if (!raw || typeof raw !== "object") return null;
  const base = clonePrixCatalog(DEFAULT_PRIX_CATALOG);
  try {
    const o = raw as Record<string, unknown>;
    if (o.taux && typeof o.taux === "object") {
      Object.assign(base.taux, o.taux);
      const t = o.taux as TauxHoraires;
      if (Array.isArray(t.compagnons)) {
        base.taux.compagnons = t.compagnons.map((c) => ({ ...c }));
      }
    }
    if (Array.isArray(o.articles)) {
      base.articles = (o.articles as ArticlePrix[]).map((a) => ({
        ...a,
        composants: Array.isArray(a.composants)
          ? a.composants.map((c) => ({ ...c }))
          : undefined,
      }));
    }
    mergeDefaultOuvrageComposants(base);
    for (const article of base.articles) {
      if (isOuvrageCompose(article)) continue;
      if (article.coefficient <= 0) article.coefficient = 1.3;
      article.prixVenteHt = venteFromAchatCoefficient(
        article.prixAchatHt,
        article.coefficient,
      );
    }
    syncOuvragesInCatalog(base);
    return base;
  } catch {
    return null;
  }
}

function defaultCatalogReady(): PrixCatalog {
  const base = clonePrixCatalog(DEFAULT_PRIX_CATALOG);
  syncOuvragesInCatalog(base);
  return base;
}

export function readPrixCatalog(): PrixCatalog {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PRIX);
    if (!raw) return defaultCatalogReady();
    const parsed: unknown = JSON.parse(raw);
    return migratePrix(parsed) ?? defaultCatalogReady();
  } catch {
    return defaultCatalogReady();
  }
}

export function savePrixCatalog(catalog: PrixCatalog): void {
  try {
    localStorage.setItem(STORAGE_KEY_PRIX, JSON.stringify(catalog));
  } catch {
    /* quota */
  }
}

export function applyPrixCatalog(next: PrixCatalog): PrixCatalog {
  const cloned = clonePrixCatalog(next);
  syncOuvragesInCatalog(cloned);
  savePrixCatalog(cloned);
  return cloned;
}

function articleNomKey(nom: string): string {
  return nom.trim().toLowerCase();
}

export function findArticleByNom(
  catalog: PrixCatalog,
  nom: string,
): ArticlePrix | undefined {
  const key = articleNomKey(nom);
  if (!key) return undefined;
  return catalog.articles.find((a) => articleNomKey(a.nom) === key);
}

export function upsertArticleInCatalog(
  catalog: PrixCatalog,
  article: ArticlePrix,
): PrixCatalog {
  const exists = catalog.articles.some((a) => a.id === article.id);
  const articles = exists
    ? catalog.articles.map((a) => (a.id === article.id ? article : a))
    : [...catalog.articles, article];
  return { ...catalog, articles };
}

export type FreeLineCatalogInput = {
  nom: string;
  prixVenteHt: number;
  unite: ArticleUnite;
  tva: ArticleTva | 0;
};

export function tvaRateToArticleTva(rate: ArticleTva | 0): ArticleTva {
  if (rate === 10 || rate === 5.5) return rate;
  return 20;
}

/** Ajoute un article au catalogue sauf si le nom existe déjà (comparaison insensible à la casse). */
export function addFreeLineArticleToCatalog(
  input: FreeLineCatalogInput,
): ArticlePrix | null {
  const nom = input.nom.trim();
  if (!nom) return null;
  const catalog = readPrixCatalog();
  if (findArticleByNom(catalog, nom)) return null;
  const article: ArticlePrix = {
    id: newArticleId(),
    nom,
    categorie: "materiaux",
    unite: input.unite,
    prixAchatHt: 0,
    coefficient: 1,
    prixVenteHt: roundMoney(input.prixVenteHt),
    tva: tvaRateToArticleTva(input.tva),
  };
  applyPrixCatalog(upsertArticleInCatalog(catalog, article));
  return article;
}

export function newComposantId(): string {
  return `oc-${Date.now().toString(36)}`;
}

export function prixHomeSummary(catalog: PrixCatalog): string {
  return `${formatPrixHt(catalog.taux.tauxHoraireVente)}/h · ${catalog.articles.length} articles`;
}

export function newArticleId(): string {
  return `p-${Date.now().toString(36)}`;
}

export function newCompagnonId(): string {
  return `c-${Date.now().toString(36)}`;
}