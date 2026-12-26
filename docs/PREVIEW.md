VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop build below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.17

* **Firmware guide** — [Identify your hardware or check files offline](https://weldawadyathink.github.io/vkb-unleashed/?firmware). The catalog recognizes the 2.20.C ZIP and 161 images, including renamed files. The 50 archived V20 images are for identification only. The app refuses to install them.
* **USB checks** — Conflicting generation, firmware or slot information now stops transfers. [Refresh device information](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CHECKS.md#usb-information-disagrees-with-the-profile) before retrying. The firmware chooser asks for a hardware match when the same product ID can describe several setups.
* **Controller links** — T-Link, Z-Link and host modifiers stop on supported XT2 controllers when the target reports a switch away from slot 0. Z-Link also checks its source. Check for held controls before restarting a link.
* **Profile names** — [Import VKB-ProfileID.ini and zconfig names](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DEVICE.md#profile-names-and-ids). Use a name when saving a library copy or identifying a slot. Labels stay on this computer. Changing a profile’s numeric ID is a separate edit.
* **VKB-Link** — [Move keyboard bindings](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/ZLINK.md#move-keyboard-bindings-from-vkb-link) through INI files. Save routes for each controller and start each link explicitly. Keys work while the app has focus.
* **Controller tester** — [Save a plot as PNG or download axis samples and button events as CSV](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#save-plots-and-events). See ranges and gaps for up to eight traces during live use or replay.
* **Buttons and lighting** — Edit [Classic lighting](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/LIGHTING.md#classic-lighting) and see which switches belong to a [Synchronize](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#synchronize-switches) group. Try a temporary light on V20 without writing a profile.
* **Shared outputs** — Automatic Shift assignments now leave [ButtonX and ButtonM ranges](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#shared-output-lines) alone. If you used both in an older preview, check for shared destinations.
* **V20 profiles** — [Copy ranges of buttons, Boolean rules or light events](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#copy-a-range), import individual Shift routes from older profiles and review the affected bytes. Shift 0 and SubShift now show controls for the active mode.

### Check older V20 profiles

* Review **Toggle** and **ButtonS** assignments to 128. VKBDevCfg reads this target as zero and can also reverse the Toggle Slave flag. Check cyclic switches that reach button 128 or use Reverse. The editor flags these settings and preserves the stored bytes until you edit them.
* For versions before 0.16, compare [radio groups and Crv1 switches](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) against an original backup. Older previews could change related fields. For 0.10 and earlier, check both axis direction flags if you edited **Invert output**.

### Updating an existing desktop app

In 0.4 through 0.16, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download. To switch from a Linux archive to the Debian package, download the matching `.deb` below.

### Also included

* [Transfer profiles and macro banks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#transfer-a-library) in a local ZIP and [replay input recordings](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#replay-a-recording) offline.
* [Use multiple controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#switch-controllers) with separate drafts, undo history and desktop game rules. Switch between stored XT2 profiles, or use a game rule to activate a reviewed slot.
* Follow guided calibration steps, measure noise across several axes and tune deadzones together. Try [Z-Link](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter&tab=zlink) to route controls between two VKB devices.
* Edit [Classic and XT files](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md), configure SEM and STEM switch positions and export [MobiFlight definitions](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MOBIFLIGHT.md).

### Choose a download

| Computer | Filename ending | Installation |
| --- | --- | --- |
| Windows, Intel or AMD | `windows-x64.zip` | Open `VKB Unleashed.exe` in the extracted folder. |
| Windows on Arm | `windows-arm64.zip` | Open `VKB Unleashed.exe` in the extracted folder. |
| Mac, Apple Silicon (M-series) | `macos-arm64.zip` | Move `VKB Unleashed.app` to Applications. |
| Mac, Intel | `macos-x64.zip` | Move `VKB Unleashed.app` to Applications. |
| Debian or Ubuntu, Intel or AMD | `linux-x64.deb` | Install with your package manager. |
| Debian or Ubuntu, 64-bit Arm | `linux-arm64.deb` | Install with your package manager. |
| Linux, Intel or AMD | `linux-x64.tar.gz` | Run `./"VKB Unleashed"` from the extracted folder. |
| Linux, 64-bit Arm | `linux-arm64.tar.gz` | Run `./"VKB Unleashed"` from the extracted folder. |

For portable builds, extract all files and keep them together. Use [Linux device permissions](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/app/README.md#linux-device-permissions) if USB access is missing. The Mac apps are ad hoc signed. These previews have no publisher signature or Apple notarization. Your operating system may block them. The static web version works without installation. Compare the downloaded archive with its entry in `SHA256SUMS.txt` to check for corruption.

### Before connecting

* Start with the [simulated controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md). Never write a demo's calibration to your controller.
* The main editor targets 4 KiB NJoy32 XT2 configurations. Hardware, firmware and attachment combinations vary. The standalone tester can inspect input from devices the editor cannot configure.
* [Back up the original configuration](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md) and any macro bank before making changes. Standard writes restart the controller. Wait for verification after reconnecting. V20 offers a separate restart and reconnect check.
* Many settings and maintenance commands have only been tested in simulation. [Firmware updates](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md) are experimental and have no physical-device validation. Keep official recovery tools available. Firmware files are supplied separately.

[Project and instructions](https://github.com/Weldawadyathink/vkb-unleashed) · [Report a problem](https://github.com/Weldawadyathink/vkb-unleashed/issues)
