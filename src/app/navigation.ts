import type { QuestionSource } from "../shared/types";
import type { LogEntry, NavigationEntry, ReportTab, Screen } from "./types";

export type Navigation = { entries: NavigationEntry[]; position: number };

export function pushRoute(current: Navigation, next: Screen, reportEntry?: LogEntry, questionSource?: QuestionSource): Navigation {
  const entries = current.entries.slice(0, current.position + 1);
  const previousEntry = entries[entries.length - 1];
  if (next !== "report" && previousEntry?.screen === next) return current;
  if (next === "report" && !reportEntry) return current;
  entries.push(next === "report"
    ? { screen: next, report: { entry: reportEntry!, tab: "points" } }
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

export function updateReportTab(current: Navigation, tab: ReportTab): Navigation {
  const entries = current.entries.slice();
  const route = entries[current.position];
  if (route.screen !== "report" || !route.report) return current;
  entries[current.position] = { ...route, report: { ...route.report, tab } };
  return { ...current, entries };
}
