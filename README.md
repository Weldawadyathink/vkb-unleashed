# VKB Unleashed

An independent web and desktop configurator for VKB flight controllers. Edit a local profile, see what the buttons and axes send, and review each change before writing to a controller.

[Open the web app](https://weldawadyathink.github.io/vkb-unleashed/) · [Download for Apple Silicon](https://github.com/Weldawadyathink/vkb-unleashed/releases/download/v0.25.0/VKB-Unleashed-0.25.0-macos-arm64.zip) · [Choose a desktop download](https://weldawadyathink.github.io/vkb-unleashed/?downloads) · [All releases](https://github.com/Weldawadyathink/vkb-unleashed/releases) · [Research and pilot’s guide](https://weldawadyathink.github.io/vkb-unleashed/guide/)

[Try two upright Gladiators together](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual) · [First check with two Gladiator EVOs](docs/CHECKS.md#first-check-with-two-gladiator-evos) · [Back up both sticks](docs/PROFILES.md#back-up-both-gladiators)

> **Before writing to a controller with onboard profiles**
> Use an updated copy of the web app or desktop 0.24 or later. With an older build, a previous USB session could leave a spare slot selected. A write intended for the primary could replace the spare, even if both had identical settings. [Check your profiles and backups](docs/PROFILES.md#check-the-primary-before-writing).

## Get started

Use **Help** or press **F1** to search the [getting started guide](docs/START.md) and instructions for the current editor. The desktop app includes the guides. On the web, save the app for offline use to keep them available without a connection.

1. Choose **Try the demo** to explore a simulated Gladiator EVO, use its arrow to [choose another model](docs/CONTROL-MAPS.md), or **Open a profile** to work with a [Classic, XT or XT2](docs/FORMATS.md) `.cfg` or raw `.bin`. Two-record [V20 files](docs/V20.md) open in a separate experimental editor with an [offline demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=v20).
2. To connect via USB, use the desktop app or a desktop browser with WebHID on HTTPS or localhost. Close other configuration tools first. For older controllers, choose **USB format** and match your existing backup size. On Linux, see [installation and device permissions](docs/LINUX.md).
3. Save the original as a file before experimenting. Use the [profile library and onboard slots](docs/PROFILES.md) to keep named copies and compare settings. Browser and desktop libraries are separate. [Transfer selected profiles and macro banks](docs/PROFILES.md#transfer-a-library) with a local ZIP. For V20 use [Back up all slots](docs/V20.md#back-up-all-occupied-slots) and select the shared macro bank if needed.
4. Choose **Review** to see changed settings and a byte-level comparison. A standard write replaces the configuration and restarts the device. The [V20 writer](docs/V20.md#review-a-device-write) handles each changed record separately. [Restart and check the V20 records](docs/V20.md#check-after-restart) when ready. Pick the same controller again if asked. Wait for verification before unplugging.

To move saved work between the browser and desktop, use [Library backup](docs/PROFILES.md#back-up-several-libraries) on the home screen. Select profiles, macros, V20 files and binding sheets for one ZIP. Control names and game rules are optional and need a separate review.

For two Space Combat grips, choose **Connect two Gladiators** on Home. Pick the left and right sticks in either order and [compare their buttons and axes](docs/CONTROL-MAPS.md#compare-controls).

For a stick, throttle and pedals, click the controller name in the sidebar and choose **Open another**. [Switch controllers](docs/PROFILES.md#switch-controllers) to edit each one separately without disconnecting the others.

Give custom wiring [local control names](docs/CONTROL-MAPS.md#give-controls-local-names) that appear on the map and in reports. [Quick setup](docs/AXES.md#quick-setup) shows movement, direction and deadzones together. Use [Axes](docs/AXES.md) to measure resting travel and adjust a group of deadzones. Use [Buttons](docs/BUTTONS.md) to number contacts by pressing them, move ranges or configure individual outputs. See [Lighting](docs/LIGHTING.md) for LED tests and [Device settings](docs/DEVICE.md) for ports, hats, keyboards and mouse controls. Use [Throttle detents](docs/DETENTS.md) to measure STECS stops or edit a TECS detent database offline. Open the [macro editor](docs/MACROS.md) to work on a bank offline. Use **Device report** to print assignments, save a PDF or export CSV, JSON and a [MobiFlight controller definition](docs/MOBIFLIGHT.md). The [controller tester](docs/TESTER.md) checks inputs and report timing independently. [Replay a capture](docs/TESTER.md#replay-a-recording) without connecting any hardware. Use [T-Link](docs/LINK.md) for pedal controls and [differential brake setup](docs/LINK.md#differential-brakes) and [Z-Link](docs/ZLINK.md) to route inputs between two controllers or send [host modifiers](docs/ZLINK.md#send-modifiers-from-the-computer) from the computer.

Copy [button, Boolean and lighting records](docs/BUTTONS.md#copy-between-workspaces), [detent sets or measurements](docs/DETENTS.md#reuse-stops-across-profiles) and [macro sequences](docs/MACROS.md#copy-a-sequence-between-banks) between open workspaces. Review each paste before applying it to your draft.

Use [Binding sheets](docs/BINDINGS.md) to record your game actions or [import DCS World bindings](docs/BINDINGS.md#import-dcs-world-bindings) beside the controller outputs and print a reference for each game. Supported SCG layouts and [panel diagrams](docs/CONTROL-MAPS.md#panel-diagrams) also export illustrated PNGs.

On the web, choose **[Offline use](docs/OFFLINE.md) → Save for offline use** to keep the app available without a network connection. Finish controller operations and save drafts before closing all tabs to activate a web update.

Desktop 0.4 and later include [app updates](docs/UPDATES.md). Check on demand or enable a daily check. Choose when to download and verify a package. Installation is manual. On Debian or Ubuntu, [install the `.deb`](docs/LINUX.md) for your processor. Earlier versions need a manual download.

**Copied response curves on desktop 0.23 or earlier?** Check [button-controlled curves](docs/AXES.md#button-controlled-curves) against your backup. **Copy and assign** could overwrite a slot used only by a button.

**Using game rules with onboard profiles?** On desktop 0.21 or earlier, [stop detection before changing profiles](docs/PROFILES.md#start-game-detection-on-several-controllers). Those releases check each assigned slot when detection starts. Verify the rules again after a change.

**Edited a Classic 1.8x hat with desktop 0.20 or earlier?** Compare its type, axes and first button with an untouched backup. [Earlier hat records](docs/DEVICE.md#earlier-hat-formats) use different bit positions. Open **Device report → [Check profile](docs/PROFILES.md#check-a-profile)** to review the original or draft.

**Using button ranges from desktop 0.19 or earlier?** [Check the Shift destinations](docs/BUTTONS.md#copy-between-workspaces) on physical lines you copied, moved, swapped or pasted. A default Shift assignment could still point to its old line.

## Hardware status

If a controller does not appear, open [USB interfaces](https://weldawadyathink.github.io/vkb-unleashed/?usb) to [inspect its USB reports](docs/TESTER.md#inspect-usb-interfaces) without opening the device.

Use the [firmware guide](https://weldawadyathink.github.io/vkb-unleashed/?firmware) to identify files and hardware variants offline before connecting a controller. See [what works and what still needs hardware testing](docs/STATUS.md). Use **Diagnostics → [Run read-only checks](docs/CHECKS.md)** to verify repeated reads and preview a shareable local report. For V20 choose [Controller check](docs/V20.md#check-the-controller).

This is **preview software**. The best-supported hardware is the Gladiator EVO with an SCG grip. Four illustrated control maps cover left and right sticks, standard and Omni Throttle. Other controllers with a compatible NJoy32 parameter block use the [module map](docs/CONTROL-MAPS.md) and table editors. Model-specific wiring, sensors and firmware revisions vary. A recognized profile does not establish that every setting is safe on that model.

The original project demonstrated configuration reads, writes and restoration on real hardware. Additional features are tested with synthetic controllers and file fixtures unless documented otherwise. Features derived from static software analysis carry extra risk. Keep a backup outside the app, review any imported keyboard or mouse mappings and have [VKB’s recovery tools](https://vkbsimcontrollers.com/pages/downloads) available. Clearing site data erases the local library.

## Build and test

Use Node.js 24 and npm.

```sh
cd app
npm ci
npm test
npm run dev
```

Run `npm run site` for static hosting, `npm run desktop` for Electron or `npm run package` for a desktop build. [Development instructions](app/README.md) cover packaging, tests and the project structure.

## Research and attribution

VKB Unleashed builds on Sumeet Padavala’s [VKBDevCfg Explained](https://github.com/brewer-corp/vkbdevcfg-explained). See [original findings and credits](docs/ORIGINS.md), the [protocol](docs/PROTOCOL.md), [configuration layout](docs/PARAMETER-BLOCK.md), [command research](docs/COMMANDS.md) and [Python tools](tools/README.md). The original guide credits [DCS Tutorial’s walkthrough](https://www.youtube.com/watch?v=KkrukbU1-rE).

No vendor executables, firmware images or controller dumps are distributed here. VKB and VKBsim belong to their respective owners. This software is unaffiliated with VKB and is provided under the [MIT license](LICENSE) without warranty.
