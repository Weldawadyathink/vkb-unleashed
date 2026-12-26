# Link two controllers over USB

Z-Link sends a VKB source controller’s virtual bus input to a second VKB controller. The receiving controller can send its global Shift and SubShift state back. For virtual pedal brakes see [T-Link](LINK.md).

[Try the paired demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter&tab=zlink). Choose **Connect GNX demo** and **Start Z-Link**. Press the modifier buttons to see the reply count change. The demo uses synthetic traffic and has no access to physical controllers.

## Set up the two profiles

Save a backup of each profile before changing any address, register or module. Setup edits the current draft. **Review** and verify every profile individually.

1. Open the sending controller. In **Z-Link → Source setup**, note the USB product ID and its decimal address. For example, `2234` gives address `34.52`. Select the global modifiers you want from the receiving controller. **Apply to draft** sets the controller address and enables **Virtual bus over USB**.
2. After writing, confirm the product ID is unchanged. Some module and product ID settings affect the ID after restart. You can leave the source workspace open.
3. Open the receiving controller. In **Z-Link → Target setup**, enter the source product ID. Choose an unused module slot, first register, button register count and axis count. Adding a receiver initializes a 16-byte Generic device record on the Virtual port at 8 ms. The assistant refuses overlaps with existing modules. Check button assignments on those lines, including any existing keyboard or mouse actions, before writing.
4. Set the axis roles in **Device settings → Modules**. For the optional GNX trim example, eight source axes are available and axes 4, 7 and 8 trim target axes 7, 1 and 2. The two registers starting at 9 cover lines 65–80. Adapt the example to your hardware.
5. Write and verify the target. In **Z-Link → Connect controllers**, select the source and check both stored profiles. Start the link before using a simulator. Both controllers must remain connected. The app identifies both units and re-reads their profiles every time the link starts.

### Reuse an open controller

Under **Connect controllers**, choose **Use #…** to link a controller already open in another workspace. Its workspace number identifies it even if both controllers have the same name. Resolve any profile edits and stop game detection on the source first. Choose **Release source** to remove the pairing. This leaves the source workspace connected with its own history. **Disconnect source** closes a separate USB connection opened just for the link.

Keep both controllers on slot 0. On XT2 firmware after 2.19.E the app watches for active slot reports from both units during startup and while linked. A report showing another slot stops the session, discards queued input and requests release of any modifiers sent. A report already submitted can still arrive. Check both units before starting again. The same rule applies to the receiving controller in **Host modifiers**. Changes without a valid slot report cannot be detected this way.

The browser stops a link when the page is hidden. For background use, keep the desktop window open. Use **Stop Z-Link** or Escape to finish before unplugging either cable. The app sends a final zero modifier state when it used the return path. It does not synthesize a neutral axis packet. Verify that the target’s controls are at rest after stopping. Reconnect if either controller is still applying an old input. Physical controller behavior and firmware variants have not been tested.

### Check a saved controller pair

Choose **Open controller pair** in **Connect controllers** or **Target setup**. Select `VKB-Link.ini` or `zLink2.ini`, review the product IDs and select **Use pair**. The app checks those IDs for the current Z-Link session. It can also fill the source address in the setup forms for an offline profile. Importing a pair leaves both profiles unchanged.

- A different target or an already selected source with the wrong product ID prevents importing the pair. The device picker checks a new source before reading it. To use a different pair, choose **Clear pair** first.
- A product ID identifies a model. Confirm the two physical controllers and their direction separately, particularly if they have the same ID. Starting the link still requires both device checks. No link or simulator listener starts from opening a file.
- **Export controller pair** writes four model fields to a separate INI. Copy them into the existing `[Common]` section of the other utility after making a backup. Keep the rest of that file. Names, unit identifiers, module numbers, register settings and keyboard routes are separate. See [keyboard bindings](#move-keyboard-bindings-from-vkb-link) for those routes.

The `IniFileWrite` routines in VKB-Link 0.8.2 at `0x00407DB4` and zLink2 0.7.2 at `0x004072CC` store `Source VID`, `Source PID`, `Target VID` and `Target PID` as four-digit hexadecimal values. Both vendor IDs must be `231D`. The importer rejects missing or duplicate IDs, bootloader PIDs and ambiguous sections. Tests use generated INI files and simulated controllers.

## Send modifiers from the computer

[Open the GNX demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=gnx&tab=zlink), choose **Host modifiers**, and select **Start modifier link**. One controller is enough for this mode.

* On a physical controller, check **Global Shift**, **Global SubShift**, or both. These two switches edit the draft without changing the USB address or enabling any virtual module. Review and verify the write before linking. Inspect the shifted actions first, especially any system key assignments.
* Leave the keys off to use only the nine on-screen switches. Or route up to two of Control, Alt, Shift and Tab to any enabled modifiers. Both sides of a keyboard count. Tab still changes focus. The app keeps no keystroke history and uses no system-wide keyboard listener.
* Click a modifier to latch it. It stays on as long as a switch or key holds it. **Clear switches** leaves held keys active. Losing focus releases keys and switches. The desktop app has an option to retain the latched switches while using another window.
* **Stop modifier link** or Escape sends a neutral report. A hidden browser tab stops the link. Unplugging a controller or force-quitting can prevent the final report. Reconnect the controller and check its state before continuing.

The computer sends complete modifier states only when they change and at startup and shutdown. The app limits all states to the modifier groups enabled in the verified profile. The app does not need to write a profile to operate this link. Input handling has been exercised against a simulated USB device. Effects on physical firmware still require testing.

### Move keyboard bindings from VKB-Link

1. Select **Open VKB-Link.ini**, then choose the settings file from VKB-Link. Review the two keyboard routes and select **Use bindings**. The link remains stopped and any previous approval clears.
2. If a destination is disabled, choose an available modifier or enable the corresponding group in the profile. An assigned key keeps its destination when switching groups. The link cannot start with an unavailable destination.
3. **Save bindings** remembers just these two routes for this controller on this computer. Select Off for both keys and save to remove their behavior. Starting and approving a link are separate actions each time you open the app.
4. **Export bindings** downloads a new `VKB-Link-bindings.ini` with only four keyboard fields. You can import it into another copy of VKB Unleashed. To move the values back into an existing `VKB-Link.ini`, back up the file and replace the four keyboard settings in its `[Common]` section. Keep your other settings.

VKB-Link 0.8.2 reads `Kbd1F`, `Kbd1_Bind`, `Kbd2F` and `Kbd2_Bind` at `0x0040404D`–`0x004041E1` and writes them in `IniFileWrite` at `0x00407DB4`. Each number is a zero-based menu index. Missing keys default to Off and missing destinations to Shift 1. The importer rejects duplicate settings and out-of-range numbers. It ignores startup behavior, network options, device names, and profile selection. Testing used generated files, including UTF-16 INI files, and a simulated controller.

## Local simulator input on desktop

Under **Host modifiers**, select **Accept VKB-Link modifiers from a local program** for one session. Start the link, then connect the simulator to `127.0.0.1` on the displayed TCP port. The default is `23177`. You can choose a different port from 1024 to 65535. Only one client can connect. This option turns off when the link ends.

**Only use this on a trusted computer.** The protocol has no authentication. Other programs on the same computer could change the active modifier layer while the listener is open. Check that changing layers will have the intended effect on your controls. No network interface other than IPv4 loopback is bound. The listener accepts no commands to read or write profiles.

Send consecutive six-byte binary messages. For example, send `A5 0D 00 03 02 40` to hold Shift 2 and SubShift 7, and `A5 0D 00 03 00 00` to release them.

| Byte | Contents |
| --- | --- |
| 0–1 | `A5 0D` |
| 2 | Auxiliary byte, ignored. Send zero. |
| 3 | `03` for two payload bytes |
| 4 | Shift 1 and 2 in bits 0 and 1 |
| 5 | SubShift 1–7 in bits 0–6 |

Send the full state at least once every 15 seconds, up to 200 messages per second. A repeat keeps the connection alive without another USB report. Reserved bits must be zero. Invalid input, excessive traffic, silence or disconnect clears the client’s contribution. Latched switches and held keys continue to work independently. Press **Stop modifier link** to shut down the listener and release all modifiers. Normal stop, error handling and reconnects are covered by automated tests. Compatibility with individual simulator plugins needs testing.

## Interoperability details

The example follows the NJoy32 2.19 guide, §12.6. The [developer’s software and documentation archive](https://alex-oz.strana.de/) supplies Z-Link2 0.7.2 and VKB-Link 0.8.2. The common path matches in both utilities. The entry points below refer to VKB-Link 0.8.2.

* `HidCtlEnumerate` at `0x00406E90` associates the source with its USB PID. `HidCtlDeviceData` at `0x00408BB0` receives input report `0x0B` from the source. `SendData2Target` at `0x004060F0` submits 64 bytes including the report ID. The wire format is `58 A5 0A PID-low PID-high` followed by the first 59 data bytes. Treat the payload as opaque.
* The special branch at `0x00408D56` for PID `5922` instead copies 16 bytes starting at data offset 8 of report 1. The rest of the outbound payload is zero here. This path is only available to an identified controller with a matching source and receiver configuration.
* The return path uses joystick report 1 on the target with its status marker at data offset 46. Bits 0–1 at offset 44 are Shift 1 and 2. Bits 2–7 become the first six bits of the second modifier byte. Bit 7 of offset 45 becomes its seventh bit. `Timer2ms` at `0x00408B24` checks state changes and `SendData2Source` at `0x004061D8` submits `58 A5 0D Shift SubShift` padded with zeros. The app masks the return state to the source profile’s enabled modifiers.
* Reports use independent ordered queues in each direction. The app stops on an invalid size, a lost device, an output error or queue overflow. UI counters update five times per second independently of USB input. A forwarded count indicates submitted reports. It does not prove that the receiver applied the input.
* For host input, `Timer1Timer` at `0x0040736C` maps two key selectors to bits 0, 1 and 8–14. `SendData2Target` merges the on-screen and keyboard states into the same `58 A5 0D` layout. `IdTCPServer1Execute` at `0x00409E38` reads a four-byte header and a payload of length minus one. `DecodeTCP_packet` at `0x0040A1AC` uses the first two data bytes of opcode `0D`. VKB Unleashed supports only that short form.
