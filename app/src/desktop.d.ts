interface Window {
  unleashed?: {
    platform: 'linux' | 'darwin' | 'win32';
    linkActive?: (active: boolean) => Promise<void>;
    firmwareActive?: (active: boolean) => Promise<void>;
    running: (executableNames: string[]) => Promise<string[]>;
    watch: (names: string[], callback: (matches: string[] | null) => void) => () => void;
  };
}
