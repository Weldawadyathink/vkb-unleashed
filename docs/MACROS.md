# Macro files and controller transfers

The controller stores its macros separately from the main profile. A profile
maps a logical line to a macro number. Changing that mapping leaves the sequence
itself intact. Back up both files when moving to a new controller.

For two-record profiles, follow [V20 macro editing and transfers](V20.md#edit-a-v20-macro-bank).

## Work offline

Choose **Macro editor** on the start screen to create a bank or access **Macro files**. You can also drop an existing `.mcr` on the start screen. Use **Check bank** for a review of calls, timings and actions. A circular chain blocks a device write but can still be saved for later repair. The standalone editor supports the full range of actions. It cannot check the available outputs of a specific controller.

To apply a bank, save a local copy or export the file. Connect the controller and open the same bank under **Macros → Macro files**. Check it again alongside your device settings. A bank can contain keyboard shortcuts, mouse actions or system commands. Review every imported sequence before enabling it.

## Check the timing format

For an older controller, choose **Macro files → New legacy bank** or open the original `.mcr`. Select **Timing format** to check how the editor reads a file.

* **Read as legacy** or **Read as current** keeps every byte. These choices appear when the relevant enable marker is valid. A raw `.mcr` has no version field. A disabled current bank with a 370 ms first press can look like an enabled legacy bank. For ambiguous files the editor starts in current mode. The local library and library ZIPs remember an explicit format.
* In **Timing sets** a legacy bank has a repeat interval and a release interval. Release time is part of the repeat time. A 25 ms repeat with one quarter released produces a 19 ms press and 6 ms release.
* **Convert** rewrites the timing sets and leaves the draft disabled. Review all eight results first. The legacy-to-current conversion follows VKBDevCfg, which can turn 25 ms into 200 ms or produce a zero-length press. Correct zero-length presses before using the affected sets. For current-to-legacy conversion Unleashed suggests the closest pair from 32 combinations, minimizing the sum of squared differences. **Undo** restores the previous format and bytes.
* When copying rows between formats, **Keep copied press and release times** requires an exact match. If no match exists, convert a copy of the source or choose the destination timings explicitly.

A connected controller must use the same format as the draft. The app reads a Classic legacy bank twice before accepting the baseline. Readback and backup tests use simulated hardware. Keep a separate copy of the original bank.

## Build a keyboard sequence

In **Macros** or the standalone **Macro editor**, choose **Build sequence**. Select the first macro number and a timing set. The two durations are the press and release times in milliseconds.

1. Select **Capture sequence** to enter shortcuts in order. Only this focused button receives the shortcuts. Press Escape to pause, or move focus away. **Add a key manually** also lets you choose Tab, Escape, either side of a modifier and shortcuts reserved by your operating system.
2. Optionally enable **Include pauses between shortcuts** before capture. This measures the time from one key press to the next and subtracts one press and release cycle. Each positive pause takes a delay step. Pauses round to 10 ms up to 1,250 ms and to 100 ms above that. The maximum pause is 12,500 ms. Key holds use the selected timing set.
3. Move or remove shortcuts and check each pause. Four actions fit in a row, including delays. **Use free range** looks for consecutive unused rows. It excludes rows called by other macros or assigned in the open profile. The standalone editor cannot see assignments in a separate profile.
4. Check any conflicts. Replacing rows clears their old steps and continuation flags. Calls and control assignments to those rows will use the new actions. Other rows are unchanged.
5. Choose **Add to draft**. The builder links the rows and stops at the end of the last row. Check the estimated duration in the rehearsal. **Undo** removes the entire edit. Enabling the bank, assigning it to a line and transferring it to hardware are separate actions.

## Copy a sequence between banks

1. Select a macro and choose **Clipboard**. By default the selection includes all rows linked with **Continue to next macro**. Adjust the range and choose **Copy selection**. You can switch to a different controller or open another bank in this app window.
2. Select the destination in the other bank. Choose **Paste or copy** and review the proposed actions, any rows that will be overwritten, and the lines or macros already using them.
3. With **Keep copied press and release times** on, the app matches existing durations first. It uses a spare timing set only when no matching pair exists. A timing set used by an unrelated sequence is protected. If no set is free, you can uncheck the option to use the same timing set numbers and inspect their durations on the destination.
4. Choose **Paste into draft**. This preserves the destination bank's enable setting. One **Undo** restores the rows and timing sets. Saving and writing are separate.

Calls between copied rows follow their new positions and keep their repeat settings. Calls outside the copied range keep the referenced number. A final continuation outside the copy stops at the last pasted row. New circular calls and invalid destinations are blocked. If the bank might contain legacy timings, verify the timing table first. The macro clipboard is temporary and separate from the [profile clipboards](BUTTONS.md#copy-between-workspaces).

## Workflow

1. Open **Macros** and select **Read macros**. Use **Read and keep draft** to
   compare an imported file with the device without replacing your draft.
2. Choose a numbered row and assign up to four actions. Select a timing set,
   add a delay or link more rows. The preview estimates one pass without
   generating host input. Check the virtual keyboard, media, system or mouse
   settings in the main profile if a sequence uses those interfaces.
3. Select **Assign to line** to map a logical button. Review this profile edit
   in **Buttons**. Enable macros in the bank and review both changes separately.
4. Save the bank through **Save bank** or export a `.mcr` file. **Macro files**
   includes the local library and automatic recovery copies. Importing a file,
   copying rows and clearing a range are undoable.
5. Write only to a controller whose behavior you can test safely. A profile
   write and a bank write each have their own review and verification.

### Review a bank before writing

The review lists changed actions, timing sets, continuations and the enable switch. When enabling a previously disabled bank, check the separate list of existing actions that will become active. For a long list, filter by macro number, action or timing. A different encoding of the same visible setting includes its original and replacement bytes.

Writes keep the four reserved bytes from a current bank. Legacy banks keep the other data in their timing table and the final five bytes. If the only differences are reserved bytes, no write is needed. The original file stays as saved. After a verified write the editor shows the bank read back from the device.

## Windows utility interoperability

VKBDevCfg-C 0.94.52 read a simulated XT2 with firmware identity 2.20.C over USB.
After reading the 4,096-byte profile, **Macro → Device → Get** requested
`A5 C6 00 04 00 00`. The simulator returned nine reports. **File → Save**
produced exactly the 1,024 bytes supplied by the simulator.

Unleashed opened that file, changed button assignments, a delay, a macro
call, a continuation, timing settings and the last step of row 118, then
exported a new `.mcr`. The Windows utility reopened it and saved **all 1,024
bytes unchanged**.

**Device → Set** in the Windows utility sent nine HID feature reports with
ID `59` in hex to the simulated controller. The transfer began with
`A5 87 00 04 00 00`. The 1,152 bytes across those nine report bodies
matched the Unleashed write for the same test device and file, including
padding. For this comparison [usbmon](https://docs.kernel.org/6.1/usb/usbmon.html)
observed the virtual bus in an isolated Linux guest running the utility under Wine.

The [browser test](../app/tests/vendor-profiles.spec.ts) uses synthetic data
and the digests of both files and the complete write. It sends the browser
export to an in-memory controller and verifies the readback. See the
[developer instructions](../app/README.md#exercise-a-change) to compare
local exports directly. The experiment does not establish that a physical
controller stores the changes or executes each timing sequence as expected.

## Format

Static evidence comes from VKBDevCfg-C v0.93.89. Protocol tests use a
simulated device. These commands and timing interpretations still need
physical validation for each firmware family.

| Offset | Size | Meaning |
| --- | --- | --- |
| `000–3AF` | 944 | 118 rows of 4 two-byte logical actions |
| `3B0–3BF` | 16 | Eight press and release time pairs |
| `3C0–3FA` | 59 | Two complemented option nibbles per byte, low first |
| `3FB` | 1 | Reserved |
| `3FC` | 1 | Enabled `A5` or disabled `FF` |
| `3FD–3FF` | 3 | Preserved |

The file is the 1,024-byte bank. Load and save handlers at `0041F5A4` and
`0041F5F4` pass the entire buffer to the file stream. `ShowSheetMacro`
at `00719818` addresses each action as `8 × row + 2 × column`, with both
indices starting at zero. See the [logical output table](BLOCK-BUTTONS.md)
for the key, modifier, hat, mouse and macro call encodings. `FF FF` is an
empty action. A delay stores `7C` followed by a literal count of 10 ms
intervals in the low seven bits. Bit 7 multiplies it by ten. A count of zero
uses the row's timing set. This follows `TForm13::Void_DelayChange` at
`00478244`.

In each timing byte, bits 0–6 store the number of 10 ms intervals, up to
125 in the vendor editor. A clear bit 7 multiplies the interval by ten.
After complementing a row's option nibble, bits 0–2 select the zero-based
timing set and bit 3 continues into the next row. See `RefreshMacrosesConfig`
at `0071C654`. The editor protects neighboring nibbles and rejects cycles.
Group copies and moves keep explicit call targets and logical line assignments
at their original numbers.

Older Classic banks store the enable flag at `3B0` and one byte per timing set at `3B8–3BF`. Preserve `3B1–3B7`, `3FB–3FF` and the high three bits of each timing byte. After complementing the byte, bits 2–4 select 16, 25, 50, 100, 150, 250, 500 or 1,000 ms. Bits 0–1 select 10 ms released, one quarter, one half or all but 10 ms. Fractions round down. The action table and option nibbles use the same offsets in both formats.

See `ShowSheetMacro` at `00719818`, `RefreshMacrosesConfig` at `0071C654` and `CheckMacroOldFormat` at `0041FC78`. The last handler rounds each duration down to 10 ms ticks and substitutes ten ticks each when both round to a single tick. The device selector at `00415480` uses current timing above firmware word `1986` for standard profiles and above `1988` for V20. Unleashed offers legacy USB transfers only on 1,024-byte Classic profiles with firmware words `1820–1986` that pass the normal profile integrity and identity checks. Earlier files remain editable offline. See [device version checks](COMMANDS.md) for the 1.82 cutoff.

## Wire behavior

The read command is `C6` and the write command is `87`, both at address
zero. For standard controllers the vendor handlers at `0041FEF0` and `0042011C` use the same
session encoding as the main block. See [protocol](PROTOCOL.md). The write
handler does not check a status word. Unleashed checks the device identity,
profile and previous bank under an exclusive lock. It saves and checks a
local backup, then writes once and reads back all 1,024 bytes. If the readback
fails, reconnect and use **Read and keep draft** before deciding what to do.

V20 uses the same two macro commands and byte count with a plain bank after a V20 settings read. The 0.94.52 device handler at `0x00415EF0` distinguishes Next Generation and chooses the modern timing format above firmware word `0x1988`. The V20 settings path at `0x00412634` selects the transfer format used by the bank handlers at `0x00420C0C` and `0x00420E38`. Changing a profile’s logical macro number does not transfer any sequences. The app checks the shared bank twice before establishing a baseline, compares all occupied profiles before and after a local backup, and checks the previous bank again before writing. All of these hardware tests use a simulated device.
