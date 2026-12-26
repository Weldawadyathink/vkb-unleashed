# Compatibility and verification

VKB Unleashed is preview software. Start with the [controller tester](TESTER.md) if you only want to see inputs. After connecting to the configuration editor, use the [read-only controller check](CHECKS.md) before changing hardware. Keep a separate copy of your original configuration and macro bank.

This page describes the current source tree. The [release notes](https://github.com/Weldawadyathink/vkb-unleashed/releases) identify the features in each desktop build.

## What has been tested

| Area | Available now | Evidence and limits |
| --- | --- | --- |
| [Profiles](FORMATS.md) | Open, compare, edit and export Classic, XT and XT2. Native file size and unknown settings are preserved. | File tests include 16 public profiles. The original project observed a Gladiator EVO configuration read, change and restoration. New USB paths use simulations. Matching legacy reads with an unverified internal checksum may open for offline inspection only. |
| [Controls](CONTROL-MAPS.md) | Illustrated SCG Gladiator controls, GNX, STECS and grip diagrams, module lists, contact lookup, axes, shift layers, advanced buttons, logic, detents, lighting and device settings. | Nine synthetic controller examples. Model detection and wiring can vary with modules, grip and firmware. A demo is not a factory profile. |
| [Throttle detents](DETENTS.md) | STECS and older TECS layouts, lever measurements and button events. Offline TECS 0.94.52 profile sets and `.dtb` database transfers. | Database tests use constructed files. On USB product IDs `013D`, `013E` and `013F`, different utilities use conflicting table layouts. Live changes to detents and set names are blocked. |
| [Testing](TESTER.md) | Live reports, axes, button and hat events, plots, [simultaneous comparisons](TESTER.md#compare-controllers), measurements, capture and replay. | Browser tests with synthetic Gamepad and USB devices. Host scheduling and permissions affect measurements. |
| [Storage](PROFILES.md) | Local library, backups, ZIP transfer, section imports, [rebuild after a firmware update](PROFILES.md#rebuild-settings-after-a-firmware-update), [game binding sheets](BINDINGS.md), print and export. [Macros](MACROS.md) have a separate editor and bank. | Local transactions and file round trips are tested. Device slots, partial writes, macro transfers and resets need hardware verification. |
| [Calibration](AXES.md) | [Quick setup](AXES.md#quick-setup) for direction, travel and deadzones. Guided full or selected sensors, extended selection on supported XT2 versions, [NXT module scan](AXES.md#scan-connected-nxt-modules) and auto-configuration. | Simulated cancellation, completion and readback. Real detents, travel, grip instructions and sensor numbering need confirmation. |
| [T-Link](LINK.md) and [Z-Link](ZLINK.md) | [Differential brake setup](LINK.md#differential-brakes), linked pedal input, controller-to-controller routing, focused keys and host modifiers. | Synthetic USB, real loopback TCP input on desktop and disconnect tests. Confirm support, physical response and latency on each device. |
| [MobiFlight](MOBIFLIGHT.md) | Export a controller definition with inputs, encoders and lighting. | File-level tests. Validate against the target simulator and hardware. |
| [Firmware](FIRMWARE.md) | File validation, updates on verified Classic, XT and XT2 profiles and bootloader recovery. | Tested with 54 release and 57 developer images and a simulated bootloader. No physical update has been verified. Only 0915 and 0916 bootloaders with the required report layout are supported. No external-module flashing. |
| [V20](V20.md) | [Offline demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=v20), USB reader, [controller checks](V20.md#check-the-controller), [live button layers](V20.md#watch-button-layers), assignment reports, [game sheets](BINDINGS.md) with 32 axes, two-record `.bin` and `.cfg` editor, [all-slot backups](V20.md#back-up-all-occupied-slots), [running profile switches](V20.md#switch-the-running-profile), [desktop game detection](V20.md#switch-v20-slots-for-games), [shared macro bank](V20.md#edit-a-v20-macro-bank), [USB unit comparison](V20.md#compare-a-unit-inventory), [single-profile calibration](V20.md#calibrate-axes), external modules and ports, lighting, Boolean rules, library, section restore and [offline import from an older profile](V20.md#import-an-older-profile). Experimental writes start from a live read and offer a separate [restart check](V20.md#check-after-restart). | Synthetic files, independent Python fixture and USB peer. Needs real files, hardware testing and additional field coverage. |

## Web and desktop

- **Web** runs from static files. File editing and replay work independently of USB. [Offline use](OFFLINE.md) lets you save the app locally in supported browsers. Controller access needs a secure context, WebHID and permission. Optional USB strings need WebUSB access. The page cannot watch local processes. Background tabs may throttle or suspend input.
- **Desktop** targets Windows, macOS and Linux on x64 and ARM64. It adds native USB string access, [game rules](../app/README.md#desktop-game-profiles) and [update checks](UPDATES.md). Hardware access is still subject to OS permissions. Browser and desktop libraries are separate.
- **Distribution** uses portable archives and [Debian packages](LINUX.md) for Linux. A direct launch of the 0.14 portable ARM64 build failed on Ubuntu 24.04 with restricted user namespaces. Builds run launch checks and the Apple Silicon archive has a separate native test. Windows packages lack a publisher signature. Mac packages have an ad hoc signature and are not notarized. Installation is manual.

## Where coverage ends

Some firmware fields and commands lack verified semantics. Unknown data is preserved where possible. Custom module wiring, older bootloader variants, device recovery after interrupted writes and firmware-specific behavior need direct evidence. A USB identifier or passing checksum alone cannot establish which grip or adapter is fitted. Operating system permissions and browser restrictions also limit which interfaces can be accessed.

For an unexpected result, save the original files locally and [report the observation](CHECKS.md#share-an-observation). Include the model and firmware so evidence can be tracked per device.
