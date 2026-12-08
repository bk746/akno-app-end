import {
  MISSION_TARGET_WAIT_MS,
  type MissionStepDef,
} from "./missionTypes";
import type { MissionId } from "./missionsCatalog";
import { MISSION_CATALOG } from "./missionsCatalog";
import type { TourPageId, TourSelector, TourStepDef } from "./tourSteps";
import { TARGET_FALLBACK_MS, TARGET_MIN_PX } from "./tourConstants";
import { settleTargetAnimations } from "./tourTargetStability";
import { waitForMissionTourTarget, waitForPageTourTarget } from "./tourTargetWait";

const WAIT_POLL_MS = 40;
export const TARGET_WAIT_MS = 1500;
/** Durée de transition PushPage (voir PushPage.tsx). */
const PUSH_CLOSE_MS = 520;
const TAB_PAGE_READY_MS = 600;

const PAGE_HEADER_TITLE: Record<TourPageId, string> = {
  reception: "Réception",
  agenda: "Agenda",
  chantier: "Chantier",
  devis: "Facturation",
  compte: "Compte",
};

export function activePageId(): TourPageId | null {
  const btn = document.querySelector(
    ".tab-bar__btn--active[data-tab-id]",
  ) as HTMLElement | null;
  const id = btn?.getAttribute("data-tab-id");
  if (
    id === "reception" ||
    id === "agenda" ||
    id === "chantier" ||
    id === "devis" ||
    id === "compte"
  ) {
    return id;
  }
  return null;
}

/** @deprecated Utiliser activePageId — conservé pour les appels externes. */
export function activeTabTourId(): string | null {
  return activePageId();
}

export function clickTourTarget(key: string) {
  const el = queryDataTourUsable(key);
  el?.click();
}

function pageHeader(): HTMLElement | null {
  return document.querySelector(".app-pages > header.top-bar");
}

function headerMatchesPage(page: TourPageId): boolean {
  const header = pageHeader();
  if (!header) return false;
  const title =
    header.querySelector(".top-bar__title")?.textContent?.trim() ?? "";
  return title === PAGE_HEADER_TITLE[page];
}

export function isPageVisible(page: TourPageId): boolean {
  return activePageId() === page && headerMatchesPage(page);
}

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const style = getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    Number(style.opacity) < 0.05
  ) {
    return false;
  }
  return true;
}

function isGuidedTourOverlay(node: Element): boolean {
  return node instanceof HTMLElement && !!node.closest(".guided-tour");
}

function pickFirstUsable(
  nodes: NodeListOf<HTMLElement> | HTMLElement[],
): HTMLElement | null {
  for (const node of nodes) {
    if (isTargetUsable(node)) return node;
  }
  return null;
}

function pickFirstVisible(
  nodes: NodeListOf<HTMLElement> | HTMLElement[],
): HTMLElement | null {
  for (const node of nodes) {
    if (!isVisible(node)) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width >= 1 && rect.height >= 1) return node;
  }
  return null;
}

export type VisualViewportRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

export function visualViewportRect(): VisualViewportRect {
  const vv = window.visualViewport;
  if (!vv) {
    return {
      top: 0,
      left: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  return {
    top: vv.offsetTop,
    left: vv.offsetLeft,
    width: vv.width,
    height: vv.height,
  };
}

export function isTargetCenterInVisualViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const vv = visualViewportRect();
  const bottom = vv.top + vv.height;
  const right = vv.left + vv.width;
  if (cy > bottom) return false;
  if (cy < vv.top || cx < vv.left || cx > right) return false;
  return true;
}

function targetPortionInVisualViewport(rect: DOMRect): boolean {
  const vv = visualViewportRect();
  const top = Math.max(rect.top, vv.top);
  const left = Math.max(rect.left, vv.left);
  const bottom = Math.min(rect.bottom, vv.top + vv.height);
  const right = Math.min(rect.right, vv.left + vv.width);
  const w = right - left;
  const h = bottom - top;
  return w >= TARGET_MIN_PX && h >= TARGET_MIN_PX;
}

/** Cible réellement cliquable : visible, taille > 0, pas masquée par une autre couche. */
export function isTargetUsable(el: HTMLElement): boolean {
  if (!isVisible(el)) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < TARGET_MIN_PX || rect.height < TARGET_MIN_PX) return false;
  if (!targetPortionInVisualViewport(rect)) return false;
  if (!isTargetCenterInVisualViewport(el)) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const stack = document.elementsFromPoint(cx, cy);
  for (const node of stack) {
    if (!(node instanceof HTMLElement)) continue;
    if (isGuidedTourOverlay(node)) continue;
    if (el === node || el.contains(node)) return true;
    return false;
  }
  return false;
}

const TAB_TOUR_PAGE_IDS: TourPageId[] = [
  "reception",
  "agenda",
  "chantier",
  "devis",
  "compte",
];

/** Onglet principal de la barre du bas (`data-tour` = id d’onglet). */
export function isBottomTabBarTourTarget(selector: TourSelector): boolean {
  return (
    selector.type === "data-tour" &&
    TAB_TOUR_PAGE_IDS.includes(selector.value as TourPageId)
  );
}

/** Étape « ouvre l’onglet X » (data-tour = id d’onglet) déjà satisfaite. */
export function isMissionTabStepSatisfied(step: MissionStepDef): boolean {
  if (!isBottomTabBarTourTarget(step.target)) return false;
  if (step.target.type !== "data-tour") return false;
  return isPageVisible(step.target.value as TourPageId);
}

export function isPageTourBottomTabStep(step: TourStepDef): boolean {
  return isBottomTabBarTourTarget(step.target);
}

function queryDataTourUsable(value: string): HTMLElement | null {
  return pickFirstUsable(
    document.querySelectorAll<HTMLElement>(`[data-tour="${value}"]`),
  );
}

function queryAriaLabelUsable(value: string): HTMLElement | null {
  return pickFirstUsable(
    document.querySelectorAll<HTMLElement>(`[aria-label="${value}"]`),
  );
}

function queryHeaderAriaUsable(value: string): HTMLElement | null {
  const buttons: HTMLElement[] = [];
  for (const header of document.querySelectorAll<HTMLElement>(
    ".app-pages > header.top-bar",
  )) {
    for (const btn of header.querySelectorAll<HTMLElement>(
      `button[aria-label="${value}"]`,
    )) {
      buttons.push(btn);
    }
  }
  return pickFirstUsable(buttons);
}

function queryCssUsable(selector: string): HTMLElement | null {
  return pickFirstUsable(
    document.querySelectorAll<HTMLElement>(selector),
  );
}

function triggerPushPageBack(btn: HTMLButtonElement): void {
  btn.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, cancelable: true }),
  );
  btn.dispatchEvent(
    new PointerEvent("pointerup", { bubbles: true, cancelable: true }),
  );
}

function dismissActivePushPages(): void {
  for (let i = 0; i < 4; i++) {
    const back = document.querySelector<HTMLButtonElement>(
      ".push-page-portal--active .push-page-back",
    );
    if (!back) break;
    triggerPushPageBack(back);
  }
}

async function waitUntil(cond: () => boolean, maxMs: number): Promise<void> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    if (cond()) return;
    await new Promise((r) => window.setTimeout(r, WAIT_POLL_MS));
  }
}

/** Ferme Apprendre / autres PushPage Compte, attend la fermeture, ouvre l’onglet cible. */
export async function dismissCompteOverlaysAndGoTo(
  page: TourPageId,
): Promise<void> {
  dismissActivePushPages();
  await waitUntil(
    () => !document.querySelector(".push-page-portal--active"),
    PUSH_CLOSE_MS + 80,
  );
  clickTourTarget(page);
  await waitUntil(() => isPageVisible(page), TAB_PAGE_READY_MS);
}

function collectAccountRows(label: string): HTMLElement[] {
  const matches: HTMLElement[] = [];
  for (const root of document.querySelectorAll<HTMLElement>(".account-page")) {
    for (const btn of root.querySelectorAll<HTMLElement>(".account-page__row")) {
      const text =
        btn.querySelector(".account-page__row-label")?.textContent?.trim() ??
        "";
      if (text === label) matches.push(btn);
    }
  }
  return matches;
}

function findAccountRow(label: string): HTMLElement | null {
  return pickFirstUsable(collectAccountRows(label));
}

function findAccountRowLoose(label: string): HTMLElement | null {
  return pickFirstVisible(collectAccountRows(label));
}

function findTab(tablistAria: string, name: string): HTMLElement | null {
  const matches: HTMLElement[] = [];
  for (const list of document.querySelectorAll<HTMLElement>(
    `[role="tablist"][aria-label="${tablistAria}"]`,
  )) {
    for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
      if (tab.textContent?.trim() === name) matches.push(tab);
    }
  }
  return pickFirstUsable(matches);
}

export function resolveTarget(
  page: TourPageId,
  selector: TourSelector,
): HTMLElement | null {
  if (!isPageVisible(page)) return null;

  let el: HTMLElement | null = null;

  switch (selector.type) {
    case "data-tour":
      el = queryDataTourUsable(selector.value);
      break;
    case "aria":
      el = selector.inHeader
        ? queryHeaderAriaUsable(selector.value)
        : queryAriaLabelUsable(selector.value);
      break;
    case "css":
      el = queryCssUsable(selector.value);
      break;
    case "tab":
      el = findTab(selector.tablistAria, selector.name);
      break;
    case "account-row":
      el = findAccountRow(selector.label);
      break;
    default:
      el = null;
  }

  return el;
}

function resolveTargetLooseOnPage(
  page: TourPageId,
  selector: TourSelector,
): HTMLElement | null {
  if (!isPageVisible(page)) return null;

  switch (selector.type) {
    case "data-tour": {
      return pickFirstVisible(
        document.querySelectorAll<HTMLElement>(
          `[data-tour="${selector.value}"]`,
        ),
      );
    }
    case "aria":
      return pickFirstVisible(
        selector.inHeader
          ? Array.from(
              document.querySelectorAll<HTMLElement>(
                ".app-pages > header.top-bar",
              ),
            ).flatMap((header) =>
              Array.from(
                header.querySelectorAll<HTMLElement>(
                  `button[aria-label="${selector.value}"]`,
                ),
              ),
            )
          : document.querySelectorAll<HTMLElement>(
              `[aria-label="${selector.value}"]`,
            ),
      );
    case "css":
      return pickFirstVisible(
        document.querySelectorAll<HTMLElement>(selector.value),
      );
    case "tab": {
      const matches: HTMLElement[] = [];
      for (const list of document.querySelectorAll<HTMLElement>(
        `[role="tablist"][aria-label="${selector.tablistAria}"]`,
      )) {
        for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
          if (tab.textContent?.trim() === selector.name) matches.push(tab);
        }
      }
      return pickFirstVisible(matches);
    }
    case "account-row":
      return findAccountRowLoose(selector.label);
    default:
      return null;
  }
}

/** Cible visible dans le DOM (sans test hit / viewport complet). */
export function resolveTargetLoose(
  page: TourPageId,
  selector: TourSelector,
): HTMLElement | null {
  return resolveTargetLooseOnPage(page, selector);
}

export function targetElement(
  page: TourPageId,
  selector: TourSelector,
): HTMLElement | null {
  return resolveTarget(page, selector);
}

export async function waitForTarget(
  page: TourPageId,
  selector: TourSelector,
  maxMs = TARGET_WAIT_MS,
): Promise<HTMLElement | null> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const el = resolveTarget(page, selector);
    if (el) return el;
    await new Promise((r) => window.setTimeout(r, WAIT_POLL_MS));
  }
  return resolveTarget(page, selector);
}

async function prepareFacturationRelances() {
  const relancesBtn = document.querySelector(
    '[data-tour="relances"]',
  ) as HTMLButtonElement | null;
  if (relancesBtn && !relancesBtn.getAttribute("aria-selected")) {
    relancesBtn.click();
    await new Promise((r) => window.setTimeout(r, 120));
  }
}

export async function prepareTourStep(
  page: TourPageId,
  step: TourStepDef,
): Promise<HTMLElement | null> {
  if (!isPageVisible(page)) return null;
  if (step.prepare === "facturation-relances") {
    await prepareFacturationRelances();
  }
  return waitForPageTourTarget(page, step.target);
}

export function leaveCompteTab() {
  const back = document.querySelector<HTMLButtonElement>(
    ".push-page-portal--active .push-page-back",
  );
  if (back) triggerPushPageBack(back);
}

function resolveSelectorGlobal(selector: TourSelector): HTMLElement | null {
  switch (selector.type) {
    case "data-tour":
      return queryDataTourUsable(selector.value);
    case "aria":
      return selector.inHeader
        ? queryHeaderAriaUsable(selector.value)
        : queryAriaLabelUsable(selector.value);
    case "css":
      return queryCssUsable(selector.value);
    case "tab":
      return findTab(selector.tablistAria, selector.name);
    case "account-row":
      return findAccountRow(selector.label);
    default:
      return null;
  }
}

export function resolveMissionTarget(
  selector: TourSelector,
): HTMLElement | null {
  const el = resolveSelectorGlobal(selector);
  return el && isTargetUsable(el) ? el : null;
}

function resolveSelectorGlobalLoose(selector: TourSelector): HTMLElement | null {
  switch (selector.type) {
    case "data-tour":
      return pickFirstVisible(
        document.querySelectorAll<HTMLElement>(
          `[data-tour="${selector.value}"]`,
        ),
      );
    case "aria":
      return pickFirstVisible(
        selector.inHeader
          ? Array.from(
              document.querySelectorAll<HTMLElement>(
                ".app-pages > header.top-bar",
              ),
            ).flatMap((header) =>
              Array.from(
                header.querySelectorAll<HTMLElement>(
                  `button[aria-label="${selector.value}"]`,
                ),
              ),
            )
          : document.querySelectorAll<HTMLElement>(
              `[aria-label="${selector.value}"]`,
            ),
      );
    case "css":
      return pickFirstVisible(
        document.querySelectorAll<HTMLElement>(selector.value),
      );
    case "tab": {
      const matches: HTMLElement[] = [];
      for (const list of document.querySelectorAll<HTMLElement>(
        `[role="tablist"][aria-label="${selector.tablistAria}"]`,
      )) {
        for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
          if (tab.textContent?.trim() === selector.name) matches.push(tab);
        }
      }
      return pickFirstVisible(matches);
    }
    case "account-row":
      return findAccountRowLoose(selector.label);
    default:
      return null;
  }
}

export function resolveMissionTargetLoose(
  selector: TourSelector,
): HTMLElement | null {
  return resolveSelectorGlobalLoose(selector);
}

export function resolveMissionStepTarget(
  step: MissionStepDef,
): HTMLElement | null {
  return resolveMissionTarget(step.target);
}

export async function prepareMissionStep(
  step: MissionStepDef,
): Promise<HTMLElement | null> {
  const wait = Math.max(
    step.waitMs ?? MISSION_TARGET_WAIT_MS,
    TARGET_FALLBACK_MS,
  );
  return waitForMissionTourTarget(step.target, wait);
}

async function waitForPageReadyStable(page: TourPageId): Promise<void> {
  await waitUntil(
    () => isPageVisible(page) && !isTourChromeBusy(),
    TAB_PAGE_READY_MS + 400,
  );
  const pages = document.querySelector<HTMLElement>(".app-pages");
  if (pages) await settleTargetAnimations(pages);
}

/** Ouvre l’onglet de la mission, attend l’UI stable (Relances pour creer-relance). */
export async function prepareMissionLaunch(missionId: MissionId): Promise<void> {
  const entry = MISSION_CATALOG.find((m) => m.id === missionId);
  if (!entry) return;
  await dismissCompteOverlaysAndGoTo(entry.page);
  if (missionId === "creer-relance") {
    await prepareFacturationRelances();
  }
  await waitForPageReadyStable(entry.page);
}

/** Feuilles, menus et overlays qui bloquent la mesure du projecteur. */
export function isTourChromeBusy(): boolean {
  if (document.querySelector(".app-onboarding-exit")) return true;
  if (document.querySelector(".modal-sheet-portal--active")) return true;
  if (document.querySelector(".push-page-portal--active")) return true;
  if (document.body.hasAttribute("data-akno-facturation-nouveau-doc")) return true;
  if (document.body.hasAttribute("data-akno-facturation-envoi-sheet")) return true;
  return false;
}

export function missionFieldSatisfied(
  el: HTMLElement,
  advance: MissionStepDef["advance"],
): boolean {
  if (advance.kind === "click") return false;
  const input =
    el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
      ? el
      : el.querySelector<HTMLInputElement | HTMLTextAreaElement>(
          "input, textarea",
        );
  if (!input) return false;
  const raw = input.value.trim();
  if (!raw) return false;
  if (advance.kind === "field-price") {
    const n = Number.parseFloat(raw.replace(",", "."));
    return Number.isFinite(n) && n > 0;
  }
  return true;
}