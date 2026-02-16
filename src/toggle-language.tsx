import { Toast, closeMainWindow, showHUD, showToast } from "@raycast/api";
import {
  LayoutHistory,
  getLayoutHistory,
  recordActiveLayout,
  recordLayoutSwitch,
} from "./layout-history";
import {
  InputLanguage,
  getCurrentInputLanguage,
  getInstalledInputLanguages,
  switchToInputLanguage,
} from "./windows-layout";

const SWITCH_DELAY_MS = 140;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unknown error";
}

function pickToggleTarget(
  inputLanguages: InputLanguage[],
  currentLayoutId: string | undefined,
  history: LayoutHistory,
): InputLanguage | undefined {
  const byId = new Map(
    inputLanguages.map((inputLanguage) => [inputLanguage.id, inputLanguage]),
  );
  const lastFromHistory = history.lastLayoutId
    ? byId.get(history.lastLayoutId)
    : undefined;
  const previousFromHistory = history.previousLayoutId
    ? byId.get(history.previousLayoutId)
    : undefined;

  if (currentLayoutId) {
    if (
      lastFromHistory?.id === currentLayoutId &&
      previousFromHistory &&
      previousFromHistory.id !== currentLayoutId
    ) {
      return previousFromHistory;
    }

    if (
      previousFromHistory?.id === currentLayoutId &&
      lastFromHistory &&
      lastFromHistory.id !== currentLayoutId
    ) {
      return lastFromHistory;
    }

    if (lastFromHistory && lastFromHistory.id !== currentLayoutId) {
      return lastFromHistory;
    }

    if (previousFromHistory && previousFromHistory.id !== currentLayoutId) {
      return previousFromHistory;
    }

    return inputLanguages.find(
      (inputLanguage) => inputLanguage.id !== currentLayoutId,
    );
  }

  if (lastFromHistory && previousFromHistory) {
    return lastFromHistory;
  }

  return inputLanguages[1];
}

export default async function Command() {
  try {
    const inputLanguages = await getInstalledInputLanguages();
    if (inputLanguages.length < 2) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Need at least two input languages",
        message: "Install at least two input languages in Windows settings.",
      });
      return;
    }

    const validLayoutIds = new Set(
      inputLanguages.map((inputLanguage) => inputLanguage.id),
    );
    const currentInputLanguage = await getCurrentInputLanguage(inputLanguages);
    if (currentInputLanguage?.id) {
      await recordActiveLayout(currentInputLanguage.id, validLayoutIds);
    }

    const history = await getLayoutHistory(validLayoutIds);
    const currentLayoutId = currentInputLanguage?.id ?? history.lastLayoutId;
    const targetLanguage = pickToggleTarget(
      inputLanguages,
      currentLayoutId,
      history,
    );

    if (!targetLanguage) {
      await showToast({
        style: Toast.Style.Failure,
        title: "No alternate input language found",
        message: "Add another input language in Windows settings.",
      });
      return;
    }

    await closeMainWindow();
    await sleep(SWITCH_DELAY_MS);
    await switchToInputLanguage(targetLanguage);
    await recordLayoutSwitch(
      currentLayoutId,
      targetLanguage.id,
      validLayoutIds,
    );

    await showHUD(`Input language: ${targetLanguage.title}`);
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Input language toggle failed",
      message: getErrorMessage(error),
    });
  }
}
