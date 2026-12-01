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

export type ArticlePrix = {
  id: string;
  nom: string;
  categorie: ArticleCategorie;
  unite: ArticleUnite;
  prixAchatHt: number;
  coefficient: number;
  prixVenteHt: number;
  tva: ArticleTva;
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
  return Math.round(((prixVenteHt - achatHt) / prixVenteHt) * 1000) / 10;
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
      nom: "Pose prises RJ45 encastrées",
      categorie: "ouvrages",
      unite: "u",
      prixAchatHt: 18,
      coefficient: 1.45,
      prixVenteHt: 26.1,
      tva: 10,
    },
    {
      id: "p-006",
      nom: "Réfection plancher chauffant",
      categorie: "ouvrages",
      unite: "m²",
      prixAchatHt: 42,
      coefficient: 1.35,
      prixVenteHt: 56.7,
      tva: 10,
    },
  ],
};

function clonePrixCatalog(base: PrixCatalog): PrixCatalog {
  return {
    taux: {
      ...base.taux,
      compagnons: base.taux.compagnons.map((c) => ({ ...c })),
    },
    articles: base.articles.map((a) => ({ ...a })),
  };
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
      base.articles = (o.articles as ArticlePrix[]).map((a) => ({ ...a }));
    }
    for (const article of base.articles) {
      if (article.coefficient <= 0) article.coefficient = 1.3;
      article.prixVenteHt = venteFromAchatCoefficient(
        article.prixAchatHt,
        article.coefficient,
      );
    }
    return base;
  } catch {
    return null;
  }
}

export function readPrixCatalog(): PrixCatalog {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PRIX);
    if (!raw) return clonePrixCatalog(DEFAULT_PRIX_CATALOG);
    const parsed: unknown = JSON.parse(raw);
    return migratePrix(parsed) ?? clonePrixCatalog(DEFAULT_PRIX_CATALOG);
  } catch {
    return clonePrixCatalog(DEFAULT_PRIX_CATALOG);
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
  savePrixCatalog(cloned);
  return cloned;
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