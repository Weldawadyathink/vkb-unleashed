import { useEffect, useState } from 'react';

export type PadRef = { id: string; index: number };
export function gamepads() {
  try { return [...navigator.getGamepads()].filter((pad): pad is Gamepad => !!pad?.connected); }
  catch { return []; }
}

export function useGamepads() {
  const [pads, set] = useState(gamepads);
  useEffect(() => {
    const refresh = () => set(gamepads());
    window.addEventListener('gamepadconnected', refresh);
    window.addEventListener('gamepaddisconnected', refresh);
    refresh();
    return () => {
      window.removeEventListener('gamepadconnected', refresh);
      window.removeEventListener('gamepaddisconnected', refresh);
    };
  }, []);
  return pads;
}

export function findPad(ref?: PadRef) {
  const pad = ref && navigator.getGamepads()[ref.index];
  if (!pad || pad.id !== ref.id || !pad.connected) throw new Error('Source gamepad disconnected.');
  return pad;
}
