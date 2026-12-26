# Use the web app offline

1. Open [VKB Unleashed](https://weldawadyathink.github.io/vkb-unleashed/) in a browser with service workers and local storage enabled.
2. At the bottom of the home screen choose **Offline use → Save for offline use**.
3. Wait for **Ready offline**. Bookmark the same address. Some browsers also offer an install command in their address bar or app menu.
4. Disconnect the network and try opening the bookmark before you need it. Use the same browser and browser profile.

The editor, control maps, local profile and macro library, demo devices, controller tester and replay tools work from the saved copy. Access to a real controller still requires permission and a browser with WebHID. The desktop app already includes the editor files and has separate [update controls](UPDATES.md).

Only the app files are cached. The worker has a fixed list of file names and integrity checksums. It does not add URLs as you browse, keep files you open, or save a second copy of your library. Save your own profiles and firmware files separately. Links to documentation, releases and the research guide require a connection.

## Update the saved app

While online, use **Offline use → Check for web updates**. The browser can also discover a new worker by itself. A new copy is installed only after every app file has downloaded and passed its integrity check. A failed update leaves the previous version available.

After a successful update, finish any controller operations and save your drafts. Close all tabs and installed windows for this site, then reopen it. An old tab can keep the previous version active, even after reloading another tab. See [the service worker lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers).

## Repair or remove a copy

Browsers may reclaim local storage. If a file is missing, connect to the network, open **Offline use** and choose **Repair copy**. If the site has changed since the copy was saved, check for a web update instead. When the browser has cleared all site data, open the site online and save a new copy.

**Remove offline copy** removes the web app’s worker and its own file caches for this address. It leaves the library in place. Keep your other tabs online when removing a copy. Clearing all site data in the browser also erases the library. Use [Transfer library](PROFILES.md#transfer-a-library) for a backup on disk.
