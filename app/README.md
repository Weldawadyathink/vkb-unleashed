# VKB Unleashed development

One React and TypeScript app runs in a browser and in a sandboxed Electron window. The browser build uses relative URLs and needs no backend.

## Commands

Run from this directory using Node.js 24. Install dependencies with `npm ci`. Building the desktop USB helper also requires C++17, using the Visual Studio C++ tools on Windows, Xcode command line tools on macOS or a C++ compiler and Linux headers on Linux. The web build has no native compilation step.

| Command | Result |
| --- | --- |
| `npm run dev` | Vite development server on localhost |
| `npm test` | Protocol, profile, simulator and desktop policy tests |
| `npm run build` | Renderer in `dist/` and icons in `build/` |
| `npm run site` | Web app plus the research pages under `dist/guide/` |
| `npm run preview` | Local preview of the most recent build |
| `npx playwright install chromium` | Browser for the UI tests |
| `npm run test:e2e` | Playwright tests against the built renderer |
| `npm run benchmark:library` | Checksum and merge timings with 4,096 synthetic profiles, including repeated names and duplicate content |
| `npm run benchmark:inputs` | Median processing time per synthetic joystick report with and without CSV capture, excluding USB and UI rendering |
| `npm run native` | Build and self-test the read-only USB string reader |
| `npm run desktop` | Build and launch Electron |
| `npm run package` | Locally packaged Electron app in `release/` |
| `npm run test:desktop` | Launch and exercise Electron after building |
| `npm run test:linux-hid` | Optional [Linux HID test](tests/linux-hid/README.md) with two temporary kernel joysticks |
| `npm run test:updates` | Optional live check that downloads and verifies one public release archive in a temporary directory |
| `npm run archive` | Archive a packaged build in `artifacts/` |

Packaging uses the SHA-256 checksums in the locked Electron npm package. If the requested runtime is already cached, the packaging step can run offline. A new target architecture needs its own runtime download. Connection timeouts and resets retry up to twice. Checksum, compiler and signing errors stop the build.

Both Mac architectures build the USB helper for macOS 13.0. The packager checks the minimum versions of the app, Electron framework and helper against the bundle metadata using Xcode’s `vtool`. Keep these in sync when updating Electron. Test on the oldest supported system before claiming compatibility there.

Set `UNLEASHED_PACKAGED=1` for a smoke test of the actual packaged executable. On a headless Linux machine, use `xvfb-run -a npm run test:desktop`. The [desktop workflow](../.github/workflows/desktop.yml) launches both architectures on Windows and Linux. An Intel Mac builds both Mac archives, launches the Intel version, verifies each executable architecture and ad hoc signature, and compares the app code byte for byte. The [Apple Silicon check](../.github/workflows/apple-silicon.yml) can launch the exact ARM64 archive using a Desktop builds run ID. If no Intel runner was available, enable **Rebuild both Mac archives**. Choose an Intel runner for this rebuild. That path uses the original push commit, checks the Intel launch, compares the two packages and tests the new ARM64 archive on a native Mac. It only uploads artifacts. It cannot publish a release. The [web workflow](../.github/workflows/pages.yml) runs the browser suite in three shards. GitHub Pages deploys only after all three pass. To reproduce one locally, run `npm run site` and `npm run test:e2e -- --shard=2/3`.

[App updates](../docs/UPDATES.md) use an isolated Electron session. The normal unit and UI tests cover the updater offline. To exercise the Apple Silicon download path from any computer, set `TEST_APPLE_SILICON=1` for the live check. This test never launches the downloaded archive.

## Static deployment and offline use

Publish the contents of `dist/` at a directory URL on HTTPS. Deploy the folder as a unit, including the web manifest, icons and `offline-worker.js`. Serve the worker as JavaScript, with revalidation enabled. Vite’s hashed asset names can be cached long term. If you rewrite the HTML or JavaScript after building, the [offline copy](../docs/OFFLINE.md) will fail its integrity checks.

The production browser app registers a service worker only when the user saves a copy. The build records the final app files before copying the independent guide. The worker uses an all-or-nothing cache install, waits for existing tabs and keeps caches separate per deployment path. The Vite dev server and Electron do not offer this action. `tests/offline.spec.ts` checks a cold offline launch, repair, removal, a corrupt deployment and update timing across two tabs.

## In-app help

The editor opens the relevant section with **F1** or **Help**. The desktop Help menu uses the same action. The build reads the guides listed in [guide.ts](src/core/guide.ts) from the repository’s `docs` directory. [handbook.ts](scripts/handbook.ts) uses a Markdown lexer at build time. The lazy [reader](src/ui/Handbook.tsx) renders text and supported elements without inserting HTML. Web offline storage and the desktop package include the reader and its index. Search terms stay local. External citations are available through **Online references**.

Update the matching guide when a tool changes. [Guide tests](src/core/guide.test.ts) check internal links, tool destinations and search ranking. Use `npm run test:e2e -- help.spec.ts offline.spec.ts` to exercise narrow screens, keyboard navigation and offline help.

## Linux installation

Use the [Debian or Ubuntu package instructions](../docs/LINUX.md) on systems with restricted user namespaces. `npm run deb` after `npm run package` requires Linux and `dpkg-deb`. The app uses the namespace sandbox on supported installations. Playwright's default Electron launch can mask a sandbox startup failure. Use `xvfb-run -a node tests/installed-linux.mjs` after installing a local build. Set `UNLEASHED_EXE=/opt/vkb-unleashed/vkb-unleashed` and `UNLEASHED_REQUIRE_SANDBOX=1` for the installed desktop tests.

## Linux device permissions

With systemd-logind, grant the active local session access to VKB devices by putting the following rule in `/etc/udev/rules.d/70-vkb.rules` as an administrator.

```
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="231d", TAG+="uaccess"
```

Run `sudo udevadm control --reload-rules`, then reconnect the controller. Run the application as a normal user.

The optional indexed USB strings on Linux need separate access to the USB device node. For this feature only, add the following second rule, reload and reconnect as above. This grants your active local session access to the raw USB device. The configuration and testing paths use the hidraw rule independently.

```udev
SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="231d", TAG+="uaccess"
```

## Code map

- [core](src/core/) contains the transport protocol, binary codecs, local profile library, schema, wiring and simulator. It has no React dependencies.
- [session.ts](src/session.ts) owns USB transactions, checks the controller identity, creates backups and verifies writes after restart. The device must still match the last read immediately before a write.
- [App.tsx](src/App.tsx) opens the start screen and loads the [workspace](src/Workspace.tsx) on demand. The workspace owns immutable drafts and undo history. [ui](src/ui/) contains the editors, input display and confirmation dialogs.
- [electron](electron/) serves bundled assets under the secure `vkb://unleashed/` origin. The renderer has no Node access. A narrow preload bridge exposes native capabilities.
- [native/usb-info.cpp](native/usb-info.cpp) reads a fixed set of USB capability strings on desktop. The helper refuses ambiguous matches and accepts only a VKB product ID and a fixed operation.
- [dev](dev/) contains the upstream tools used to trace the Gladiator control diagrams and locate their callouts from VKB’s fill-in charts. Only the resulting vector data is bundled.

## Exercise a change

Use `?demo` to load a simulated Gladiator EVO. The [controller examples](../docs/CONTROL-MAPS.md) cover other families. Add `&forget` to exercise manual re-selection after restart. `&look=left-omni` changes the illustration for layout testing. Demo writes stay in memory.

The [Windows utility interoperability test](../docs/FORMATS.md#windows-utility-interoperability) uses synthetic data and recorded file digests. To test directly with the [profile and macro exports](../docs/MACROS.md#windows-utility-interoperability) from that experiment, set `VKB_VENDOR_FIXTURE_DIR` to the folder containing `vendor-classic.cfg`, `vendor-classic-edit.cfg` and the matching pairs for `xt` and `xt2`. Include `vendor-xt2.mcr` and `vendor-xt2-edit.mcr` from the macro test. Run `npm run test:e2e -- vendor-profiles.spec.ts` after building. Set `VKB_VENDOR_XT2_REPORTS` separately to the 4,224-byte capture from the [simulated XT2 write](../docs/FORMATS.md#xt2-profile-writes-in-the-simulator) to replay it against the in-memory device. The test checks its digest before use. No vendor installation or hardware is needed for the default test.

For the optional XT2 readback check, set `VKB_VENDOR_XT2_READBACK` to the separate `.cfg` saved by VKBDevCfg after reconnecting the simulator and reading the updated primary slot. The test compares the recorded digest and every byte with the browser export. These fixture options use the specific synthetic profiles from the experiment.

Set `VKB_PROFILE_DIR` to an external directory of unmodified single-block `.cfg` and `.bak` profiles to include native-size round trips in both the unit and browser suites. Set `VKB_FIRMWARE_ZIP` to a local copy of the vendor’s v2.20.C firmware archive to exercise the image parser. These checks do not open hardware. See [format coverage](../docs/FORMATS.md).

Keep vendor software, private device captures and personal profiles outside version control. Test new binary fields with boundary values, lossless preservation of unrelated bytes and malformed inputs. Record the evidence and device family for new protocol commands. Mark settings derived only from static analysis as experimental.

## Move saved configurations

Use [Transfer library](../docs/PROFILES.md#transfer-a-library) in the profile library for offline migration between computers or between the web and desktop versions. The app verifies the ZIP in a worker. Each import adds the chosen profile and macro copies in one IndexedDB transaction, with new local IDs and no verification privileges.

## Desktop game profiles

[Move or edit desktop rules](../docs/PROFILES.md#transfer-game-rules) after setting up your local profiles. Rule transfers require 0.6.0 or later.

Connect the controller and save a named profile. In **Game profiles**, add the executable's file name, including the extension on Windows. Use **Choose game** to take the executable name from a file or a macOS app bundle. Start the game and choose **Test match** to check that name. After saving, **Test rules** shows the first match and other enabled matches. These checks never start a watcher or touch the controller.

Matching is case-insensitive. Move rules up to give them priority. An optional exit rule runs after all matched games close. Rules are stored per controller, and watching starts only when requested for the current session.

Use [Run in background](../docs/PROFILES.md#run-in-the-background) during detection or an active controller link. Desktop 0.16 adds tray and Session menu shortcuts to show the app and stop each activity.

On Windows, desktop 0.19 reads Unicode executable names in the current sign-in session. A failed or incomplete scan stops detection so an empty result cannot trigger an exit rule. Other signed-in sessions do not count. Rules match by name, so check for launchers or unrelated programs with the same name.

On Linux, use the native executable name or the Windows game’s `.exe` name for Wine or Proton. Detection checks the signed-in user’s executable names. For `.exe` rules, it also checks the first process argument of recognized Wine loaders when available. Some launchers hide or change that name. Verify the match before enabling automatic writes. File paths and process lists stay out of the saved rules.

Use the [controller switcher](../docs/PROFILES.md#switch-controllers) to open another controller. [Manage game detection](../docs/PROFILES.md#start-game-detection-on-several-controllers) checks and starts several controllers together. The desktop app shares process scans across controllers and handles matching actions in sequence. Closing a workspace stops its own watcher.

For [V20 onboard game rules](../docs/V20.md#switch-v20-slots-for-games), open **Game profiles** from an unchanged V20 USB read. This watcher accepts reviewed, stored slots only. Use **Keep watching and go home** to work on another controller while V20 detection runs. Return via **Open workspaces** or pause all watchers in **Manage game detection**.

For XT2 controllers with onboard profiles, choose **Read onboard profiles** first. In **Add rule**, pick a stored slot and choose **Verify slot**. This uses the [on-the-fly command](../docs/PROFILES.md#switch-the-running-profile) without an upload. Starting detection rechecks the reviewed slot contents. Before a switch the app also reads the target again, restores the transfer selector and checks the primary. The controller must be running slot 0 at that point. If an assigned slot changes, edit the rule and verify that slot again. If verification fails, check the USB inventory and the running slot in Diagnostics. A rule for slot 0 can restore the primary profile when all matched games close. Stopping detection leaves the currently running slot active.

For library profiles, the default action offers the matching profile for review. For automatic switching, first write, verify and save the desired profile on that controller. Profiles with changes to device interfaces, attached modules or unknown regions require review. The app checks every four seconds and requires two matching observations. Just before each automatic write or slot change, it checks that the same rule still wins. If that final check fails, detection stops without issuing the command. Edits, dialogs, recent writes and disconnected controllers prevent automatic writes. Each automatic write saves a local backup, restarts the device and checks the result. Games may need to reacquire the controller. Any process with a matching name can trigger a rule, so only enable automatic writes in a trusted environment.
