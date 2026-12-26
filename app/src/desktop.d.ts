interface Window {
  unleashed?: {
    updates?: DesktopUpdates;
    onHelp?: (callback: () => void) => () => void;
    platform: 'linux' | 'darwin' | 'win32';
    reportPdf?: () => Promise<Uint8Array>;
    usbStrings?: (product: number, mode: 'info' | 'labels') => Promise<{ version: number; values: Record<number, string> }>;
    attention?: (needed: boolean) => void;
    background?: () => Promise<void>;
    onStopLink?: (callback: () => void) => () => void;
    linkActive?: (active: boolean, modifiers?: boolean) => Promise<void>;
    modifierInput?: (port: number, changed: (s: DesktopModifierState) => void) => Promise<() => void>;
    firmwareActive?: (active: boolean) => Promise<void>;
    chooseGame?: () => Promise<string | undefined>;
    running: (executableNames: string[]) => Promise<string[]>;
    watch: (names: string[], callback: (matches: string[] | null) => void, pause?: () => void) => () => void;
  };
}

interface DesktopModifierState {
  state: 'waiting' | 'connected' | 'timeout' | 'invalid' | 'error';
  word: number;
}

interface DesktopUpdateState {
  version: string;
  target: { os: 'macos' | 'windows' | 'linux'; cpu: 'arm64' | 'x64'; native: boolean; suffix?: string };
  automatic: boolean;
  previews: boolean;
  checking: boolean;
  checked: number;
  available: boolean;
  error: string;
  latest?: { version: string; preview: boolean; name?: string; size?: number; digest?: string };
  progress?: number | 'preparing' | 'verifying';
  downloaded?: string;
  failure: string;
}

interface DesktopUpdates {
  get(): Promise<DesktopUpdateState>;
  check(): Promise<DesktopUpdateState>;
  preferences(automatic: boolean, previews: boolean): Promise<DesktopUpdateState>;
  download(): Promise<DesktopUpdateState>;
  cancel(): Promise<DesktopUpdateState>;
  reveal(): Promise<DesktopUpdateState>;
  notes(): Promise<DesktopUpdateState>;
  subscribe(changed: (state: DesktopUpdateState) => void, show: () => void): () => void;
}
