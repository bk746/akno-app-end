import {
  MISSION_TARGET_WAIT_MS,
  type MissionStepDef,
} from "./missionTypes";
import type { TourPageId, TourSelector, TourStepDef } from "./tourSteps";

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
  const el = document.querySelector(
    `[data-tour="${key}"]`,
  ) as HTMLButtonElement | null;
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

/** Cible réellement cliquable : visible, taille > 0, pas masquée par une autre couche. */
export function isTargetUsable(el: HTMLElement): boolean {
  if (!isVisible(el)) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return false;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const hit = document.elementFromPoint(cx, cy);
  if (!hit) return false;
  return el === hit || el.contains(hit);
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

function findAccountRow(label: string): HTMLElement | null {
  const root = document.querySelector(".account-page");
  if (!root) return null;
  for (const btn of root.querySelectorAll<HTMLElement>(".account-page__row")) {
    const text =
      btn.querySelector(".account-page__row-label")?.textContent?.trim() ?? "";
    if (text === label) return btn;
  }
  return null;
}

function findTab(tablistAria: string, name: string): HTMLElement | null {
  const list = document.querySelector(
    `[role="tablist"][aria-label="${tablistAria}"]`,
  );
  if (!list) return null;
  for (const tab of list.querySelectorAll<HTMLElement>('[role="tab"]')) {
    if (tab.textContent?.trim() === name) return tab;
  }
  return null;
}

export function resolveTarget(
  page: TourPageId,
  selector: TourSelector,
): HTMLElement | null {
  if (!isPageVisible(page)) return null;

  let el: HTMLElement | null = null;
  const header = pageHeader();

  switch (selector.type) {
    case "data-tour":
      el = document.querySelector(
        `[data-tour="${selector.value}"]`,
      ) as HTMLElement | null;
      break;
    case "aria":
      if (selector.inHeader && header) {
        for (const btn of header.querySelectorAll<HTMLElement>(
          `button[aria-label="${selector.value}"]`,
        )) {
          if (isVisible(btn)) {
            el = btn;
            break;
          }
        }
      } else {
        el = document.querySelector(
          `[aria-label="${selector.value}"]`,
        ) as HTMLElement | null;
      }
      break;
    case "css":
      el = document.querySelector(selector.value) as HTMLElement | null;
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

  if (!el || !isTargetUsable(el)) return null;
  return el;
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
  return waitForTarget(page, step.target, TARGET_WAIT_MS);
}

export function leaveCompteTab() {
  const back = document.querySelector<HTMLButtonElement>(
    ".push-page-portal--active .push-page-back",
  );
  if (back) triggerPushPageBack(back);
}

function resolveSelectorGlobal(selector: TourSelector): HTMLElement | null {
  let el: HTMLElement | null = null;
  const header = pageHeader();

  switch (selector.type) {
    case "data-tour":
      el = document.querySelector(
        `[data-tour="${selector.value}"]`,
      ) as HTMLElement | null;
      break;
    case "aria":
      if (selector.inHeader && header) {
        for (const btn of header.querySelectorAll<HTMLElement>(
          `button[aria-label="${selector.value}"]`,
        )) {
          if (isVisible(btn)) {
            el = btn;
            break;
          }
        }
      } else {
        el = document.querySelector(
          `[aria-label="${selector.value}"]`,
        ) as HTMLElement | null;
      }
      break;
    case "css":
      el = document.querySelector(selector.value) as HTMLElement | null;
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

  if (!el || !isTargetUsable(el)) return null;
  return el;
}

export function resolveMissionTarget(
  selector: TourSelector,
): HTMLElement | null {
  return resolveSelectorGlobal(selector);
}

export function resolveMissionStepTarget(
  step: MissionStepDef,
): HTMLElement | null {
  const primary = resolveMissionTarget(step.target);
  if (primary || !step.fallbackTarget) return primary;
  return resolveMissionTarget(step.fallbackTarget);
}

export async function waitForMissionTarget(
  selector: TourSelector,
  maxMs = TARGET_WAIT_MS,
): Promise<HTMLElement | null> {
  const deadline = Date.now() + maxMs;
  while (Date.now() < deadline) {
    const el = resolveSelectorGlobal(selector);
    if (el) return el;
    await new Promise((r) => window.setTimeout(r, WAIT_POLL_MS));
  }
  return resolveSelectorGlobal(selector);
}

async function waitForMissionStepTarget(
  step: MissionStepDef,
  maxMs: number,
): Promise<HTMLElement | null> {
  const primary = await waitForMissionTarget(step.target, maxMs);
  if (primary || !step.fallbackTarget) return primary;
  return waitForMissionTarget(step.fallbackTarget, maxMs);
}

export async function prepareMissionStep(
  step: MissionStepDef,
): Promise<HTMLElement | null> {
  const wait = step.waitMs ?? MISSION_TARGET_WAIT_MS;
  return waitForMissionStepTarget(step, wait);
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