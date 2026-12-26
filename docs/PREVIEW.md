VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop archive below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.14

* **Throttle safeguard** — USB product IDs `013D`, `013E` and `013F` appear in configurators with incompatible detent formats. This build preserves the original table and set names when writing other settings. [Check the layout notes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BLOCK-GLOBAL.md#54-detents-0xb000xdb1) before editing a file from those devices. In previous previews avoid writing detent changes on these three IDs.
* [Try the V20 example](https://weldawadyathink.github.io/vkb-unleashed/?demo=v20) and follow the two-button chord from the contacts to its Boolean rule and light. [Print or export assignments](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#print-or-export-assignments) with separate physical, virtual and logical layers.
* Keep [game binding sheets](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md) for 32 axes and three layers of 128 contacts. Notes on extra axes survive a move to a smaller profile. Sheets with actions on axes 17–32 require version 0.14 or later.
* [Watch live V20 buttons](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#watch-button-layers) to find controls and check reported inputs against the draft lighting conditions. Automatic selection and lighting highlights pause when the running profile changes. An invalid inverted trigger no longer appears active.
* Edit the [shared V20 macro bank](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-a-v20-macro-bank), inspect key and timing changes before writing and optionally include the bank in a verified all-slot backup. The profile and macro bank have independent saves and undo histories.
* [Run read-only controller checks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#check-the-controller) with optional checks of every stored slot, the unit inventory and the shared macro bank. Save a reduced report for troubleshooting. New USB paths have been tested with simulated devices only.
* **Upgrading from 0.10 or earlier** — Review both V20 axis direction flags if you used **Invert output**. That control previously edited **Reverse source data**. Existing profiles are unchanged.

### Updating an existing desktop app

In 0.4 through 0.13, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download.

### Also included

* [Transfer profiles and macro banks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#transfer-a-library) in a local ZIP and [replay input recordings](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#replay-a-recording) offline.
* [Use multiple controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#switch-controllers) with separate drafts, undo history and desktop game rules. Switch between stored XT2 profiles, or use a game rule to activate a reviewed slot.
* Follow guided calibration steps, measure noise across several axes and tune deadzones together. Try [Z-Link](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter&tab=zlink) to route controls between two VKB devices.
* Edit [Classic and XT files](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md), configure SEM and STEM switch positions and export [MobiFlight definitions](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MOBIFLIGHT.md).

### Choose a download

| Computer | Filename ending | After extracting the archive |
| --- | --- | --- |
| Windows, Intel or AMD | `windows-x64.zip` | Open `VKB Unleashed.exe` in the extracted folder. |
| Windows on Arm | `windows-arm64.zip` | Open `VKB Unleashed.exe` in the extracted folder. |
| Mac, Apple Silicon (M-series) | `macos-arm64.zip` | Move `VKB Unleashed.app` to Applications. |
| Mac, Intel | `macos-x64.zip` | Move `VKB Unleashed.app` to Applications. |
| Linux, Intel or AMD | `linux-x64.tar.gz` | Run `./"VKB Unleashed"` from the extracted folder. |
| Linux, 64-bit Arm | `linux-arm64.tar.gz` | Run `./"VKB Unleashed"` from the extracted folder. |

Keep the extracted files together. Use [Linux device permissions](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/app/README.md#linux-device-permissions) if USB access is missing. The Mac apps are ad hoc signed. These previews have no publisher signature or Apple notarization. Your operating system may block them. The static web version works without installation. Compare the downloaded archive with its entry in `SHA256SUMS.txt` to check for corruption.

### Before connecting

* Start with the [simulated controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md). Never write a demo's calibration to your controller.
* The main editor targets 4 KiB NJoy32 XT2 configurations. Hardware, firmware and attachment combinations vary. The standalone tester can inspect input from devices the editor cannot configure.
* [Back up the original configuration](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md) and any macro bank before making changes. Standard writes restart the controller. Wait for verification after reconnecting. V20 offers a separate restart and reconnect check.
* Many settings and maintenance commands have only been tested in simulation. [Firmware updates](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md) are experimental and have no physical-device validation. Keep official recovery tools available. Firmware files are supplied separately.

[Project and instructions](https://github.com/Weldawadyathink/vkb-unleashed) · [Report a problem](https://github.com/Weldawadyathink/vkb-unleashed/issues)
