import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight } from "lucide-react";
import { supabase } from "../../lib/supabase";
import {
  globalMissionProgress,
  isMissionDone,
  MISSIONS_BY_PAGE,
  pageLabel,
  type MissionCatalogEntry,
} from "./missionsCatalog";
import {
  MISSION_DONE_EVENT,
  requestMission,
  requestPageTour,
} from "./GuidedTour";
import { TOUR_PAGE_ORDER, type TourPageId } from "./tourSteps";
import "./ApprendreAknoScreen.css";

const PAGES_WITH_CONTENT: TourPageId[] = TOUR_PAGE_ORDER.filter(
  (p) => p !== "compte",
);

export function ApprendreAknoScreen() {
  const [userId, setUserId] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => {
    if (!userId) return;
    setProgress(globalMissionProgress(userId));
    setTick((t) => t + 1);
  }, [userId]);

  useEffect(() => {
    void supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) setUserId(user.id);
    });
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onDone = () => refresh();
    window.addEventListener(MISSION_DONE_EVENT, onDone);
    return () => window.removeEventListener(MISSION_DONE_EVENT, onDone);
  }, [refresh]);

  const ratio =
    progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="apprendre-akno">
      <div className="apprendre-akno__progress" aria-label="Progression globale">
        <div className="apprendre-akno__progress-bar" aria-hidden>
          <span
            className="apprendre-akno__progress-fill"
            style={{ width: `${ratio}%` }}
          />
        </div>
        <p className="apprendre-akno__progress-label">
          {progress.done} mission{progress.done > 1 ? "s" : ""} sur{" "}
          {progress.total} · {ratio} %
        </p>
      </div>

      {PAGES_WITH_CONTENT.map((page) => {
        const missions = MISSIONS_BY_PAGE[page];
        const pageDone = missions.filter((m) =>
          userId ? isMissionDone(m.id, userId) : false,
        ).length;
        return (
          <section
            key={page}
            className="apprendre-akno__section"
            aria-labelledby={`apprendre-page-${page}`}
          >
            <h2 id={`apprendre-page-${page}`} className="apprendre-akno__page-title">
              {pageLabel(page)}
            </h2>
            <button
              type="button"
              className="apprendre-akno__row apprendre-akno__row--tour"
              onClick={() => requestPageTour(page, true)}
            >
              <span className="apprendre-akno__row-label">
                Présentation de la page
              </span>
              <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
            </button>
            {missions.length > 0 ? (
              <>
                <p className="apprendre-akno__missions-hint">
                  Missions · {pageDone}/{missions.length}
                </p>
                <ul className="apprendre-akno__mission-list">
                  {missions.map((m) => (
                    <MissionRow
                      key={m.id}
                      entry={m}
                      userId={userId}
                      refreshKey={tick}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <p className="apprendre-akno__empty">Aucune mission pour l’instant.</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

function MissionRow({
  entry,
  userId,
  refreshKey,
}: {
  entry: MissionCatalogEntry;
  userId: string;
  refreshKey: number;
}) {
  const done = userId ? isMissionDone(entry.id, userId) : false;
  void refreshKey;

  return (
    <li>
      <button
        type="button"
        className={`apprendre-akno__row apprendre-akno__row--mission${done ? " apprendre-akno__row--done" : ""}`}
        onClick={() => requestMission(entry.id)}
      >
        <span
          className={`apprendre-akno__check${done ? " apprendre-akno__check--on" : ""}`}
          aria-hidden
        >
          {done ? <Check size={14} strokeWidth={3} /> : null}
        </span>
        <span className="apprendre-akno__row-text">
          <span className="apprendre-akno__row-label">{entry.title}</span>
          <span className="apprendre-akno__row-detail">{entry.summary}</span>
          {entry.partialFlow && entry.partialNote ? (
            <span className="apprendre-akno__row-note">{entry.partialNote}</span>
          ) : null}
        </span>
        <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
      </button>
    </li>
  );
}