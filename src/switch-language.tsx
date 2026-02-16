import {
  Action,
  ActionPanel,
  Icon,
  List,
  closeMainWindow,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { recordActiveLayout, recordLayoutSwitch } from "./layout-history";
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

export default function Command() {
  const [inputLanguages, setInputLanguages] = useState<InputLanguage[]>([]);
  const [currentInputLanguageId, setCurrentInputLanguageId] =
    useState<string>();
  const [isLoading, setIsLoading] = useState(true);

  const layoutIds = useMemo(
    () => new Set(inputLanguages.map((inputLanguage) => inputLanguage.id)),
    [inputLanguages],
  );

  const loadInputLanguages = useCallback(async () => {
    setIsLoading(true);

    try {
      const installedInputLanguages = await getInstalledInputLanguages();
      setInputLanguages(installedInputLanguages);

      if (installedInputLanguages.length === 0) {
        await showToast({
          style: Toast.Style.Failure,
          title: "No input languages found",
          message: "Install input languages in Windows settings first.",
        });
        return;
      }

      const currentInputLanguage = await getCurrentInputLanguage(
        installedInputLanguages,
      );
      setCurrentInputLanguageId(currentInputLanguage?.id);

      if (currentInputLanguage?.id) {
        await recordActiveLayout(
          currentInputLanguage.id,
          new Set(
            installedInputLanguages.map((inputLanguage) => inputLanguage.id),
          ),
        );
      }
    } catch (error) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Failed to load input languages",
        message: getErrorMessage(error),
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInputLanguages();
  }, [loadInputLanguages]);

  const handleSwitch = useCallback(
    async (inputLanguage: InputLanguage) => {
      try {
        const currentInputLanguage = currentInputLanguageId
          ? inputLanguages.find((item) => item.id === currentInputLanguageId)
          : undefined;
        const currentBeforeSwitch =
          currentInputLanguage?.id ??
          (await getCurrentInputLanguage(inputLanguages))?.id;

        await closeMainWindow();
        await sleep(SWITCH_DELAY_MS);
        await switchToInputLanguage(inputLanguage);
        await recordLayoutSwitch(
          currentBeforeSwitch,
          inputLanguage.id,
          layoutIds,
        );

        await showHUD(`Input language: ${inputLanguage.title}`);
      } catch (error) {
        await showToast({
          style: Toast.Style.Failure,
          title: "Switch failed",
          message: getErrorMessage(error),
        });
      }
    },
    [currentInputLanguageId, inputLanguages, layoutIds],
  );

  return (
    <List
      isLoading={isLoading}
      searchBarPlaceholder="Search installed input languages..."
      isShowingDetail={false}
      navigationTitle="Switch Input Language"
    >
      {inputLanguages.map((inputLanguage) => {
        const isCurrentInputLanguage =
          inputLanguage.id === currentInputLanguageId;

        return (
          <List.Item
            key={inputLanguage.id}
            icon={isCurrentInputLanguage ? Icon.CheckCircle : Icon.TextCursor}
            title={inputLanguage.title}
            subtitle={inputLanguage.subtitle}
            accessories={[
              { text: inputLanguage.languageName },
              ...(isCurrentInputLanguage ? [{ tag: "Current" }] : []),
            ]}
            actions={
              <ActionPanel>
                <Action
                  title="Switch to This Input Language"
                  icon={Icon.ArrowRight}
                  onAction={() => {
                    void handleSwitch(inputLanguage);
                  }}
                />
                <Action
                  title="Reload Input Languages"
                  icon={Icon.ArrowClockwise}
                  onAction={() => {
                    void loadInputLanguages();
                  }}
                />
                <Action.CopyToClipboard
                  title="Copy Input Method ID"
                  content={inputLanguage.inputMethodTip}
                />
              </ActionPanel>
            }
          />
        );
      })}
    </List>
  );
}
