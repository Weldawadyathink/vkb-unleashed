VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop archive below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.9

* [Choose a game and test its rules](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/app/README.md#desktop-game-profiles) on desktop, including macOS app bundles and common Wine or Proton process names on Linux. A shared scan serves all armed controllers. Automatic rules check again before writing or switching a slot.
* [Start game detection on several controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#start-game-detection-on-several-controllers) from the controller switcher. Check profile compatibility and slot approvals together, then stop all watchers in one place.
* Open [panel diagrams](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#panel-diagrams) for GNX modules, STECS throttles and inserts, and supported Gunfighter and SCG-M grips. Press a control to see its output. Click through to edit it, or print a [binding sheet](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md) for a game layer.
* [Set up differential brakes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/LINK.md#differential-brakes) with a preview of both sides. Try the [T-Rudder simulation](https://weldawadyathink.github.io/vkb-unleashed/?demo=rudder&tab=link) before editing a profile.
* Configure SPI2 LED chains up to 64 lights in the main editor and edit the separate [V20 port settings](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#configure-the-controller-and-hats) offline.
* Stop game detection before calibration and save pending macro changes before a factory reset.

### Updating an existing desktop app

In 0.4 through 0.8, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download.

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
