interface Window {
  studio?: {
    platform: 'linux' | 'darwin' | 'win32';
    running: (executableNames: string[]) => Promise<string[]>;
  };
}
