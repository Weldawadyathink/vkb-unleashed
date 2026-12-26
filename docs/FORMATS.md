# Choosing a profile format

**Open a profile** detects the file size and verifies the checksum before opening the editor. To connect hardware, use **USB format** on the start screen. The default is XT2. Your choice applies to the next connection, including a previously granted device.

### Open a profile backup

You can open a VKB `.bak` profile in the file chooser or drop it on the start screen. The same size, header and checksum checks apply as for a saved profile. In the editor, choose **Save profile → Export .cfg** to make a new copy. Keep the original backup until you have checked the settings.

If you have both files, open your current profile and use **Profile library** to compare the backup before importing any sections. The extension alone doesn’t identify a VKB profile. A backup from another program, a macro bank or an incomplete file may fail validation. V20 requires the complete 6,208-byte container for a `.bak` file. A 6,144-byte raw V20 pair still requires `.bin`.

### Check the USB interface

The configuration editor requires one VKB interface with a 128-byte feature report numbered `0x59`. A supported [bootloader](FIRMWARE.md) uses the same report ID with 272 data bytes. Controller links also require a 63-byte output report numbered `0x58`. The app checks the direction and full data length before using these interfaces. It excludes the report ID byte and counts padding. As described in the [WebHID standard](https://hid.spec.whatwg.org/#hidcollectioninfo-dictionary), a top-level report already includes the fields of nested collections.

If the browser cannot confirm the required layout, inspect the interface in [Controller tester](TESTER.md) and select another interface if available. You can still open saved files without connecting a controller.

### Detect the USB generation

Choose **USB format → Detect from USB**, then **Connect controller**. Use one controller of that model at a time. On the web, select the same controller a second time to allow WebUSB information access. The desktop app can read the USB information directly. Linux may need the optional [USB device rule](../app/README.md#linux-device-permissions).

The app checks USB string 12 before sending a configuration request. It accepts a recognized Classic, XT or XT2 generation, then checks the response size, configuration checksum and firmware version when available. Diagnostics shows the resulting device information and profile inventory. If the device reports V20, open the [separate V20 tool](V20.md). Canceling, selecting an ambiguous product or receiving an unknown generation stops the connection.

### Choose manually

Some controllers omit the generation string and some drivers restrict descriptor access. In those cases match the size of a known working `.cfg` for your controller. An absent generation alone cannot identify a Classic device.

| Format | Bytes | Settings available in this format |
| --- | ---: | --- |
| Classic | 1,024 | 8 axes, 8 fixed curves, 2 hat records, one mouse position, physical and logical button tables, [inline Boolean pairs](BUTTONS.md#boolean-logic), module settings and [12 lighting rules](LIGHTING.md#classic-lighting) |
| XT | 2,048 | The above plus a second axis bank, assignable curves, 4 hat records, 7 mouse positions, a separate Boolean table, trimmer sources, 32 or 52 lighting rules and axis indicators |
| XT2 | 4,096 | Also includes extended button records, the advanced mapping layer and, on compatible throttles, detents |

Availability depends on firmware and connected modules. Classic and XT device writes are **experimental**. A preserved field may be ignored or have a different meaning on old firmware. Keep the original profile and verify your inputs after every change. Alternate onboard slots, device section masks and automatic game switching require XT2. The [V20 tool](V20.md) reads two separate records and edits 6,144-byte raw pairs and 6,208-byte `.cfg` files offline. Experimental [device writes](V20.md#review-a-device-write) require a fresh read of the original slot.

## What is checked

The app keeps the native profile size through undo, comparison, section imports, recovery archives, writes and post-restart checks. It neither pads nor truncates profiles. A mismatch of size, controller type, device-owned header bytes or firmware prevents a profile transfer. A different firmware revision can still supply [individual settings for review](PROFILES.md#rebuild-settings-after-a-firmware-update) on matching hardware. If optional USB metadata reports a conflicting generation, a preflight check stops the operation.

Live workspaces require both the internal configuration checksum and the USB transfer checksum. The Windows utility checks the internal checksum on XT2 and may accept older devices without it.

## Inspect an unverified legacy read

A Classic or XT controller may return a plausible profile with a different internal checksum. The app requests a second independent read from the same unit. Both transfers must pass the USB checksum. The two blocks must be identical, including all header bytes. A new identity, USB firmware mismatch, implausible type or firmware, or a single changed byte stops inspection. An XT2 checksum failure always stops the connection.

Before offering **Inspect offline copy**, the app closes the hardware connection. Check the format and size carefully. Two matching reads may still contain damaged or incomplete data. **Save original read** keeps the exact bytes as a raw file for reference. The normal file reader still rejects an invalid raw checksum. The editable offline copy uses a recalculated checksum and has no device identity or write connection. Its exports cannot establish that the original settings are correct.

Keep the device name, firmware, USB generation and file size when reporting an issue. Do not post a personal profile or a device identifier.

## Evidence

### Windows utility interoperability

VKBDevCfg-C 0.94.52 running under Wine [read a simulated USB controller](COMMANDS.md#transfer-selector-in-the-simulator) and saved a 1,024-byte Classic profile. Unleashed opened it and exported an identical file. Comparing the decoded settings to the synthetic input showed just three changes. The vendor utility set the folding trigger’s Armed and Fire thresholds and the brake threshold to 1 from 0. Both features were disabled. Unleashed preserves the incoming values when a file is opened and saved without edits.

In the reverse test, Unleashed reassigned line 10 to button 61. Loading this file into VKBDevCfg from the utility’s working folder and saving it from the GUI reproduced every byte of the edited file. No profile write was sent over USB.

With USB string 12 set to `XT` and `XT2` in separate trials, the same Windows utility read and saved a 2,048-byte and a 4,096-byte profile. Only the same disabled thresholds and the resulting checksum differed from the simulated controller. Opening the exports in Unleashed and saving again preserved every byte.

For the return trip, Unleashed assigned rapid-fire down to joystick button 62 and the EVO spring switch’s up contact to 63, inverted logical Y, set its centre deadzone to 1.8% and applied the soft-centre curve (35). VKBDevCfg reported a 2,048-byte XT load and a 4,096-byte XT2 load at firmware 2.20.C. Both saved files were byte-for-byte identical to the edited Unleashed profiles. Repeating the edits in the browser reproduced all three edited files, including Classic.

#### XT2 profile writes in the simulator

VKBDevCfg-C 0.94.52 opened the edited XT2 file and sent **Set** to the simulated controller. After selecting slot 0 it sent 33 feature reports with 128 bytes each, beginning with `A5 A4 00 10 00 00`. Two trials produced the same report bodies. The reports from Unleashed for this file differ on the wire. After the simulated controller applied its normal header and checksum handling, both writes produced the same 4,096 bytes as the edited profile.

The first test device supplied reads only. The Windows utility reported **No new data** when it received no acknowledgement. Replaying the reports through the [in-memory controller](../app/src/core/mock.ts) verified the stored result separately.

On a repeat run, the simulator returned the in-memory controller’s success reply only for that same sequence of 33 reports. The Windows utility read the reply and cleared its device list. The first attempt to reconnect the virtual USB interface failed. After rebinding the simulated device, VKBDevCfg found it again. Selecting it requested slot 0 and read the updated configuration in 33 reports. **Save** reproduced all 4,096 bytes of the original edited file.

The simulator supplied the expected readback for this specific edit and stayed in memory through the reconnect. This checks the exchange with the Windows utility. Physical flash storage and recovery after power loss still need testing.

The regression tests build the synthetic state locally and compare SHA-256 digests with those of the GUI exports. These tests check the specific formats and edits described here. They do not identify a connected controller’s generation, verify its wiring or exercise writes to physical hardware.

### Reference files and device formats

The Windows configuration utility v0.93.89 chooses 0x400, 0x800 or 0x1000 bytes for single-block NJoy32 devices in `GetDeviceProperty` (0x00504B74). The same generation branch controls the read (0x0041133C), write (0x0041015C) and file save (0x00413B20). The physical and logical button tables start at 0x10C and 0x20C in all three. See [USB generation flags](COMMANDS.md) and [file layout](CFG-FILE-FORMAT.md).

Validation used nine [Gladiator](http://ftp.vkb-sim.pro/Profiles/Gladiator/) and five [BlackBox](http://ftp.vkb-sim.pro/Profiles/BlackBox/) profiles from VKB’s 2016–2017 archive as well as [two NXT and one NJoy32 XT PRO profile](https://github.com/JDLuke/starcitizen/tree/f118c27aeb3f428b390c0435ae8c7d0e4e9b7986/data/vkb) and eleven 4,096-byte profiles. All 28 profiles opened and exported byte for byte in the browser. The nine Gladiator examples matched the published counts for axes, buttons and hats. The first two bytes vary among 1,024-byte profiles, which also include type 0x0C and 0x0F examples. The 4,096-byte files cover [Gladiator EVO](https://github.com/codejnki/x4_vkb), [mouse control](https://github.com/Kyle-B/mw5-vkb-configs), [stick and throttle](https://github.com/Nywed01/arma-reforger-hotas-blank-preset), [dual-stick modifiers](https://github.com/Aurelius-Draco/sc-5-data-guides) and [Gunfighter MCG Ultimate differential brakes](https://github.com/roharkness/vkbconfig). The Gunfighter file reports 2.11.8 internally and has a variable prefix, type `0C` and marker `FF`. Two [Gladiator EVO OT and NXT examples](https://github.com/Chadarius/sc-config/tree/46eab20fce28e65563edb201e8406cd810dd9d23/Profiles/dual-vkb) report 2.12.2 with prefixes `2F 2F` and `BE B3`, type `11` and marker `FF`. Unleashed accepts the variable prefix on these two types of 2.x XT2 profile and requires all four bytes to match the connected controller before transfer.

The 2,048-byte XT PRO file from firmware 2.08.0 and a [4,096-byte EVO with SEM](https://github.com/Ratjack/Joystick-Gremlin-XML-Device-Merger/tree/9a793770d762592a3802b0dc56ab2f1e47ae95ff) each decode to six active axes and 59 named input lines. Both use matching response curves on sensors 5 and 6. Editing the 50% gain for sensor 5 changed byte `0xE8` and the checksum in the decoded block. Sensor 6 stayed unchanged. The NXT examples also include two 1,024-byte `.bak` profiles that use the same container as `.cfg` and have different settings. Tests verify them separately. USB transfers for both older formats have only been tested in simulation.

The archives are historical references served over plain HTTP. No downloaded settings are bundled with the app or applied to a controller during testing.
