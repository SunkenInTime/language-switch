import { environment } from "@raycast/api";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const POWERSHELL = "powershell.exe";
const POWERSHELL_ARGS = [
  "-NoProfile",
  "-NonInteractive",
  "-ExecutionPolicy",
  "Bypass",
  "-Command",
];

type RawInstalledInputLanguage = {
  LanguageTag?: string;
  LocalizedName?: string;
  EnglishName?: string;
  Autonym?: string;
  InputMethodTip?: string;
};

type RawCurrentInputLanguage = {
  HklHex?: string;
  LangIdHex?: string;
};

export type InputLanguage = {
  id: string;
  languageTag: string;
  languageName: string;
  englishName: string;
  autonym: string;
  inputMethodTip: string;
  langId: string;
  methodId: string;
  isGuidIme: boolean;
  title: string;
  subtitle: string;
};

const STANDARD_TIP_REGEX = /^([0-9A-F]{4}):([0-9A-F]{8})$/;
const GUID_TIP_REGEX = /^([0-9A-F]{4}):\{[0-9A-F-]+\}\{[0-9A-F-]+\}$/;

type ParsedTip = {
  langId: string;
  methodId: string;
  isGuidIme: boolean;
};

// function ensureWindows() {
//   if (environment.platform !== "windows") {
//     throw new Error("This extension supports Windows input languages only.");
//   }
// }

function normalizeInputMethodTip(inputMethodTip: string): string {
  return inputMethodTip.trim().toUpperCase();
}

function parseInputMethodTip(raw: string): ParsedTip | undefined {
  const tip = normalizeInputMethodTip(raw);
  const colonIndex = tip.indexOf(":");
  if (colonIndex === -1) {
    return undefined;
  }

  const langId = tip.substring(0, colonIndex);
  const methodId = tip.substring(colonIndex + 1);

  if (!/^[0-9A-F]{4}$/.test(langId) || methodId.length === 0) {
    return undefined;
  }

  if (STANDARD_TIP_REGEX.test(tip)) {
    return { langId, methodId, isGuidIme: false };
  }

  if (GUID_TIP_REGEX.test(tip)) {
    return { langId, methodId, isGuidIme: true };
  }

  return undefined;
}

async function runPowerShell(script: string): Promise<string> {
  // ensureWindows();

  const { stdout, stderr } = await execFileAsync(
    POWERSHELL,
    [...POWERSHELL_ARGS, script],
    {
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    },
  );

  const output = stdout.trim();
  const errorOutput = stderr.trim();

  if (!output && errorOutput) {
    throw new Error(errorOutput);
  }

  return output;
}

function parseJsonOutput<T>(output: string): T {
  if (!output) {
    throw new Error("No response was returned from PowerShell.");
  }

  return JSON.parse(output) as T;
}

function toArray<T>(value: T | T[] | null | undefined): T[] {
  if (!value) {
    return [];
  }

  return Array.isArray(value) ? value : [value];
}

export async function getInstalledInputLanguages(): Promise<InputLanguage[]> {
  const script = `
$ErrorActionPreference = 'Stop'
$items = New-Object System.Collections.ArrayList
$userLanguages = Get-WinUserLanguageList

foreach ($lang in $userLanguages) {
  $tips = @($lang.InputMethodTips)
  if ($tips.Count -eq 0) {
    continue
  }

  foreach ($tip in $tips) {
    $tipValue = "$tip".ToUpper()

    $null = $items.Add([PSCustomObject]@{
      LanguageTag = "$($lang.LanguageTag)"
      LocalizedName = "$($lang.LocalizedName)"
      EnglishName = "$($lang.EnglishName)"
      Autonym = "$($lang.Autonym)"
      InputMethodTip = $tipValue
    })
  }
}

$items | ConvertTo-Json -Compress -Depth 4
`;

  const output = await runPowerShell(script);
  const rawLanguages = toArray(
    parseJsonOutput<RawInstalledInputLanguage | RawInstalledInputLanguage[]>(
      output,
    ),
  );
  const byTip = new Map<string, InputLanguage>();

  for (const raw of rawLanguages) {
    if (!raw.InputMethodTip) {
      continue;
    }

    const tip = normalizeInputMethodTip(raw.InputMethodTip);
    const parsedTip = parseInputMethodTip(tip);
    if (!parsedTip) {
      continue;
    }

    const languageTag = raw.LanguageTag?.trim() || "Unknown";
    const languageName = raw.LocalizedName?.trim() || languageTag;
    const englishName = raw.EnglishName?.trim() || languageName;
    const autonym = raw.Autonym?.trim() || languageName;
    const title = languageName;
    const inputType = parsedTip.isGuidIme ? "IME" : "Keyboard";
    const subtitle = `${languageTag} \u2022 ${inputType}`;

    byTip.set(tip, {
      id: tip,
      languageTag,
      languageName,
      englishName,
      autonym,
      inputMethodTip: tip,
      langId: parsedTip.langId,
      methodId: parsedTip.methodId,
      isGuidIme: parsedTip.isGuidIme,
      title,
      subtitle,
    });
  }

  return [...byTip.values()].sort((a, b) => a.title.localeCompare(b.title));
}

async function getRawCurrentInputLanguage(): Promise<
  RawCurrentInputLanguage | undefined
> {
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class KeyboardLayoutApi {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);

  [DllImport("user32.dll")]
  public static extern IntPtr GetKeyboardLayout(uint idThread);
}
"@

$hwnd = [KeyboardLayoutApi]::GetForegroundWindow()
if ($hwnd -eq [IntPtr]::Zero) {
  [PSCustomObject]@{ HklHex = ""; LangIdHex = "" } | ConvertTo-Json -Compress
  exit 0
}

$threadId = [KeyboardLayoutApi]::GetWindowThreadProcessId($hwnd, [IntPtr]::Zero)
$hkl = [KeyboardLayoutApi]::GetKeyboardLayout($threadId)
$value = [uint64]$hkl.ToInt64()

[PSCustomObject]@{
  HklHex = ('{0:X8}' -f ($value -band 0xFFFFFFFF))
  LangIdHex = ('{0:X4}' -f ($value -band 0xFFFF))
} | ConvertTo-Json -Compress
`;

  const output = await runPowerShell(script);
  const parsed = parseJsonOutput<RawCurrentInputLanguage>(output);

  if (!parsed.HklHex && !parsed.LangIdHex) {
    return undefined;
  }

  return parsed;
}

export async function getCurrentInputLanguage(
  installedInputLanguages: InputLanguage[],
): Promise<InputLanguage | undefined> {
  if (installedInputLanguages.length === 0) {
    return undefined;
  }

  const raw = await getRawCurrentInputLanguage();
  if (!raw) {
    return undefined;
  }

  const hklHex = raw.HklHex?.toUpperCase() || "";
  const langIdHex = raw.LangIdHex?.toUpperCase() || "";

  // For standard keyboards, try exact match on the 8-hex method ID.
  if (hklHex) {
    const exactByMethodId = installedInputLanguages.find(
      (il) => !il.isGuidIme && il.methodId === hklHex,
    );
    if (exactByMethodId) {
      return exactByMethodId;
    }
  }

  // Match by language ID (works for both standard and GUID-based IMEs).
  if (langIdHex) {
    const sameLanguage = installedInputLanguages.filter(
      (il) => il.langId === langIdHex,
    );
    if (sameLanguage.length === 1) {
      return sameLanguage[0];
    }
  }

  return undefined;
}

export async function switchToInputLanguage(
  inputLanguage: InputLanguage,
): Promise<void> {
  const tip = normalizeInputMethodTip(inputLanguage.inputMethodTip);
  const parsedTip = parseInputMethodTip(tip);

  if (!parsedTip) {
    throw new Error(
      `Unsupported input method ID: ${inputLanguage.inputMethodTip}`,
    );
  }

  // For GUID-based IMEs (e.g. Japanese), use Set-WinDefaultInputMethodOverride
  // to register the IME, then activate the language via LoadKeyboardLayout.
  // For standard keyboards, activate directly via LoadKeyboardLayout.
  const klid = parsedTip.isGuidIme
    ? `0000${parsedTip.langId}`
    : parsedTip.methodId;

  const setOverride = parsedTip.isGuidIme
    ? `Set-WinDefaultInputMethodOverride -InputTip '${tip}'`
    : "";

  const script = `
$ErrorActionPreference = 'Stop'
$klid = '${klid}'
${setOverride}

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public static class KeyboardLayoutApi {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr LoadKeyboardLayout(string pwszKLID, uint Flags);

  [DllImport("user32.dll")]
  public static extern IntPtr ActivateKeyboardLayout(IntPtr hkl, uint Flags);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
}
"@

$hkl = [KeyboardLayoutApi]::LoadKeyboardLayout($klid, 1)
if ($hkl -eq [IntPtr]::Zero) {
  throw "Unable to load input language '$klid'."
}

Start-Sleep -Milliseconds 80
$foreground = [KeyboardLayoutApi]::GetForegroundWindow()
if ($foreground -ne [IntPtr]::Zero) {
  [void][KeyboardLayoutApi]::PostMessage($foreground, 0x50, [IntPtr]::Zero, $hkl)
}

[void][KeyboardLayoutApi]::ActivateKeyboardLayout($hkl, 0)
`;

  await runPowerShell(script);
}
