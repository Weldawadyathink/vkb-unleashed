# Choosing a profile format

**Open a profile** detects the file size and verifies the checksum before opening the editor. To connect hardware, use **USB format** on the start screen and match the size of a known working profile for your controller. Leave XT2 selected for current devices. This choice applies to the next connection, including a previously granted device.

| Format | Bytes | Settings available in this format |
| --- | ---: | --- |
| Classic | 1,024 | 8 axes, 8 fixed curves, 2 hat records, one mouse position, physical and logical button tables and module settings |
| XT | 2,048 | The above plus a second axis bank, assignable curves, 4 hat records, 7 mouse positions, Boolean logic, trimmer sources and lighting |
| XT2 | 4,096 | Also includes extended button records, the advanced mapping layer and, on compatible throttles, detents |

Availability depends on firmware and connected modules. Classic and XT device writes are **experimental**. A preserved field may be ignored or have a different meaning on old firmware. Keep the original profile and verify your inputs after every change. Alternate onboard slots, device section masks and automatic game switching require XT2. The [V20 tool](V20.md) reads two separate records and edits raw pairs offline. It has no hardware write action.

## What is checked

The app keeps the native profile size through undo, comparison, section imports, recovery archives, writes and post-restart checks. It neither pads nor truncates profiles. A mismatch of size, controller type, device-owned header bytes or firmware prevents a profile transfer. If optional USB metadata reports a conflicting generation, a preflight check stops the operation.

The current USB path requires a valid internal configuration checksum as well as the USB transfer checksum. The Windows utility checks the internal checksum on XT2 and may accept older devices without it. If the app refuses a legacy controller, use an exported file for offline work. Keep the device name, firmware, USB generation and file size when reporting an issue. Do not post a personal profile or a device identifier.

## Evidence

The Windows configuration utility v0.93.89 chooses 0x400, 0x800 or 0x1000 bytes for single-block NJoy32 devices in `GetDeviceProperty` (0x00504B74). The same generation branch controls the read (0x0041133C), write (0x0041015C) and file save (0x00413B20). The physical and logical button tables start at 0x10C and 0x20C in all three. See [USB generation flags](COMMANDS.md) and [file layout](CFG-FILE-FORMAT.md).

Validation used nine [Gladiator](http://ftp.vkb-sim.pro/Profiles/Gladiator/) and five [BlackBox](http://ftp.vkb-sim.pro/Profiles/BlackBox/) profiles from VKB’s 2016–2017 archive and two public [Gladiator EVO profiles](https://github.com/codejnki/x4_vkb). All sixteen profiles round-tripped byte for byte. The nine Gladiator examples matched the published counts for axes, buttons and hats. The first two bytes vary among 1,024-byte profiles, which also include type 0x0C and 0x0F examples. The 2,048-byte tests use generated files. USB transactions for both older formats have only been tested in simulation.

The archives are historical references served over plain HTTP. No downloaded settings are bundled with the app or applied to a controller during testing.
