let lifecycle: Promise<void> = Promise.resolve();

export function waitForPracticeCleanup(): Promise<void> {
  return lifecycle;
}

export function setPracticeCleanup(cleanup: Promise<void>): void {
  lifecycle = cleanup;
}
