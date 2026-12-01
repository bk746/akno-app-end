import { useMemo, useState, type MouseEvent } from "react";
import { ChevronRight, Search } from "lucide-react";
import { ModalSheet } from "../ModalSheet/ModalSheet";
import { ContactsList } from "../ContactsList/ContactsList";
import {
  addDevisDraft,
  formatDevisAmountTtc,
  type DevisDraftLineInput,
} from "../../store/devis";
import {
  addFactureDraft,
  formatFactureAmountTtc,
  type FactureDocKind,
  type FactureDraftLineInput,
} from "../../store/factures";
import { DEMO_CHANTIERS, type Chantier } from "../../store/chantiers";
import {
  CATEGORIE_LABEL,
  CATEGORIE_ORDER,
  formatPrixHt,
  readPrixCatalog,
  UNIT_LABEL,
  type ArticlePrix,
  type ArticleTva,
} from "../../store/prix";

const CHANTIER_STORAGE = "akno-chantiers";

const FACTURE_KIND_OPTIONS: { id: FactureDocKind; label: string }[] = [
  { id: "acompte", label: "Acompte" },
  { id: "situation", label: "Situation" },
  { id: "solde", label: "Solde" },
  { id: "simple", label: "Facture simple" },
];

type DocType = "devis" | "facture";

type LocalLine = {
  id: string;
  articleId: string;
  designation: string;
  quantity: number;
  unitPriceHt: number;
  tva: ArticleTva;
  unite: ArticlePrix["unite"];
};

export type NouveauDocProps = {
  type: DocType;
  onClose: () => void;
  onCreated?: (id: string) => void;
};

function lineTotalTtc(line: LocalLine): number {
  const ht = line.quantity * line.unitPriceHt;
  return ht * (1 + line.tva / 100);
}

function formatQty(q: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(q);
}

function defaultDueIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString().slice(0, 10);
}

function readChantiersForPicker(): Chantier[] {
  try {
    const raw = localStorage.getItem(CHANTIER_STORAGE);
    if (raw) {
      const parsed = JSON.parse(raw) as Chantier[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    /* démo */
  }
  return [...DEMO_CHANTIERS];
}

const STYLES = `
/* Feuille principale uniquement (pas les ModalSheet imbriquées contact / prix). */
.modal-sheet:has(> .modal-sheet-content > .nouveau-doc) .modal-sheet-close {
  display: none !important;
  pointer-events: none;
}

.nouveau-doc {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 100%;
  height: 100%;
  color: #000;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__nav {
  position: absolute;
  top: -44px;
  right: 8px;
  left: 8px;
  z-index: 3;
  display: flex;
  align-items: center;
  height: 44px;
  pointer-events: none;
}

.nouveau-doc__nav-btn {
  margin: 0;
  padding: 0 8px;
  border: none;
  background: transparent;
  font-size: 17px;
  font-weight: 400;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
  -webkit-tap-highlight-color: transparent;
}

.nouveau-doc__nav-btn--cancel {
  min-width: 76px;
  text-align: left;
  color: #007aff;
}

.nouveau-doc__nav-title {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0 4px;
  text-align: center;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.nouveau-doc__nav-btn--create {
  min-width: 76px;
  text-align: right;
  font-weight: 600;
  color: #007aff;
}

.nouveau-doc__nav-btn--create:disabled {
  color: #c7c7cc;
  cursor: default;
}

.nouveau-doc__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 20px 16px 24px;
  background: #f2f2f7;
}

.nouveau-doc__section-label {
  margin: 0 0 8px 12px;
  font-size: 13px;
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.02em;
  color: #6c6c70;
}

.nouveau-doc__card {
  margin-bottom: 20px;
  border-radius: 12px;
  background: #fff;
  overflow: hidden;
}

.nouveau-doc__row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 11px 16px;
  border: none;
  background: #fff;
  text-align: left;
  font: inherit;
  color: #000;
  cursor: pointer;
  box-sizing: border-box;
}

.nouveau-doc__row:active {
  background: rgba(60, 60, 67, 0.08);
}

.nouveau-doc__row-label {
  flex: 1;
  min-width: 0;
  font-size: 17px;
}

.nouveau-doc__row-value {
  flex: none;
  max-width: 55%;
  font-size: 17px;
  color: rgba(60, 60, 67, 0.6);
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nouveau-doc__row-value--set {
  color: #000;
}

.nouveau-doc__row-chevron {
  flex: none;
  color: rgba(60, 60, 67, 0.3);
}

.nouveau-doc__sep {
  height: 0.5px;
  margin-left: 16px;
  background: rgba(60, 60, 67, 0.18);
}

.nouveau-doc__add-line {
  display: block;
  width: 100%;
  margin: 0;
  padding: 12px 16px;
  border: none;
  background: #fff;
  text-align: left;
  font-size: 17px;
  font-weight: 400;
  color: #007aff;
  cursor: pointer;
}

.nouveau-doc__line {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 16px;
}

.nouveau-doc__line-main {
  flex: 1;
  min-width: 0;
}

.nouveau-doc__line-name {
  display: block;
  font-size: 17px;
  line-height: 1.25;
}

.nouveau-doc__line-meta {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  color: rgba(60, 60, 67, 0.6);
}

.nouveau-doc__line-total {
  flex: none;
  font-size: 17px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.nouveau-doc__qty {
  width: 52px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 15px;
  text-align: center;
  color: #007aff;
}

.nouveau-doc__totals {
  padding: 12px 16px;
}

.nouveau-doc__total-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 0;
  font-size: 17px;
}

.nouveau-doc__total-row--ttc {
  font-weight: 600;
}

.nouveau-doc__total-row span:last-child {
  font-variant-numeric: tabular-nums;
}

.nouveau-doc__field-input {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 17px;
  text-align: right;
  color: #000;
}

.nouveau-doc__check {
  font-size: 17px;
  color: #007aff;
  font-weight: 600;
}

.nouveau-doc-prix {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  background: #f2f2f7;
}

.nouveau-doc-prix__search {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 12px 16px;
  padding: 8px 12px;
  border-radius: 10px;
  background: rgba(118, 118, 128, 0.12);
}

.nouveau-doc-prix__search input {
  flex: 1;
  border: none;
  background: transparent;
  font-size: 17px;
  outline: none;
}

.nouveau-doc-prix__scroll {
  flex: 1;
  overflow-y: auto;
  padding: 0 16px 24px;
}

.nouveau-doc-prix__group-title {
  margin: 16px 0 8px 12px;
  font-size: 13px;
  text-transform: uppercase;
  color: #6c6c70;
}

.nouveau-doc-prix__row {
  display: block;
  width: 100%;
  margin-bottom: 0;
  padding: 12px 16px;
  border: none;
  border-radius: 12px;
  background: #fff;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.nouveau-doc-prix__sub {
  display: block;
  margin-top: 2px;
  font-size: 15px;
  color: rgba(60, 60, 67, 0.6);
}
`;

function PrixPicker({
  onPick,
  onClose,
}: {
  onPick: (article: ArticlePrix) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const catalog = useMemo(() => readPrixCatalog(), []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return catalog.articles;
    return catalog.articles.filter((a) => a.nom.toLowerCase().includes(q));
  }, [catalog.articles, query]);

  const byCategory = useMemo(() => {
    const map = new Map<string, ArticlePrix[]>();
    for (const a of filtered) {
      const list = map.get(a.categorie) ?? [];
      list.push(a);
      map.set(a.categorie, list);
    }
    return CATEGORIE_ORDER.map((cat) => ({
      cat,
      items: map.get(cat) ?? [],
    })).filter((g) => g.items.length > 0);
  }, [filtered]);

  return (
    <div className="nouveau-doc-prix">
      <div className="nouveau-doc-prix__search">
        <Search size={18} strokeWidth={2.2} aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher dans la bibliothèque"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      <div className="nouveau-doc-prix__scroll">
        {byCategory.map(({ cat, items }) => (
          <section key={cat}>
            <h3 className="nouveau-doc-prix__group-title">
              {CATEGORIE_LABEL[cat as keyof typeof CATEGORIE_LABEL]}
            </h3>
          {items.map((article) => (
            <button
              key={article.id}
              type="button"
              className="nouveau-doc-prix__row"
              onClick={() => {
                onPick(article);
                onClose();
              }}
            >
              <span>{article.nom}</span>
              <span className="nouveau-doc-prix__sub">
                {formatPrixHt(article.prixVenteHt)}/{UNIT_LABEL[article.unite]} ·
                TVA {article.tva} %
              </span>
            </button>
          ))}
        </section>
      ))}
      </div>
    </div>
  );
}

function ChantierPicker({
  onPick,
}: {
  onPick: (label: string) => void;
  onClose: () => void;
}) {
  const chantiers = useMemo(() => readChantiersForPicker(), []);
  return (
    <div className="nouveau-doc-prix">
      <div className="nouveau-doc-prix__scroll">
        {chantiers.map((c) => (
          <button
            key={c.id}
            type="button"
            className="nouveau-doc-prix__row"
            style={{ marginBottom: 8 }}
            onClick={() => onPick(c.title)}
          >
            <span>{c.title}</span>
            <span className="nouveau-doc-prix__sub">{c.client}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function FactureTypePicker({
  value,
  onPick,
}: {
  value: FactureDocKind;
  onPick: (kind: FactureDocKind) => void;
}) {
  return (
    <div className="nouveau-doc-prix">
      <div className="nouveau-doc-prix__scroll">
        {FACTURE_KIND_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="nouveau-doc__row"
            style={{ borderRadius: 12, marginBottom: 8 }}
            onClick={() => onPick(opt.id)}
          >
            <span className="nouveau-doc__row-label">{opt.label}</span>
            {value === opt.id ? (
              <span className="nouveau-doc__check" aria-hidden>
                ✓
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

export function NouveauDoc({ type, onClose, onCreated }: NouveauDocProps) {
  const title = type === "devis" ? "Nouveau devis" : "Nouvelle facture";

  const [clientName, setClientName] = useState<string | null>(null);
  const [chantierName, setChantierName] = useState<string | null>(null);
  const [lines, setLines] = useState<LocalLine[]>([]);
  const [factureKind, setFactureKind] = useState<FactureDocKind>("acompte");
  const [dueIso, setDueIso] = useState(defaultDueIso);

  const [contactsOpen, setContactsOpen] = useState(false);
  const [prixOpen, setPrixOpen] = useState(false);
  const [chantierOpen, setChantierOpen] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);

  const totals = useMemo(() => {
    const ttc = lines.reduce((acc, l) => acc + lineTotalTtc(l), 0);
    const ht = lines.reduce((acc, l) => acc + l.quantity * l.unitPriceHt, 0);
    const tva = ttc - ht;
    return { ht, tva, ttc };
  }, [lines]);

  const canCreate = clientName != null && clientName.length > 0 && lines.length > 0;

  const factureTypeLabel =
    FACTURE_KIND_OPTIONS.find((o) => o.id === factureKind)?.label ?? "Acompte";

  const addArticle = (article: ArticlePrix) => {
    setLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${article.id}`,
        articleId: article.id,
        designation: article.nom,
        quantity: 1,
        unitPriceHt: article.prixVenteHt,
        tva: article.tva,
        unite: article.unite,
      },
    ]);
  };

  const toDraftLines = (): DevisDraftLineInput[] =>
    lines.map((l) => ({
      designation: l.designation,
      quantity: l.quantity,
      unitPriceHt: l.unitPriceHt,
      tvaRate: l.tva,
    }));

  const handleCreate = () => {
    if (!canCreate || !clientName) return;
    const draftLines = toDraftLines();
    if (type === "devis") {
      const id = addDevisDraft({
        clientName,
        chantierName,
        lines: draftLines,
      });
      onCreated?.(id);
    } else {
      const id = addFactureDraft({
        clientName,
        chantierName,
        docKind: factureKind,
        dueAt: dueIso,
        lines: draftLines as FactureDraftLineInput[],
      });
      onCreated?.(id);
    }
    onClose();
  };

  const formatMoney = (n: number) =>
    type === "devis" ? formatDevisAmountTtc(n) : formatFactureAmountTtc(n);

  return (
  <>
    <style>{STYLES}</style>
    <div className="nouveau-doc">
      <header className="nouveau-doc__nav" aria-label={title}>
        <button
          type="button"
          className="nouveau-doc__nav-btn nouveau-doc__nav-btn--cancel"
          onClick={onClose}
        >
          Annuler
        </button>
        <h1 className="nouveau-doc__nav-title">{title}</h1>
        <button
          type="button"
          className="nouveau-doc__nav-btn nouveau-doc__nav-btn--create"
          disabled={!canCreate}
          onClick={handleCreate}
        >
          Créer
        </button>
      </header>

      <div className="nouveau-doc__scroll">
        <p className="nouveau-doc__section-label">Client</p>
        <div className="nouveau-doc__card">
          <button
            type="button"
            className="nouveau-doc__row"
            onClick={() => setContactsOpen(true)}
          >
            <span className="nouveau-doc__row-label">Choisir un client</span>
            {clientName ? (
              <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                {clientName}
              </span>
            ) : null}
            <ChevronRight size={20} strokeWidth={2.2} className="nouveau-doc__row-chevron" />
          </button>
        </div>

        <p className="nouveau-doc__section-label">Chantier</p>
        <div className="nouveau-doc__card">
          <button
            type="button"
            className="nouveau-doc__row"
            onClick={() => setChantierOpen(true)}
          >
            <span className="nouveau-doc__row-label">Lier un chantier</span>
            <span
              className={`nouveau-doc__row-value${chantierName ? " nouveau-doc__row-value--set" : ""}`}
            >
              {chantierName ?? "Optionnel"}
            </span>
            <ChevronRight size={20} strokeWidth={2.2} className="nouveau-doc__row-chevron" />
          </button>
        </div>

        {type === "facture" ? (
          <>
            <p className="nouveau-doc__section-label">Facturation</p>
            <div className="nouveau-doc__card">
              <button
                type="button"
                className="nouveau-doc__row"
                onClick={() => setTypeOpen(true)}
              >
                <span className="nouveau-doc__row-label">Type</span>
                <span className="nouveau-doc__row-value nouveau-doc__row-value--set">
                  {factureTypeLabel}
                </span>
                <ChevronRight size={20} strokeWidth={2.2} className="nouveau-doc__row-chevron" />
              </button>
              <div className="nouveau-doc__sep" />
              <label className="nouveau-doc__row">
                <span className="nouveau-doc__row-label">Échéance</span>
                <input
                  type="date"
                  className="nouveau-doc__field-input"
                  value={dueIso}
                  onChange={(e) => setDueIso(e.target.value)}
                />
              </label>
            </div>
          </>
        ) : null}

        <p className="nouveau-doc__section-label">Lignes</p>
        <div className="nouveau-doc__card">
          <button
            type="button"
            className="nouveau-doc__add-line"
            onClick={() => setPrixOpen(true)}
          >
            Ajouter une ligne
          </button>
          {lines.map((line, index) => (
            <div key={line.id}>
              {index > 0 ? <div className="nouveau-doc__sep" /> : null}
              <div className="nouveau-doc__line">
                <div className="nouveau-doc__line-main">
                  <span className="nouveau-doc__line-name">{line.designation}</span>
                  <span className="nouveau-doc__line-meta">
                    <input
                      type="number"
                      className="nouveau-doc__qty"
                      min={0.01}
                      step={0.01}
                      value={line.quantity}
                      onChange={(e) => {
                        const q = Number.parseFloat(e.target.value);
                        if (!Number.isFinite(q) || q <= 0) return;
                        setLines((prev) =>
                          prev.map((l) =>
                            l.id === line.id ? { ...l, quantity: q } : l,
                          ),
                        );
                      }}
                      aria-label="Quantité"
                    />{" "}
                    × {formatPrixHt(line.unitPriceHt)}/{UNIT_LABEL[line.unite]}
                  </span>
                </div>
                <span className="nouveau-doc__line-total">
                  {formatMoney(Math.round(lineTotalTtc(line)))}
                </span>
              </div>
            </div>
          ))}
        </div>

        <p className="nouveau-doc__section-label">Totaux</p>
        <div className="nouveau-doc__card">
          <div className="nouveau-doc__totals">
            <div className="nouveau-doc__total-row">
              <span>Total HT</span>
              <span>{formatMoney(Math.round(totals.ht))}</span>
            </div>
            <div className="nouveau-doc__total-row">
              <span>TVA</span>
              <span>{formatMoney(Math.round(totals.tva))}</span>
            </div>
            <div className="nouveau-doc__total-row nouveau-doc__total-row--ttc">
              <span>Total TTC</span>
              <span>{formatMoney(Math.round(totals.ttc))}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <ModalSheet
      open={contactsOpen}
      onClose={() => setContactsOpen(false)}
      title="Contacts"
      blurHeader
    >
      {contactsOpen ? (
        <ContactsListSelectMode
          onSelect={(name) => {
            setClientName(name);
            setContactsOpen(false);
          }}
        />
      ) : null}
    </ModalSheet>

    <ModalSheet
      open={prixOpen}
      onClose={() => setPrixOpen(false)}
      title="Bibliothèque de prix"
      headerBackground="#F2F2F7"
    >
      {prixOpen ? (
        <PrixPicker
          onClose={() => setPrixOpen(false)}
          onPick={addArticle}
        />
      ) : null}
    </ModalSheet>

    <ModalSheet
      open={chantierOpen}
      onClose={() => setChantierOpen(false)}
      title="Chantiers"
      headerBackground="#F2F2F7"
    >
      {chantierOpen ? (
        <ChantierPicker
          onClose={() => setChantierOpen(false)}
          onPick={(label) => {
            setChantierName(label);
            setChantierOpen(false);
          }}
        />
      ) : null}
    </ModalSheet>

    <ModalSheet
      open={typeOpen}
      onClose={() => setTypeOpen(false)}
      title="Type de facture"
      headerBackground="#F2F2F7"
    >
      {typeOpen ? (
        <FactureTypePicker
          value={factureKind}
          onPick={(kind) => {
            setFactureKind(kind);
            setTypeOpen(false);
          }}
        />
      ) : null}
    </ModalSheet>
  </>
  );
}

/**
 * ContactsList n’expose pas de callback de sélection : on intercepte les taps
 * sur la liste existante pour choisir un client sans modifier ContactsList.
 */
function ContactsListSelectMode({ onSelect }: { onSelect: (name: string) => void }) {
  const handleCapture = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLButtonElement>(".contacts-list__row");
    if (!row) return;
    const nameEl = row.querySelector(".contacts-list__name");
    const name = nameEl?.textContent?.trim();
    if (!name) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect(name);
  };

  return (
    <div onClickCapture={handleCapture}>
      <ContactsList />
    </div>
  );
}

export default NouveauDoc;