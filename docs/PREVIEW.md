VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop archive below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.7

* Give switches and contacts [local names](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#give-controls-local-names) by pressing them. Review and transfer the names between computers without changing the controller profile.
* [Trace Boolean connections](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#boolean-logic), test truth tables and preview a copy, move or swap. Check the new warnings for loops, overlapping outputs and missing references. The editor also corrects several input positions, counter modes and timing options.
* [Build longer keyboard macros](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MACROS.md#build-a-keyboard-sequence) with measured pauses or manual shortcuts. The builder links rows, flags existing uses and previews the duration. **Undo** reverses the entire edit.
* [Host modifiers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/ZLINK.md#send-modifiers-from-the-computer) in Z-Link send Shift and SubShift to a single controller. Use on-screen switches and focused keys. Desktop adds optional [local simulator input](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/ZLINK.md#local-simulator-input-on-desktop) for one session. Any program on the same computer can send modifiers while this option is running.
* [Mini-stick switches](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#mini-stick-switching) adapt to the profile firmware. Hats have separate vertical and horizontal inversion. The control map better protects custom assignments, paired encoder contacts and lines used by LED events.
* The experimental [V20 file editor](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md) adds paired encoders, generators, axis routing, zones, thresholds, more button functions, USB settings and four hats. V20 hardware access remains read-only.
* On the web, [save a verified offline copy](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/OFFLINE.md) to use the editor without a network connection. Close the app’s tabs after saving your work to activate an available web update.

### Updating an existing desktop app

In 0.4 through 0.6, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download.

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
* [Back up the original configuration](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md) and any macro bank before making changes. Writes restart the controller. Wait for the app to verify it after reconnecting.
* Many settings and maintenance commands have only been tested in simulation. [Firmware updates](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md) are experimental and have no physical-device validation. Keep official recovery tools available. Firmware files are supplied separately.

[Project and instructions](https://github.com/Weldawadyathink/vkb-unleashed) · [Report a problem](https://github.com/Weldawadyathink/vkb-unleashed/issues)
