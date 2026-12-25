VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop archive below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.4

* Open [multiple controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#switch-controllers) and move between them without losing drafts, undo history or active game rules.
* Choose **App updates** on desktop to check GitHub, download the matching archive and verify its size and SHA-256. Daily checks are optional. [Installation is manual](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md).
* Follow guided calibration steps, measure noise across several axes and tune deadzones together. Expanded grip maps include SCG-M and SCG-U.
* Read an experimental [V20 configuration pair](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md) or edit it offline. Writing this format to USB is disabled.

### Also included from 0.3

* Try [Z-Link](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter&tab=zlink) to route controls between two VKB devices. T-Link can check the target’s advertised support.
* Switch between stored XT2 profiles, or use desktop game rules to activate a reviewed slot on the fly. The editor keeps its draft.
* Assign consecutive buttons by pressing controls in order, configure SEM and STEM switch positions and export [MobiFlight definitions](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MOBIFLIGHT.md).
* Edit macro banks directly from the home screen. The profile editor also supports [Classic and XT files](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md). Older hardware support is experimental.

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
* [Back up the original configuration](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md) and any macro bank before making changes. Writes restart the controller. Wait for the app to verify it after reconnecting.
* Many settings and maintenance commands have only been tested in simulation. [Firmware updates](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md) are experimental and have no physical-device validation. Keep official recovery tools available. Firmware files are supplied separately.

[Project and instructions](https://github.com/Weldawadyathink/vkb-unleashed) · [Report a problem](https://github.com/Weldawadyathink/vkb-unleashed/issues)
