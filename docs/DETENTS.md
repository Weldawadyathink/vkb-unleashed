# Throttle detents

A detent set describes the stops on one throttle frame. You can keep different sets for different games or aircraft. Start with the [STECS demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=stecs&tab=detents) to try the controls without connecting hardware.

## Choose the layout

**Keep a separate copy of the original file.** The same bytes mean different things on different throttles. For a file, choose the layout used to create it. Selecting a layout changes how the editor reads the bytes. It leaves the file as is and does not convert it. If you do not know the layout, leave the detent settings alone.

| Source | Layout | Sets and stops |
| --- | --- | --- |
| STECS | STECS | Five sets with three visible stops. **Show extra slots** reveals ten sets of four. |
| TECS using VKBDevCfg 0.93.89 | TECS · 0.93.89 | Ten sets of four or an extended table of up to 16 sets sharing 64 records. |
| TECS using the 0.94.52 layout | TECS · 0.94.52 | Five named sets of five, available for offline XT2 files only. |
| TECS detent database from 0.94.52 | Open the `.dtb` file from Home | 99 entries with up to five stops each and a combined limit of 299 stops. |

**USB IDs `013D`, `013E` and `013F`** appear in utilities with incompatible layouts. Starting with Unleashed 0.14, the live editor protects the detent tables and set names on these devices. You can still change unrelated settings. On earlier releases, avoid writing detent changes to these IDs. The [layout notes](BLOCK-GLOBAL.md#54-detents-0xb000xdb1) explain the evidence.

## Set up a STECS frame

1. Back up the profile. [Calibrate the throttle](AXES.md#quick-setup) before measuring positions and confirm travel in the tester.
2. Open **Detents**. Choose the set number for this frame. Set 1 is usually kept free. **Copy set** replaces all stops on the destination, including hidden ones. The active set stays the same until you use **Make set active**.
3. Enable detents, select a numbered stop and choose its shape. **Off** keeps the stored position and settings. **Clear detent** clears the record.
4. Choose the left or right lever. Rest it at one edge and choose **Capture first edge**. Move through the stop and choose **Capture second edge**. Review the centre and width before choosing **Apply measurement**. Capture order does not matter. You can also enter the position and width directly.
5. Check the chart and the overlap warnings. Repeat for the other stops. Choose the frame's set as active and review your changes before exporting a copy or writing to hardware.
6. Confirm the response with the [controller tester](TESTER.md) and the target game. If it is unexpected, stop and review the original profile and sensor calibration.

For an event, choose the region that should trigger it and set the first button line. The normal pair uses that line and the following line. The two-sided event uses four consecutive lines. Line zero disables button output. Follow a numbered line to inspect its assignment in **Buttons**. A detent can overlap another region or reuse another line, so check warnings before relying on it.

## Reuse stops across profiles

Use the detent **Clipboard** if you have measured a frame and want to reuse the measurements in another game profile.

1. Select a set in the source workspace and open **Clipboard**. Choose a range and **Copy selection**.
2. Switch workspaces or [open another profile](PROFILES.md#switch-controllers) in the same window. Go to **Detents**, select the first destination set and open **Clipboard** again.
3. Choose **Positions and widths only** to keep the destination button events, curve correction, names and other settings. The two profiles must use the same layout, table and stop shapes in the same order. Disabled positions stay untouched. This option works across firmware versions if the measurements are in range.
4. Leave that option off to replace whole records, including any hidden slots, event lines and set names. This needs the same firmware. Inspect the preview and confirm the referenced buttons in the destination.
5. Choose **Paste into draft**. The whole range can be undone together. The active set and controller calibration stay unchanged. Review before writing or exporting.

The internal clipboard is temporary and never touches your system clipboard. Clear it in the dialog or reload the window. It stores only the selected records and source details. **Show extra slots** if you need to paste into STECS sets 6 through 10. A full extended table can accept replacements as long as the complete range fits.

## Manage a TECS database

The offline database editor is experimental. It implements the file format inferred from VKBDevCfg 0.94.52. It has been tested with constructed files. Compatibility with user-created databases and operation on a physical TECS still need verification.

* Choose **New detent database** on Home or open a `.dtb` with **Open a profile**. You can also drop one file on Home.
* Name the database and the current set. New names can use up to 15 printable ASCII characters. An unfamiliar character in existing text appears as `�`. The original bytes remain intact unless you change that name.
* Use **Add detent** to create a stop. Select a numbered chip or region in the chart to edit it. **Off** keeps a record. **Remove detent** frees its space. **Clear set** removes both the stops and the name.
* Find sets by number or name. **Hide empty** keeps named sets visible. The arrow buttons exchange adjacent sets. **Copy set** lets you choose a destination to replace.
* **Undo** and **Redo** cover changes to the whole database. Use **Export .dtb** or Ctrl/⌘ S and confirm that your browser saved the download. Store it separately from a controller profile or macro bank.

### Transfer one set

1. Open an XT2 `.cfg` or raw `.bin` profile from Home. Go to **Detents** and select **TECS · 0.94.52** only for a matching file.
2. Select one of the five profile sets and choose **Transfer .dtb**. Start a new database or open an existing one. Select the database entry and review the two summaries.
3. **To profile** → **Replace in draft** copies the stored name and complete eight-byte records. It clears all unused positions in that profile set. Undo restores the whole set. Use **Save profile** to export the updated configuration.
4. **To database** → **Export .dtb** writes a database copy. It uses the profile name for that set and packs its active stops in order. Positions marked Off are omitted. The source profile stays unchanged.

These operations send no controller commands. A detent database and an XT2 block are both 4,096 bytes. Keep the correct filename extension. The app rejects a malformed count table, truncated data or growth that would overwrite unindexed records.

## File structure

The raw database has no confirmed identifying signature. All offsets and indices below are zero-based.

| Bytes | Contents |
| --- | --- |
| `0x000–0x004` | Preserved header bytes. |
| `0x005–0x067` | 99 record counts in the low four bits. The upper bits stay with their original positions. |
| `0x068–0x077` | Database title, 16 bytes. |
| `0x078–0x6A7` | 99 set names, 16 bytes each. |
| `0x6A8–0xFFF` | Contiguous eight-byte records, in set order. The counts determine boundaries. |

In VKBDevCfg 0.94.52, the file reader and writer at `0x004CE5D8` and `0x004CCF68` operate on the complete 4 KiB file. The index reader at `0x004C7DBC` advances by eight bytes per record. The generator at `0x004C85E8` stops at 99 sets. A 100th count would consume the first byte of the database title. Set exchange and profile transfer appear at `0x004CC2EC`, `0x004CC454` and `0x004D0588`. This evidence establishes a file layout. It does not establish a compatible firmware or a safe live protocol.
