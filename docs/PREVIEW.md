VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop build below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.16

This release includes the changes from the 0.15 source tag. We stopped the 0.15 release before publication to correct the V20 radio group editor.

* **V20 correction** — If you changed a radio group in an older build, [check the number, master and alternate flags against your backup](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions). The old editor could change all three together. Group and flag edits are now independent. Select one startup master for a group with one undoable action. Alternate latches have three reset sets and an Off option.
* **V20 curve switches** — Check Crv1 switches edited in older previews against your backup. Crv1 has three packed targets. Earlier versions showed Crv2’s two pairs instead. Copy protection and review now include all three targets. Relative axes, deadzone switches and fixed-position buttons expose their target fields. GTR and GTR2 offer all four pulse multipliers.
* **Searchable help** — Press **F1** or choose **Help** to find instructions for your current tool. The guides work offline in the desktop app.
* **Small screens** — Use the SCG grip diagram on phones and tablets. Choose a marker, check its assignment and edit the button or axis.

* **Ubuntu and Debian** — Install a [Debian package](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/LINUX.md) for Intel/AMD or 64-bit Arm. It includes a desktop launcher, a VKB HID access rule and an AppArmor profile for the installed executable. Ubuntu 24.04 can block the portable build. Leave sandboxing enabled.
* **Desktop sessions** — Choose [Run in background](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#run-in-the-background) during a controller link or game detection. Use the tray or Session menu to return or stop an activity. Starting the app again brings back the existing window.
* **Throttle frames** — [Copy whole sets or only measured positions and widths](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DETENTS.md#reuse-stops-across-profiles) between open profiles. Review the effect on each set, undo the paste together and retain per-game button events when moving measurements.
* **TECS files** — [Open, edit and export a detent database](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DETENTS.md#manage-a-tecs-database). The offline editor adds named sets for the VKBDevCfg 0.94.52 layout. The file formats remain experimental. The original hardware detents and names stay protected on IDs `013D` through `013F`.
* **Upgrading from older previews** — If you used V20 **Invert output** on 0.10 or earlier, review both direction flags. Previous versions changed **Reverse source data** instead.

### Updating an existing desktop app

In 0.4 through 0.14, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download. To switch from a Linux archive to the Debian package, download the matching `.deb` below.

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
