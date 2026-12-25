interface Window {
  unleashed?: {
    platform: 'linux' | 'darwin' | 'win32';
    reportPdf?: () => Promise<Uint8Array>;
    usbStrings?: (product: number, mode: 'info' | 'labels') => Promise<{ version: number; values: Record<number, string> }>;
    linkActive?: (active: boolean) => Promise<void>;
    firmwareActive?: (active: boolean) => Promise<void>;
    running: (executableNames: string[]) => Promise<string[]>;
    watch: (names: string[], callback: (matches: string[] | null) => void) => () => void;
  };
}
