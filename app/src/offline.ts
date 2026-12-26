// The web app can live at a repository subpath on an origin shared by
// unrelated sites. Match both the exact scope and the worker's URL.
export interface OfflineCopy {
  version: string;
  revision: string;
  files: number;
  bytes: number;
  ready: boolean;
}
export type OfflineStatus = { active?: OfflineCopy; pending?: OfflineCopy };
export type OfflineAction = 'inspect' | 'enable' | 'remove' | 'update' | 'repair';

const scope = new URL('./', location.href).href;
const script = scope + 'offline-worker.js';
const prefix = 'vkb-unleashed/static/' + encodeURIComponent(scope) + '/';

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration(scope);
  if (reg?.scope !== scope) return;
  for (const worker of [reg.installing, reg.waiting, reg.active]) {
    if (worker && worker.scriptURL !== script) throw new Error('This address is already managed by another offline app.');
  }
  return reg;
}

function inspect(worker: ServiceWorker, repair = false): Promise<OfflineCopy> {
  return new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    const finish = () => { clearTimeout(timer); port1.close(); };
    const timer = setTimeout(() => {
      finish(); reject(new Error('The offline copy did not respond. Check the connection and try again.'));
    }, repair ? 90000 : 8000);
    port1.onmessage = ({ data }) => {
      finish();
      if (!data || data.error) reject(new Error('Could not check the saved files. Check the connection and available storage.'));
      else resolve(data as OfflineCopy);
    };
    try { worker.postMessage(repair ? 'repair' : 'status', [port2]); }
    catch (e) { finish(); reject(e); }
  });
}

async function installed(reg: ServiceWorkerRegistration) {
  const worker = reg.installing || reg.waiting || reg.active;
  if (!worker) throw new Error('No offline app could be installed.');
  await new Promise<void>((resolve, reject) => {
    const finish = () => { clearTimeout(timer); worker.removeEventListener('statechange', check); };
    const check = () => {
      if (worker.state === 'redundant') {
        finish(); reject(new Error('Could not save every app file. Check the connection and free space, then try again.'));
      } else if (worker.state === 'activated' || (worker.state === 'installed' && reg.active && reg.active !== worker)) {
        finish(); resolve();
      }
    };
    const timer = setTimeout(() => {
      finish(); reject(new Error('The browser is still saving files. Check again when the connection is stable.'));
    }, 90000);
    worker.addEventListener('statechange', check);
    check();
  });
}

export async function manageOffline(action: OfflineAction): Promise<OfflineStatus> {
  let reg = await registration();
  if (action === 'remove') {
    if (reg?.installing) throw new Error('Wait until this update finishes before removing the offline copy.');
    if (reg && !(await reg.unregister())) throw new Error('Could not remove the offline copy. Check again.');
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix)).map(name => caches.delete(name)));
    return {};
  }
  if (!reg && action === 'enable')
    reg = await navigator.serviceWorker.register(script, { scope, updateViaCache: 'none' });
  if (!reg) return {};
  if (action === 'update') await reg.update();
  await installed(reg);
  const active = reg.active ? await inspect(reg.active, action === 'repair') : undefined;
  const pending = reg.waiting ? await inspect(reg.waiting) : undefined;
  return { active, pending };
}
