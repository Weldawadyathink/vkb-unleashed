import { Modal, REPO } from './shared';

export function Help({ close }: { close: () => void }) {
  return <Modal title="Getting started" onClose={close} wide>
    <h3>Connect a controller</h3>
    <p>Plug it directly into USB. Close other configuration utilities, then select <b>Connect controller</b> and choose your device. On the web, use Chrome or Edge on a desktop computer over HTTPS or localhost.</p>
    <p>VKB Unleashed reads the device first. Edits stay local until you review and write them. After a restart you may need to choose the same unit again.</p>
    <p>In <b>Diagnostics</b>, choose <b>Run read-only checks</b> to verify repeated reads and count input reports. Preview the local check report before sharing it. No controller identity, profile contents or input values are included.</p>
    <h3>Identify an axis</h3>
    <p>In <b>Quick setup</b>, choose <b>Clear ranges</b> and move one control. Pick a moving output to see its direction and deadzones. Select its name for advanced settings. The meters show current device values until you write and restart.</p>
    <h3>Use multiple controllers</h3>
    <p>Select the controller name in the sidebar and choose <b>Open another</b>. Each workspace keeps its own edits and undo history. Choose a name to resume editing. Save before closing the app.</p>
    <h3>Hardware coverage</h3>
    <p>The default USB format is XT2 (4,096 bytes). The original project tested Gladiator EVO R and Omni L on firmware 2.20.C. Use <b>USB format → Detect from USB</b> to check the device generation, or match the size of your last saved .cfg. XT (2,048 bytes) and Classic (1,024 bytes) are experimental. The editor checks the format of files automatically. For experimental V20 controllers, choose <b>USB format → V20</b> to read two records or open a two-record .cfg or .bin for offline editing.</p>
    <h3>Linux USB access</h3>
    <p>On a desktop with systemd-logind, add this line to <code>/etc/udev/rules.d/70-vkb.rules</code> with administrator access. Reload the rules, then reconnect the device.</p>
    <pre>SUBSYSTEM=="hidraw", ATTRS{'{idVendor}'}=="231d", TAG+="uaccess"</pre>
    <p>For optional USB labels and slot information, the separate rule below grants the active local user raw access to VKB USB devices.</p>
    <pre>SUBSYSTEM=="usb", ENV{'{DEVTYPE}'}=="usb_device", ATTR{'{idVendor}'}=="231d", TAG+="uaccess"</pre>
    <pre>sudo udevadm control --reload-rules</pre>
    {!window.unleashed && <><h3>Offline use</h3>
      <p>On supported browsers choose <b>Offline use → Save for offline use</b> at the bottom of the home page. Wait for the confirmation, then reopen the same address. Close all tabs after saving your work to allow a downloaded web update to take effect.</p></>}
    <h3>Game bindings</h3>
    <p>Open <b>Binding sheets</b> to record what the controls do in a game. Save one sheet per aircraft or role. Print the table or the supported stick diagram. Sheet edits stay separate from profiles.</p>
    <h3>Profiles and backups</h3>
    <p>Keep a .cfg copy of the original settings. The library, including automatic recovery copies, stays on this computer. Use <b>Profile library → Transfer library</b> to move selected profiles and macro banks between your browser, the desktop app and other computers. Keep this ZIP private.</p>
    <div className="row">
      <a className="btn" href="https://weldawadyathink.github.io/vkb-unleashed/guide/guide.html" rel="noreferrer" target="_blank">Pilot’s guide</a>
      <a className="btn" href={REPO + '/issues'} rel="noreferrer" target="_blank">Report an issue</a>
    </div>
  </Modal>;
}
