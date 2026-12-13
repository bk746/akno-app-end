import { setCO } from "../lib/devisDoc";
import { getAuthUser, supabase } from "../lib/supabase";
import { createSyncedSaver, withArtisanWriteLock } from "../lib/syncedSave";
import { numberFormatter } from "../lib/intlCache";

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
  return numberFormatter("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatPrixLigne(venteHt: number, unite: ArticleUnite): string {
  return `${formatPrixHt(venteHt)} / ${UNIT_LABEL[unite]}`;
}

/* AD-51 · plus de catalogue de démonstration (compagnons fictifs, articles d'électricien) :
   le catalogue part vide et vit dans artisans.tarifs.catalogue. */
export const DEFAULT_PRIX_CATALOG: PrixCatalog = {
  taux: {
    tauxHoraireVente: 0,
    coutHoraireRevient: 0,
    fraisDeplacementForfait: 0,
    compagnons: [],
  },
  articles: [],
};

/** Anciennes entrées de démo encore présentes dans le stockage local : retirées à la lecture. */
const DEMO_COMPAGNONS = new Set(["c-01|Lucas Martin", "c-02|Amina Benali"]);
const DEMO_ARTICLES = new Set([
  "p-001|Heure électricien qualifié",
  "p-002|Déplacement atelier → chantier",
  "p-003|Câble U-1000 R2V 3G2,5",
  "p-004|Tableau 2 rangées + différentiel",
  "p-005|Pose prise électrique",
  "p-006|Pose carrelage m²",
]);
export function stripDemoPrix(catalog: PrixCatalog): PrixCatalog {
  return {
    taux: {
      ...catalog.taux,
      compagnons: catalog.taux.compagnons.filter((c) => !DEMO_COMPAGNONS.has(`${c.id}|${c.nom}`)),
    },
    articles: catalog.articles.filter((a) => !DEMO_ARTICLES.has(`${a.id}|${a.nom}`)),
  };
}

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
    const cleaned = stripDemoPrix(base);
    base.taux = cleaned.taux;
    base.articles = cleaned.articles;
    for (const article of base.articles) {
      if (isOuvrageCompose(article)) continue;
      if (article.coefficient <= 0) article.coefficient = 1.3;
      // Ligne ajoutée depuis un devis (prix de vente saisi, pas de prix d'achat) : on garde le prix de vente.
      if (!(article.prixAchatHt > 0)) continue;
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
  schedulePrixCatalogServerSave(cloned);
  return cloned;
}

/* ── AD-51 · catalogue ↔ artisans.tarifs ── */

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);

/** tarifs fusionnés : catalogue complet + taux horaire / déplacement lus par la réceptionniste et l'IA devis. */
export function tarifsWithCatalogue(prevTarifs: unknown, catalog: PrixCatalog): Json {
  const next: Json = { ...(isObj(prevTarifs) ? prevTarifs : {}) };
  next.catalogue = { taux: catalog.taux, articles: catalog.articles };
  if (catalog.taux.tauxHoraireVente > 0) next.tauxHoraire = catalog.taux.tauxHoraireVente;
  if (catalog.taux.fraisDeplacementForfait > 0) next.deplacement = catalog.taux.fraisDeplacementForfait;
  return next;
}

/** Catalogue lu dans artisans.tarifs (null si jamais enregistré en base). */
export function prixCatalogFromTarifs(tarifs: unknown): PrixCatalog | null {
  const cat = isObj(tarifs) ? tarifs.catalogue : null;
  if (!isObj(cat)) return null;
  return migratePrix(cat);
}

/* AD-97 · écriture fiable du catalogue (arrière-plan, échec réseau, app fermée : voir lib/syncedSave). */
const prixSaver = createSyncedSaver<PrixCatalog>({
  id: "prix-catalog",
  save: (catalog) => savePrixCatalogToArtisans(catalog),
  errorText: "Catalogue pas encore enregistré. Nouvel essai automatique.",
  delayMs: 500,
});

/** Une modification du catalogue attend d'être écrite en base. */
export function prixCatalogSaveBusy(): boolean {
  return prixSaver.busy();
}

/** La base fait foi : remplace la copie locale si un catalogue y est enregistré
    (sauf si une modification locale attend encore d'être écrite). */
export function hydratePrixCatalogFromTarifs(tarifs: unknown, uid?: string): PrixCatalog | null {
  if (prixSaver.busy()) return null;
  const backup = prixSaver.readBackup(uid);
  if (backup) {
    const restored = migratePrix(backup);
    if (restored) {
      savePrixCatalog(restored);
      prixSaver.schedule(restored, { immediate: true });
      return restored;
    }
  }
  const cat = prixCatalogFromTarifs(tarifs);
  if (cat) savePrixCatalog(cat);
  return cat;
}

function schedulePrixCatalogServerSave(catalog: PrixCatalog) {
  prixSaver.schedule(catalog);
}

/** Enregistre le catalogue dans artisans.tarifs (lecture-fusion-écriture). Renvoie un message d'erreur ou null. */
export async function savePrixCatalogToArtisans(catalog: PrixCatalog): Promise<string | null> {
  const user = await getAuthUser();
  if (!user) return "Session expirée. Reconnecte-toi.";
  return withArtisanWriteLock(async () => {
    const { data, error: readErr } = await supabase.from("artisans").select("tarifs").eq("id", user.id).maybeSingle();
    if (readErr) return "Catalogue non enregistré, réessaie.";
    const tarifs = tarifsWithCatalogue((data as { tarifs?: unknown } | null)?.tarifs, catalog);
    const { error } = await supabase.from("artisans").update({ tarifs }).eq("id", user.id);
    if (error) return "Catalogue non enregistré, réessaie.";
    setCO({ tarifs });
    return null;
  });
}

/** Recharge le catalogue depuis la base (ouverture de Réglages › Prix). */
export async function loadPrixCatalogFromArtisans(): Promise<PrixCatalog | null> {
  const user = await getAuthUser();
  if (!user) return null;
  if (prixSaver.busy()) return null;
  const { data, error } = await supabase.from("artisans").select("tarifs").eq("id", user.id).maybeSingle();
  if (error || !data) return null;
  return hydratePrixCatalogFromTarifs((data as { tarifs?: unknown }).tarifs, user.id);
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