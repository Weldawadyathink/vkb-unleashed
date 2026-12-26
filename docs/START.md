# Getting started

Use **Try the demo** to practice with a simulated stick or the arrow beside it to [choose a different controller](CONTROL-MAPS.md#try-a-simulated-controller). A demo has sample settings. Always start from a read of your own unit before you write to it.

## Connect a controller

1. Plug the controller directly into USB. Close any other configuration utilities. Use the desktop app or a desktop version of Chrome or Edge over HTTPS or localhost. On Linux, check [device permissions](LINUX.md#linux-usb-access).
2. Choose **USB format**. XT2 is the default for a 4,096-byte profile. Use **Detect from USB** to check the generation or [match the size of your backup](FORMATS.md). Classic and XT support is experimental. For V20 choose the [two-record editor](V20.md#read-and-back-up-a-controller).
3. Select **Connect controller** and pick the device. Grant access to one unit at a time. After a restart you might need to choose the same unit again.
4. Open **Diagnostics** and choose [Run read-only checks](CHECKS.md) to verify repeated reads and input reports. Keep a separate file backup of the original profile and any [macro bank](MACROS.md) before changing settings.

For a left and right Space Combat grip, choose **Connect two Gladiators** on Home. Select the sticks one at a time, then **Open in Dual Gladiators** to [check both hands](CONTROL-MAPS.md#dual-gladiators). You can also use **Switch controller → Connect opposite grip** from an open Gladiator. Follow the [first check with two Gladiator EVOs](CHECKS.md#first-check-with-two-gladiator-evos) before changing settings.

On XT2 devices that support multiple profiles, choose **Check device → [Check primary slot](PROFILES.md#check-the-primary-before-writing)** before editing if another program might have left a spare selected.

To monitor inputs without reading a configuration, use the [controller tester](TESTER.md) on Home. The tester can also replay a recording.

If a device is missing, use [USB interfaces](TESTER.md#inspect-usb-interfaces) on Home to see which reports the operating system exposes. If a USB transfer times out, the app ends that session. Keep your draft open or export a copy. A pending transfer can block the same interface until the operating system finishes it or the controller disconnects. After a profile change, use **Review → Reconnect** to confirm the original unit and compare settings before trying another write. If an update was interrupted, follow [firmware recovery](FIRMWARE.md) before taking further action.

## Identify an axis or button

In [Quick setup](AXES.md#quick-setup), choose **Clear ranges** and move one control. Select its moving output to see direction and deadzones. Open the axis name for advanced settings. Meters show current device values until you write and restart.

Use the [control map](CONTROL-MAPS.md) to select a control or press it on your device. Check whether a shift layer is active. Follow the assignment into [Buttons](BUTTONS.md) to change the output. To record what the game does with the button, use [Binding sheets](BINDINGS.md).

## Save, compare and write

**Open a profile** reads local files without touching USB. Keep an original copy outside the application. The [profile library](PROFILES.md) stores local copies and recovery backups. [Transfer a library](PROFILES.md#transfer-a-library) to move profiles and macro banks between a browser and desktop or to another computer. Keep the ZIP private.

Edits to the profile stay in your draft until you write them. Select **Review** to inspect the exact changes. Check keyboard, mouse, system commands and output mappings before accepting any imported settings. Wait for the controller to restart and verification to finish. Calibration, linking and temporary lighting tests can operate on a connected controller separately from writing the draft.

## Use multiple controllers

Select the controller name in the sidebar and choose [Open another](PROFILES.md#switch-controllers). Each workspace has separate edits and undo history. Choose a controller name to return to it. Save your work before closing the app.

## Use the app offline

The desktop app includes the editor and this guide. In a supported browser, choose [Offline use](OFFLINE.md) at the bottom of Home to save a local copy. For desktop releases, see [App updates](UPDATES.md).

Press **F1** in a supported editor or open **Help** for instructions on the current tool. Search by action, product, file extension or setting. Searches stay on this computer.

## Hardware coverage

The original project tested configuration reads, writes and restoration with Gladiator EVO R and Omni L on firmware 2.20.C. Many other features rely on file tests and simulated devices. Review [compatibility and verification](STATUS.md) before working with unfamiliar hardware. You can [share a read-only observation](CHECKS.md#share-an-observation) without including the profile or controller identifiers.
