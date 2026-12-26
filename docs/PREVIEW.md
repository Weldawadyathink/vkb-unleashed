VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop build below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.18

* **USB connections** — If a transfer times out, the app closes the session and waits for pending USB work to finish or the device to disconnect. Keep your draft open and use **Review → Reconnect** to verify stored settings against the original controller. Check [firmware recovery](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md) if an update was interrupted.
* **USB interfaces** — [Inspect authorized VKB devices](https://weldawadyathink.github.io/vkb-unleashed/?usb) without opening a controller or sending reports. The app checks full report sizes for configuration, recovery and link output. [Open a saved descriptor](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#inspect-usb-interfaces) offline. New JSON exports omit names and item strings.
* **Profile backups** — Open a VKB `.bak` directly or compare it with the current profile. Save an edited copy as a `.cfg`. Browser tests now cover [28 real profiles and two backups](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md#evidence), including a 2,048-byte XT PRO example.
* **Controller tester** — [Filter virtual joysticks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/TESTER.md#multiple-joystick-reports) by report ID. The tester distinguishes repeated axis, button and hat names in live readings, replay and event exports. USB mode handles up to 512 buttons. If one input stream stops, its trace leaves a gap.
* **Gunfighter and pedals** — Open early XT2 BlackBox, Gladiator NXT and EVO OT files with a variable header prefix. [Set up differential braking with an existing grip lever](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/LINK.md#use-a-brake-lever), including brake outputs 9–16 on a configured virtual controller. This mode leaves calibration and buttons untouched.
* **Linked controllers** — Use [two open workspaces](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/ZLINK.md#reuse-an-open-controller) for T-Link or Z-Link. [Check a saved controller pair](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/ZLINK.md#check-a-saved-controller-pair) from VKB-Link.ini or zLink2.ini and export the four model fields.
* **Button assignments** — [Follow Shift, ButtonS, ButtonX and ButtonM](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#follow-a-modifier-to-its-output) to their output lines and inspect modal switch references. If you used automatic Shift assignments before 0.17, check for [overlapping destinations](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#shared-output-lines).

### Check older V20 profiles

* Review **Toggle**, **ButtonS** and **ButtonCS** assignments to 128. VKBDevCfg reads this target as zero and can also reverse the Toggle Slave flag. For versions before 0.18, compare [ButtonCS, ButtonD and complementary switch edits](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) with an original backup. Selecting a new value in these fields could clear other bits in the same byte. Check cyclic switches that reach button 128 or use Reverse. The editor flags these settings and preserves the stored bytes until you edit them.
* For versions before 0.16, compare [radio groups and Crv1 switches](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) against an original backup. Older previews could change related fields. For 0.10 and earlier, check both axis direction flags if you edited **Invert output**.

### Updating an existing desktop app

In 0.4 through 0.17, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download. To switch from a Linux archive to the Debian package, download the matching `.deb` below.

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
