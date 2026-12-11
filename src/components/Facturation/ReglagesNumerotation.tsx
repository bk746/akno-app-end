import { useEffect, useState } from "react";
import type { FacturationSettings } from "../../store/facturationSettings";
import { nextNumbersForSettings } from "../../lib/numerotation";
import { getAuthUser } from "../../lib/supabase";
import { ReglagesPushNav, useReglagesNav } from "./ReglagesInternalNav";
import {
  CARD,
  FOOTNOTE,
  ReglageChamp,
  ReglagesSwitchStyles,
  SCROLL,
  SECTION_TITLE,
  SHELL,
  SwitchRow,
  useReglagesScroll,
} from "./ReglageChamp";

/* AD-51 · Numérotation en lecture seule : les numéros sont attribués automatiquement, par compte,
   à partir des documents déjà enregistrés. Une facture reçoit son numéro définitif à l'émission
   (suite continue, sans trou, exigée par la loi) : un préfixe ou un numéro modifiable ici n'avait aucun effet. */
export function ReglagesNumerotation({
  settings,
}: {
  settings: FacturationSettings;
  onSettingsChange?: (next: FacturationSettings) => void;
}) {
  const nav = useReglagesNav();
  const { scrollRef } = useReglagesScroll();
  const [numbers, setNumbers] = useState({
    devis: settings.devis.nextNumber,
    facture: settings.factures.nextNumber,
  });

  useEffect(() => {
    let alive = true;
    void getAuthUser()
      .then((user) => nextNumbersForSettings(user?.id ?? null))
      .then((next) => {
        if (alive) setNumbers(next);
      })
      .catch(() => {
        /* on garde les numéros connus */
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <div style={SHELL}>
      <ReglagesSwitchStyles />
      <ReglagesPushNav title="Numérotation" onBack={() => nav.pop()} />
      <div ref={scrollRef} style={{ ...SCROLL, paddingTop: 8 }}>
        <p style={SECTION_TITLE}>Devis</p>
        <section style={CARD}>
          <ReglageChamp label="Format" value="D-AAAA-NNN" editing={false} onChange={() => {}} />
          <ReglageChamp
            label="Prochain numéro"
            value={numbers.devis || "Automatique"}
            editing={false}
            onChange={() => {}}
            last
          />
        </section>
        <p style={SECTION_TITLE}>Factures</p>
        <section style={CARD}>
          <ReglageChamp label="Format" value="F-AAAA-NNNN" editing={false} onChange={() => {}} />
          <ReglageChamp
            label="Prochain numéro"
            value={numbers.facture || "Automatique"}
            editing={false}
            onChange={() => {}}
          />
          <SwitchRow
            label="Numérotation continue"
            checked
            onChange={() => {}}
            disabled
            last
          />
        </section>
        <p style={FOOTNOTE}>
          Les numéros sont attribués automatiquement, sans trou, et repartent à 1 chaque année. Une facture
          reçoit son numéro définitif quand tu l'émets.
        </p>
      </div>
    </div>
  );
}
