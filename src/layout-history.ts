import { LocalStorage } from "@raycast/api";

const HISTORY_KEY = "layout-history-v1";

type StoredLayoutHistory = {
  lastLayoutId?: string;
  previousLayoutId?: string;
  updatedAt: string;
};

export type LayoutHistory = {
  lastLayoutId?: string;
  previousLayoutId?: string;
};

function normalizeHistory(
  history: LayoutHistory,
  validLayoutIds?: Set<string>,
): LayoutHistory {
  let lastLayoutId = history.lastLayoutId;
  let previousLayoutId = history.previousLayoutId;

  if (validLayoutIds) {
    if (lastLayoutId && !validLayoutIds.has(lastLayoutId)) {
      lastLayoutId = undefined;
    }

    if (previousLayoutId && !validLayoutIds.has(previousLayoutId)) {
      previousLayoutId = undefined;
    }
  }

  if (lastLayoutId && previousLayoutId && lastLayoutId === previousLayoutId) {
    previousLayoutId = undefined;
  }

  return { lastLayoutId, previousLayoutId };
}

async function writeHistory(history: LayoutHistory): Promise<void> {
  const stored: StoredLayoutHistory = {
    ...history,
    updatedAt: new Date().toISOString(),
  };
  await LocalStorage.setItem(HISTORY_KEY, JSON.stringify(stored));
}

export async function getLayoutHistory(
  validLayoutIds?: Set<string>,
): Promise<LayoutHistory> {
  const raw = await LocalStorage.getItem<string>(HISTORY_KEY);
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw) as StoredLayoutHistory;
    return normalizeHistory(
      {
        lastLayoutId: parsed.lastLayoutId,
        previousLayoutId: parsed.previousLayoutId,
      },
      validLayoutIds,
    );
  } catch {
    return {};
  }
}

export async function recordActiveLayout(
  activeLayoutId: string,
  validLayoutIds?: Set<string>,
): Promise<void> {
  if (!activeLayoutId) {
    return;
  }

  const currentHistory = await getLayoutHistory(validLayoutIds);
  if (currentHistory.lastLayoutId === activeLayoutId) {
    return;
  }

  const nextHistory: LayoutHistory = {
    lastLayoutId: activeLayoutId,
    previousLayoutId:
      currentHistory.lastLayoutId &&
      currentHistory.lastLayoutId !== activeLayoutId
        ? currentHistory.lastLayoutId
        : currentHistory.previousLayoutId &&
            currentHistory.previousLayoutId !== activeLayoutId
          ? currentHistory.previousLayoutId
          : undefined,
  };

  await writeHistory(normalizeHistory(nextHistory, validLayoutIds));
}

export async function recordLayoutSwitch(
  fromLayoutId: string | undefined,
  toLayoutId: string,
  validLayoutIds?: Set<string>,
): Promise<void> {
  if (!toLayoutId) {
    return;
  }

  const nextHistory: LayoutHistory = {
    lastLayoutId: toLayoutId,
    previousLayoutId:
      fromLayoutId && fromLayoutId !== toLayoutId ? fromLayoutId : undefined,
  };

  await writeHistory(normalizeHistory(nextHistory, validLayoutIds));
}
