import type { QuestionSource } from "../shared/types";
import type { NavigationEntry, ReportTab, Screen } from "./types";

export type Navigation = { entries: NavigationEntry[]; position: number };

export function pushRoute(current: Navigation, next: Screen, sessionId?: number, questionSource?: QuestionSource): Navigation {
  const entries = current.entries.slice(0, current.position + 1);
  const previousEntry = entries[entries.length - 1];
  if (next !== "report" && previousEntry?.screen === next) return current;
  if (next === "report" && sessionId === undefined) return current;
  entries.push(next === "report"
    ? { screen: next, report: { sessionId: sessionId! } }
    : next === "partner"
      ? { screen: next, questionSource: questionSource ?? "app" }
      : { screen: next });
  return { entries, position: entries.length - 1 };
}

/** Replace the active route and discard its forward history. */
export function updateReportTab(current: Navigation, tab: ReportTab): Navigation {
  const route = current.entries[current.position];
  if (route?.screen !== "report" || !route.report || (route.report.tab ?? "all") === tab) return current;
  const entries = current.entries.slice();
  entries[current.position] = { ...route, report: { ...route.report, tab } };
  return { ...current, entries };
}

export function replaceRoute(current: Navigation, next: Screen, sessionId?: number, questionSource?: QuestionSource): Navigation {
  if (next === "report" && sessionId === undefined) return current;
  const entries = current.entries.slice(0, current.position);
  const previousEntry = entries[entries.length - 1];
  if (next !== "report" && previousEntry?.screen === next) {
    return { entries, position: entries.length - 1 };
  }
  entries.push(next === "report"
    ? { screen: next, report: { sessionId: sessionId! } }
    : next === "partner"
      ? { screen: next, questionSource: questionSource ?? "app" }
      : { screen: next });
  return { entries, position: entries.length - 1 };
}

export function moveRoute(current: Navigation, offset: -1 | 1): Navigation {
  const position = current.position + offset;
  if (position < 0 || position >= current.entries.length) return current;
  return { ...current, position };
}
