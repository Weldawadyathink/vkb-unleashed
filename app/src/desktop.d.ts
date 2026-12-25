interface Window {
  unleashed?: {
    platform: 'linux' | 'darwin' | 'win32';
    running: (executableNames: string[]) => Promise<string[]>;
  };
}
