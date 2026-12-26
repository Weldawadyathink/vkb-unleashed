VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop archive below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.8

* Make [binding sheets](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md) for your games. Save and print a table or export an annotated SCG control map as a PNG.
* [Copy button assignments, Boolean records and LED rules](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#copy-between-workspaces) between open profiles. Review the changes before pasting and undo the whole range together.
* [Move a macro sequence between banks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MACROS.md#copy-a-sequence-between-banks) with internal calls and timing checks. Existing sequences keep their press and release timings.
* [Scan NXT modules](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#scan-connected-nxt-modules), compare their addresses with stored settings and check the profile after restart. Auto-configuration remains a separate action.
* Check [sensor and bus errors](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#sensor-and-bus-errors) using one-time sensor samples or a live stream. The monitor now distinguishes missing sensor samples from zero errors and shows peak and average readings.
* [Identify firmware by physical features](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md#identify-by-hardware) and check the profile format again after restart. Experimental Classic and XT updates require matching USB metadata and a supported bootloader.
* [Inspect an unverified legacy read](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md#inspect-an-unverified-legacy-read) offline after two identical transfers. The device disconnects before opening this copy.

### Updating an existing desktop app

In 0.4 through 0.7, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download.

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
