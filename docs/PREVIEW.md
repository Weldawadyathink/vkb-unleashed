VKB Unleashed is an independent preview for VKB flight controllers. [Try it in your browser](https://weldawadyathink.github.io/vkb-unleashed/) or download a desktop build below. Both versions support profiles, the control map, assignments, curves, detents, macros, lighting, calibration, diagnostics, T-Link and testing. Desktop adds process-based game profiles and direct PDF export.

### What’s new in 0.26

* Check [return to centre on both Gladiators](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#check-return-to-centre) with two three-second samples. Compare each axis with its own resting position and export the readings. [Try the paired demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual).
* Follow [calibration for the selected hand and sensors](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#guided-calibration). Recognized Space Combat profiles identify the stick axes, base wheel, grip twist and A1 mini-stick. Calibration remains experimental.
* Review [V20 raw bytes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#inspect-the-raw-bytes) and see which records a restore affects. Keep the original binary backup. V20 file exchange still has known compatibility problems.
* Compare [XT2 profile writes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md#xt2-profile-writes-in-the-simulator) and [macro transfers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MACROS.md#windows-utility-interoperability) with VKBDevCfg 0.94.52. These tests use simulated USB controllers.

**Check assignments entered in older versions.** Typing an unsupported number could leave a partial value. For example, typing 128 into a joystick button field could select 12. Confirm a new button number or macro time with Enter or Tab. Use **Auto** on line 128 for joystick button 128.

### Changes in 0.25

* [Connect two Gladiators](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#dual-gladiators) from Home in either order. [Try both upright EVOs](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual) and check the extra rapid-fire triggers, spring-loaded switches and rotary encoders. [Check axis travel](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#check-travel-on-both-sticks) and save a snapshot of both input checks.
* [Compare button assignments by contact](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#compare-controls) across Shift layers. [Compare axes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#compare-the-axes) and copy selected directions, deadzones, independent curves or ordinary button numbers into the other draft. Review and undo changes together. Each stick keeps its own calibration.
* [Back up both sticks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#back-up-both-gladiators) with reported slots and optional macro banks. Save both drafts or both original files separately. Importing from the opposite hand now starts with all sections unchecked.
* On compatible XT2 controllers, use **Check device → [Check primary slot](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#check-the-primary-before-writing)** to compare slot 0 with your last read. A failed check clears the previous comparison.
* [Navigate changed bytes](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DEVICE.md#inspect-changes) by address or keyboard in the read-only **Block map**. Compare the original and draft values in binary and hexadecimal. Trigger and brake thresholds have their own labels.
* [File tests with VKBDevCfg 0.94.52](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FORMATS.md#windows-utility-interoperability) reproduced edited Classic, XT and XT2 files byte for byte using a simulated USB controller.

**V20 file compatibility** · Keep **Original .bin** from your controller. In a [simulated USB test](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#v20-file-compatibility), V20 .cfg exchange with VKBDevCfg-C 0.93.89 and 0.94.52 failed in both directions. Keep vendor backups separately. Use **Export** for your draft. **Save as** makes a converted copy and leaves edits marked unsaved.

### Before using onboard profiles

**Use 0.24 or later for multi-slot XT2 controllers.** In earlier builds an interrupted USB session could leave a spare selected. A write intended for the primary could replace that spare, even when the profiles initially matched. If an earlier write failed verification, [compare both profiles with your backups](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#check-the-primary-before-writing). Close other configuration utilities before connecting.

This preview selects and checks the primary before a write and again after restarting. It covers manual writes, section masks, desktop game changes and reconnecting after an interrupted write. Recovery archives, calibration, module discovery, factory resets and normal-mode firmware preparation also check the primary. These checks passed on simulated devices. Physical behavior still needs confirmation.

### Changes in 0.24

* [Check both Space Combat grips](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#check-both-grips). Track press and release separately for every physical contact. A tap counts even if the display has already returned to rest.
* [Open both Gladiators from files or a backup ZIP](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#open-both-gladiator-profiles). Review assignments and [print both hands together](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md#both-gladiator-binding-sheets) with separate actions for each Shift layer.
* [Copy response gains between controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#copy-a-curve-between-sticks), including V20, while keeping independent calibration and sensor assignments. If you used **Copy and assign** in an earlier preview, check [curves used only by a button](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#button-controlled-curves) against your backup. Older builds could treat those slots as free.
* Device info shows Mk2 and Mk3 revision markers when reported over USB.

### Also included since 0.22

The 0.23 desktop release was held for the primary profile fix. This build includes the paired controller tools and imports from that preview.

* [Try Dual Gladiators](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual). Open both Space Combat grips, test each hand, jump from a button or axis to the right editor, and save a ZIP containing both original profiles. Use **Switch controller → Open another** for the second stick, then **Switch controller → Dual Gladiators**.
* [Match the controls to your hardware](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/CONTROL-MAPS.md#match-the-installed-grip-and-base). Set a Standard, Premium or custom grip and select original NXT or NXT EVO base controls independently. Left grips in a later module slot are now recognized.
* [Bring DCS World bindings into a sheet](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md#import-dcs-world-bindings). Preview joystick differences, choose where ambiguous actions belong and review removed defaults. Importing a file runs no Lua code.
* [Transfer VKBDevCfg diagram labels](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BINDINGS.md#transfer-vkb-diagram-labels) by physical contact and Shift layer. These notes stay separate from controller and game settings.

Dual input tests use simulated devices. The grip layout is a visual aid. Verify physical assignments, and keep a separate backup for each stick, including other slots and macros.

### Changes in 0.22

* [Back up several libraries](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#back-up-several-libraries) in a single ZIP. Move saved profiles, macro banks, V20 copies and game binding sheets together. Preview each group and restore copies without overwriting local files.
* [Switch between controllers](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#switch-controllers) with separate V20 drafts. On desktop, choose **Keep watching and go home** to monitor a game on one V20 controller while you work with another.
* Desktop checks the primary and destination profiles again before an automatic XT2 or V20 slot change. On earlier builds, [stop detection before changing any stored profiles](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#start-game-detection-on-several-controllers) and review your rules again.
* Both Mac downloads now build the USB helper for the same macOS 13 minimum as the app. Earlier helpers could require macOS 15. We have not tested physical USB access on macOS 13 or 14.

### Before editing an older profile

If you edited **POV hats** on firmware 1.8x in desktop 0.20 or earlier, compare the type, axes and first button with an untouched backup. Those files can use a [different hat layout](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DEVICE.md#earlier-hat-formats). The new editor leaves uncertain fields alone. It cannot reconstruct settings changed by an earlier edit.

If you copied, moved, swapped or pasted physical lines before 0.20, [check both Shift destinations](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/BUTTONS.md#copy-between-workspaces). Some defaults could keep the old line number.

### More changes since 0.20

* [Check a profile](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#check-a-profile) from **Device report** or V20 **Report**. Examine the original or draft, filter to new conflicts, jump to unlisted values and export filtered results without including the file name or raw profile.
* [Open several files at once](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/PROFILES.md#open-several-files-from-home). Select profiles, backups, macro banks or a profile ZIP on the home screen. Dropping a library or recovery ZIP opens its own preview. Check items before saving local copies.
* [Review button ranges](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/DEVICE.md#button-lines-and-mouse-sources) for hats, check overlaps and open the corresponding button editor. Experimental XT2 **Buttons P** uses an inferred 2.21.3 cutoff. Later mouse outputs expose **Mouse source** from 2.22.5.
* [Identify historical firmware](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/FIRMWARE.md#identify-an-older-package). The offline guide recognizes 73 older images and 51 ZIP or RAR packages. Installation and recovery refuse these files. USB product 0911 joins 0912 and 0913 as an identification-only bootloader.

### Highlights from 0.20

* Check [joystick outputs 9–16](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/AXES.md#outputs-916) during setup, calibration and brake tests. V20 can [watch axis travel](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#watch-axis-travel) against saved bindings.
* [Classic macro banks](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/MACROS.md#check-the-timing-format) retain their timing format. Check the preview before converting it.

### Check older V20 profiles

* Review **Toggle**, **ButtonS** and **ButtonCS** assignments to 128. VKBDevCfg reads this target as zero and can also reverse the Toggle Slave flag. For versions before 0.18, compare [ButtonCS, ButtonD and complementary switch edits](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) with an original backup. Selecting a new value in these fields could clear other bits in the same byte. Check cyclic switches that reach button 128 or use Reverse. The editor flags these settings and preserves the stored bytes until you edit them.
* For versions before 0.16, compare [radio groups and Crv1 switches](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/V20.md#edit-button-functions) against an original backup. Older previews could change related fields. For 0.10 and earlier, check both axis direction flags if you edited **Invert output**.

### Updating an existing desktop app

In version 0.4 or later, choose **App updates → Include preview releases → Check for updates → Download and verify**. You can enable a daily check. [Install the archive manually](https://github.com/Weldawadyathink/vkb-unleashed/blob/master/docs/UPDATES.md) after finishing controller operations. Versions before 0.4 need a manual download. To switch from a Linux archive to the Debian package, download the matching `.deb` below.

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
