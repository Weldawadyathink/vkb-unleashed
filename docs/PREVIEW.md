VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop build below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### Check Shift assignments copied in earlier versions

If you copied, moved, swapped or pasted physical button lines in a Classic, XT or XT2 profile, [check both Shift destinations](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#copy-between-workspaces). Some files store the button’s own line as the default. Previous versions could leave that line number behind, so pressing Shift sent the old button. This release keeps those defaults with the new line. It leaves existing files unchanged.

### What’s new in 0.20

* **Extra joystick axes** — Check [outputs 9–16](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#outputs-916) during setup, calibration and pedal tests. The input monitor keeps separate plots and statistics for each joystick report.
* **V20** — [Watch live axis travel](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#watch-axis-travel) against the saved bindings. Measurements clear on a slot change. The button editor distinguishes **Line off** from **No function**.
* **Classic macros** — [Edit older timing sets](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MACROS.md#check-the-timing-format), keep the format in the library and preview a conversion before accepting it. Experimental Classic transfers on firmware 1.82 through 1.98.6 compare two reads and preserve reserved data.
* **Stored settings** — Fields outside the editor’s supported choices or ranges are marked. Check them before replacing them, particularly on older firmware.

### Also new since 0.18

* **Move a collection of profiles** — In **Profile library → Transfer library → Import**, [select a folder or individual files](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#bring-in-vkb-files-from-a-folder). Preview Classic, XT and XT2 profiles, backups and macro banks. Choose **Select VKB files** for compressed profile downloads, including 14 public VKB examples checked against the originals.
* **V20 library** — [Move V20 copies between computers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#transfer-a-v20-library) in a separate ZIP or open several V20 files together. Imported copies are for offline editing and comparison. They cannot authorize controller restores.
* **Button assignments** — [Follow V20 Shift and SubShift combinations](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#follow-a-modified-button) to the affected virtual function or logical output. Trace a destination back to its contacts and check for unreachable lines.
* **Input monitor** — See [high-resolution POV angles](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#high-resolution-pov-hats) and raw values. Export the USB layout with a capture and open both in Replay.
* **Windows game rules** — Match Unicode game names in the current Windows session. A failed process scan stops game detection without applying the exit rule.
* **Large libraries** — Faster controller checksums and duplicate checks. The importer compares the original bytes before skipping a copy.

### Check older V20 profiles

* Review **Toggle**, **ButtonS** and **ButtonCS** assignments to 128. VKBDevCfg reads this target as zero and can also reverse the Toggle Slave flag. For versions before 0.18, compare [ButtonCS, ButtonD and complementary switch edits](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) with an original backup. Selecting a new value in these fields could clear other bits in the same byte. Check cyclic switches that reach button 128 or use Reverse. The editor flags these settings and preserves the stored bytes until you edit them.
* For versions before 0.16, compare [radio groups and Crv1 switches](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) against an original backup. Older previews could change related fields. For 0.10 and earlier, check both axis direction flags if you edited **Invert output**.

### Updating an existing desktop app

In 0.4 through 0.19, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download. To switch from a Linux archive to the Debian package, download the matching `.deb` below.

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
