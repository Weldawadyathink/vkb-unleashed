# Profiles, controller labels and onboard slots

## Saving and moving settings

Choose [the correct USB format](FORMATS.md) for older controllers. The library shows the format of each saved profile.

- **Save** keeps a named profile in this browser or desktop app. **Export .cfg** saves a portable file. The library lives in local site data and can be cleared. Keep your own copy of the original before making changes.
- [VKB profile backups](FORMATS.md#open-a-profile-backup) with a `.bak` extension can be opened directly. Export a new `.cfg` to keep both versions.
- Open **Profile library** to compare a profile, backup or file with your current draft. **Keep calibration** retains local sensor and folding-trigger calibration, controller address, USB product ID and serial, interface visibility and undocumented tables. **Select sections** lets you copy a subset. **Entire profile** includes module and calibration settings.
- Loading settings updates the draft. Review the changes before writing. On a device write, VKB Unleashed checks the same physical unit, verifies the last configuration, saves a recovery file locally and compares the settings after restart. Firmware, controller type and interface checks still apply to imported files.
- The library retains up to 20 recent automatic configuration backups per unit. [Desktop game rules](../app/README.md#desktop-game-profiles) can use the desktop library or switch between onboard slots. [Macro banks](MACROS.md) are separate files and have their own read, save and write actions.

## Back up several libraries

Choose **Library backup** at the bottom of Home. You can move saved profiles, backups, macro banks, V20 copies and binding sheets together between the browser and desktop, or between two computers. Keep the ZIP private. It can contain key sequences, controller settings and game actions.

1. Save each open draft first. Choose **Library backup** or **Refresh saved copies**. The list is a snapshot. An edit saved after you opened it needs a refresh.
2. Search by name or controller, or choose a file type. **Select all matching** includes all results in the current filter. Changing the filter keeps earlier selections. **Clear selection** clears the entire list.
3. Control names and desktop game rules are off by default. If selected, they travel as JSON files. Controller numbers group related files within this export. They are independent of USB identifiers and workspace numbers. Review any warning about an omitted file. For example, a rule that lost its library profile needs repair before export.
4. Choose **Save backup ZIP**. The app checks the archive before asking for a download. For more than 4,096 files or 24 MiB including the index, select smaller groups. Save the ZIP somewhere safe outside the app.
5. At the destination, drop the ZIP on Home or use **Library backup → Open backup ZIP**. The app checks the contents before showing the selection. Choose **Import copies**. Profiles and macros, V20 files and binding sheets are saved in separate transactions. Check each result. You can retry a failed group. Exact copies are skipped and conflicting names get a numbered suffix.
6. Under **Apply separately**, choose **Save JSON** for a desired set of [control names](CONTROL-MAPS.md#give-controls-local-names) or [game rules](#transfer-game-rules). Select the intended controller before importing its file. Review any slot or library match again.

The archive excludes device identifiers, permission to write, V20 restore marks and app preferences. No controller is needed to import. Unsaved drafts and files outside the app’s libraries, such as standalone detent databases and recordings, need their own backups. Checksums can detect damage. Only open files from a source you trust.

## Open several files from home

Choose **Open a profile** or drop files onto the home screen. A single profile or macro bank, including a `.mcr.bak`, opens directly. Selecting several profiles, macro banks or a [profile ZIP](#open-a-zip-of-vkb-profiles) opens a local preview. Check the selected rows, then choose **Import selected copies**. Cancelling keeps your library unchanged. A preview never writes to a controller.

* Select V20 pairs together, separately from ordinary profiles. A group of V20 pairs opens the V20 transfer preview.
* Open one exported VKB Unleashed library or recovery ZIP at a time. The app routes original-format ZIPs to their own checks, including renamed copies. For an unusual archive, try the corresponding library or recovery ZIP picker directly.
* Use **Firmware guide → Check files** to identify firmware. Open detent databases one at a time. Keep tester recordings separate from profiles.

## Rebuild settings after a firmware update

Start by reading the controller on its new firmware. Follow the controller instructions for resetting defaults and recalibrating. Save the new profile separately so you can return to it.

1. Open **Profile library** in the new workspace. Choose **Open from disk** for an older file, or **Compare** beside a saved copy. Backups are on a separate tab.
2. If the firmware differs, choose **Rebuild settings**. Expand the groups to see the current and proposed values. No settings are selected initially. Select individual rows or a whole group. Inspect keyboard shortcuts carefully.
3. Check **Skipped settings** for differences that need manual attention. Choose **Review rebuild** to inspect named settings and byte changes. **Load into editor** adds a single undo step. No USB transfer takes place.
4. Recreate any other functions you need. Review the complete draft before writing. Verify each output, both ends of each axis and the centre after restart.

The file and draft need a valid checksum, matching profile size, controller type, device-owned header, major firmware version and compatible module input layouts. A right-hand SCG and a left-hand SCG can share a controller type while using different grips. The app checks the module slots too. Custom wiring still needs manual comparison.

This tool rebuilds only selected, decoded values on the current draft. That includes inversion and deadzones on matching axes, gains for curves with matching active sensors and [button switches](AXES.md#button-controlled-curves), joystick outputs, plain button Shift destinations, keyboard shortcuts and pulse timing. A shortcut requires an enabled keyboard and logical mapping. Module setup, calibration, USB settings, physical button functions, lighting, advanced routing, detents and macro banks stay with the destination. Check these separately. The full profile transfer still requires an exact firmware match. An offline V20 draft can also [import selected settings from an older profile](V20.md#import-an-older-profile).

## Transfer a library

Use [Transfer V20 library](V20.md#transfer-a-v20-library) for saved V20 files or [Back up all slots](V20.md#back-up-all-occupied-slots) for an original set of raw V20 records. Both formats have their own import checks.

To move local files between a browser, the desktop app and another computer, choose **Profile library → Transfer library**. A library ZIP works offline. It contains saved profiles and macro banks. Use a [controller recovery ZIP](#recovery-archives-and-factory-resets) for a snapshot of the data currently on one controller.

1. In **Export**, choose entries. The default selects named profiles and macro banks. Select any automatic backups you also want. Search filters the list and the **Select matching** and **Deselect matching** actions. Check the total selected count before exporting.
2. Choose **Export library ZIP**. The app verifies the new archive before requesting a download. Keep the ZIP private. The files can include calibration, hardware details, keyboard actions and notes. The archive contains ordinary `.cfg` and `.mcr` files with a JSON index and SHA-256 checksums. Checksums detect damage. Only use files from sources you trust.
3. On the destination, choose **Transfer library → Import → Open library ZIP**. Review the names, dates and notes, then choose **Import selected copies**. Existing entries stay in place. The app skips identical copies and numbers conflicting names. Find imported macro banks under **Macros → Macro files**. Automatic backups keep their backup status.
4. Review keyboard and mouse actions before using any imported data. Importing does not communicate with USB. Game rules, local device identifiers and verified status stay behind. To use automatic writes, verify the settings on the intended controller and save a new named profile from its readback.

A transfer can contain up to 4,096 entries and 24 MiB. Split larger collections into smaller selections. Opening the library ZIP checks all members before offering any for import. A failed save leaves the previous library intact.

## Open both Gladiator profiles

On the start screen, select both profile files together or drop a ZIP from **Save originals** or **Save drafts**. In the file preview choose **Open in Dual Gladiators**. The same shortcut works in **Profile library → Transfer library** when exactly two compatible profiles are selected. Deselect unrelated files first.

The app looks for opposite configured Space Combat grips, even if the filenames disagree. This opens two new offline workspaces. It keeps the original files, library, existing workspaces and connected controllers unchanged. Use **Save profile** in an editor to keep a copy. The [paired view](CONTROL-MAPS.md#dual-gladiators) remembers your workspace choices while the app stays open.

## Back up both Gladiators

**Save originals (ZIP)** keeps the two profiles as last read or opened. If either has been edited, **Save drafts (ZIP)** keeps the current settings of both profiles. Each ZIP has two `.cfg` files. Draft filenames include `draft`. If an edit changed the grip, review the modules or save the file on its own. These exports leave the workspaces open and preserve their undo histories. Neither includes macros or game notes.

For a fresh read of both connected controllers, use **Dual Gladiators → Back up both sticks**. You can rehearse this with the [paired demo](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual). Demo backups contain synthetic profiles.

1. Close other controller utilities and check the selected left and right workspaces. Return both controllers to slot 0. Keep both connected until the read finishes.
2. Choose **Read left inventory** and **Read right inventory** when available. Review the slot numbers for each hand. If a list is unavailable, you can explicitly limit that stick to its primary profile. You may need the desktop app to access USB strings.
3. Choose whether to include supported macro banks. Keep this archive private. Macros can include typed text.
4. Choose **Read and verify both**. The app checks both controllers, reads each reported slot in turn and returns its transfer selector to the primary. If a controller changes or a read fails, there is no partial ZIP. Check the named controller in its workspace before trying again.
5. Review the copies, then choose **Save library ZIP**. This omits draft edits, binding sheets and game rules. Saving the ZIP leaves both controllers and local libraries unchanged.
6. Open the ZIP from Home. **Import selected copies** adds profile backups and macro files to your local library. To open just the two primary profiles offline, choose **Deselect matching**, filter for `Slot 0`, choose **Select matching**, then **Open in Dual Gladiators**.

## Bring in VKB files from a folder

1. Open **Profile library → Transfer library → Import**. Choose **Select VKB files** or, in browsers that support it, **Select folder**. Folder selection includes subfolders. Select a specific VKB folder so the app has access only to the files you intend to share with it.
2. Review the results. The app checks Classic, XT and XT2 profiles (`.cfg` or raw `.bin`), backups (`.bak`) and macro banks (`.mcr`). It ignores unrelated extensions. Expand **Files that couldn’t be opened** for details. Open two-record files separately in [V20](V20.md). Use the [detent editor](DETENTS.md) for `.dtb` files.
3. Filter by name, format or firmware. **Select matching** and **Deselect matching** apply to all matching pages. The total includes selections outside the filter. Choose **Import selected copies** to save, or **Library** to discard the preview. Choosing another source also replaces the preview.
4. Look under **Profiles**, **Backups** or **Macro files**. A `.bak` keeps its backup status. Raw profiles are stored as equivalent `.cfg` files. The app uses the filename and modification time, leaves the originals alone and never saves directory paths. A repeated import skips matching copies. Different settings under the same name get a number.

### Open a ZIP of VKB profiles

Use **Select VKB files** to choose one or more ZIPs of profiles, including older VKB downloads. The preview can combine these with individual files. Folder selection leaves archives alone. For a VKB Unleashed backup, use **Open library ZIP**, **Open recovery ZIP** or the V20 backup tool so the app can verify the index.

A profile ZIP can contain ordinary stored or deflated files and subfolders. The app checks archive entries before checking the enclosed profile or macro format. Nothing is extracted to disk. Readme files and nested archives are ignored. Keep the original archive to refer to any setup instructions. Split, encrypted and ZIP64 archives are unsupported. Select up to 128 ZIPs totalling 24 MiB and 8,192 entries including folders and unrelated files. If a ZIP fails its integrity check, the app leaves it out and continues with the other files.

Each selection can contain up to 4,096 matching files. Checking, importing and exporting work locally without a controller. Imported files have no controller identity or permission to start automatic writes. The macro bank marker alone cannot establish the file’s origin. Review its actions and timing before use.

## Start game detection on several controllers

Windows desktop 0.19 checks the current Windows session and supports executable names in any language. The [Windows process listing](https://learn.microsoft.com/en-us/windows/win32/api/wtsapi32/nf-wtsapi32-wtsenumerateprocessesw) runs locally. Only matches for the executable names in your rules go to the interface. Test each rule while the game is open. A failed scan stops detection without applying the exit rule.

Desktop builds from 0.9 have a shared game setup screen. [Start V20 detection separately](V20.md#switch-v20-slots-for-games) and choose **Keep watching and go home**. You can then check and stop that watcher from this screen. Open each controller once and configure **Game profiles** on each. Test the game name while the game is running. This check does not activate a slot or write to a controller.

1. Choose **Switch controller → Manage game detection**, or use **Manage game detection** on the home screen. Only open controllers with an enabled game rule and V20 controllers already watching appear.
2. Review the order, targets and action type on each controller. Select the controllers to start. **Select all ready** skips any already watching or blocked by unfinished edits. An automatic write can restart the controller during play. Any executable with the same name can trigger a match.
3. Choose **Start watching**. The app checks each controller’s rules against the local library. It verifies slots against the last review and checks the device baseline before arming automatic library writes. If any check fails, none of the selected controllers start watching. Previously active watchers stay on.
4. Check each workspace for the result. For an onboard rule, the app reads the target and checks the primary before sending a switch. This can delay switching on a slow connection. Once armed, switching runs one controller at a time. Each command is independent. If a later command fails, earlier changes stay in effect.
5. Return to **Manage game detection → Stop all watching** to end detection on all open controllers. To restore the primary profile after a temporary slot switch, use **Diagnostics → Switch to slot 0**.

**Desktop 0.21 and earlier** verify the slot when you start watching. A program that replaces it without disconnecting the controller can change what the rule activates. Stop detection before changing profiles, verify the rules and start again. This applies to XT2 and V20. Keep other configuration programs closed during use.

## Run in the background

Starting with desktop 0.16, game detection, T-Link, Z-Link and the modifier link add controls to the **Session** menu and a temporary tray or menu bar icon.

* Start the session first. Choose **Run in background** from the active tool. On Windows and macOS the window can hide behind the tray icon. Linux, full-screen windows and machines without a tray use ordinary minimize. Closing the window still ends the session.
* Choose **Show VKB Unleashed** to return. You can also open the app again from the same user account to bring back your window. Switching back to an existing session does not start another controller writer.
* The icon lists the number of controllers watching games and any active link. **Review needed** indicates a pending decision, disconnect or error in a controller workspace. Bring the app back to inspect the details. Game names and profile names stay out of the menu.
* Choose **Stop All Game Detection** to pause new switches across workspaces. Let any USB transfer already in progress finish. The current slot stays active. **Stop Controller Link** uses the same release sequence as the link's own Stop button. If USB has disconnected, confirm the controls are at rest before resuming.
* Focused keys and momentary on-screen controls release when you leave the window. The [modifier link](ZLINK.md#send-modifiers-from-the-computer) can keep explicitly latched switches. Gamepad availability varies in the background. The app does not start on login or restart these sessions automatically.

The labels for stored slots can also come from a [local profile ID table](DEVICE.md#profile-names-and-ids). Slot checks still use the actual stored settings and controller identity.

## Transfer game rules

Desktop **Game profiles → Transfer rules** moves the assignments for one controller. The separate JSON file lists game executable names, profile names and file checksums or onboard slot numbers. Keep it private. It contains no profile contents, USB identities, device verification results or instructions to enable automatic writes.

1. On the source, select **Export rules**. Edit or remove rules with missing or modified profiles first. Move any required library profiles with [Transfer library](#transfer-a-library).
2. On the destination, open the desired controller. If you have onboard rules, use **Read onboard profiles** first. Choose **Transfer rules → Open rules file**. Opening this tool pauses detection.
3. Select the rules to add. The app checks library files by their SHA-256 digest, including renamed copies. A name alone cannot establish a match. For each slot, choose **Verify slot** on the destination and review the differences. This reads the slot and restores the primary selection. The contents on a different controller can be different.
4. Choose **Import disabled rules**. Existing rules retain priority. Conflicts, including an existing exit rule, cannot be imported. Review each new rule and check its box when ready. Use **Edit rule** to change executable names between operating systems, switch a target or review a newer version. Editing a disabled rule leaves it disabled.
5. Library rules start in **Review first** mode. To allow automatic writes, edit the rule and choose a locally verified profile. Onboard rules can change live settings when enabled. Use **Start watching** to arm detection for this session.

## Switch controllers

Select the controller name at the top of the sidebar. On a narrow screen, open the navigation menu first. In [V20](V20.md#keep-several-profiles-open), choose **Switch controller** beside the file name. Choose **Open another** to return to the home screen, then connect a second controller or open a profile. The list shows each workspace’s number, name, connection, unsaved edits and any desktop game status. Choose a row to resume that workspace. Picking the same connected device again also returns to its workspace.

- Each workspace keeps its profile and macro drafts, undo history and current tool in memory. Keyboard shortcuts act on the visible workspace. Save your changes before closing or reloading the app.
- Switching stops that workspace’s input monitor and live T-Link or Z-Link session. A controller can be open in only one tool at a time. Disconnect a source in its own workspace before selecting it as a link input or opening it in the standalone tester.
- Desktop game detection continues on each controller where you started it. When several controllers match, the app handles their switches one at a time. Check each workspace for skipped actions or profiles awaiting review. A controller may restart while another is on screen.
- **Disconnect** or **Close workspace** closes just that workspace. The others remain on the home screen. If a device was unplugged, resume its workspace and choose **Reconnect** to check the original unit.

## Read optional USB strings

In **Diagnostics**, choose **Read device info** for the platform, generation, configuration status and onboard inventory. Choose **Read button labels** to use physical names supplied by the controller. Expand the result to jump to a numbered line in **Buttons**. Reading labels does not edit a profile or send a configuration command. The names last for this connection.

On the web, select the same device in the separate WebUSB picker. The browser or operating system can prevent opening the USB device even when ordinary WebHID configuration works. On desktop, a bundled native helper reads the same indices for an already granted product ID. Disconnect any other controller of that model if the choice would be ambiguous. Linux users may need the [optional USB rule](../app/README.md#linux-device-permissions).

The reader requests [T-Link support](LINK.md) (7), platform (8), configuration status (10), generation (12), multi-device information (13 and 15), reported revision (14), inventory (19) and profile descriptions (20–27), or physical button labels (100–199). It never requests the serial, email or product registration strings. The lower byte of a four-digit hex inventory prefixed with `#` is the occupied mask. The other byte is kept separately. `B#nn` in a label identifies the physical line, even when there are gaps. USB info is optional and depends on firmware. The revision appears only for an unambiguous `Mk2` or `Mk3` marker. It has no effect on grip identification, firmware selection or write access. A reported status of **Verified** describes the device's configuration flag. It does not confirm any app feature was tested on that hardware.

## Compare and import

For a left and right stick, check the hand shown in the incoming profile and in your workspace. The app checks grip records regardless of filenames. When these identify opposite hands, a compatible import opens **Select sections** with nothing selected. Leave **Modules and grips** unchecked to keep the local grip records. **Keep calibration** also imports the other profile’s grip settings. Button assignments follow line numbers, so check wiring, Shift destinations and any attached modules. Missing or conflicting grip records may prevent a warning. Header and firmware checks still apply.

**Keep calibration** selects all available sections and keeps their protected fields. With **Select sections**, trigger and brake settings belong to **Modules and grips**. The encoder multiplier table belongs to **Global settings, hats and mouse**. If you only import button assignments, check their multiplier slots against your current table.

Use **Entire profile** only for a backup you trust. It includes calibration, USB identity and data outside the decoded tables. The extra virtual mapping area at `0x900–0xAFF` appears under **Additional profile data** in write review. Selecting only **Buttons and logic** leaves it untouched. Automatic onboard switching rejects differences in that area.

**Review** shows setting names and previous and proposed values. On a profile import, these are your current draft and the result of the selected import mode. Before a write, these are the saved settings and the selected changes. Calibration, alternate slots, RAM and game profile previews use the same comparison.

A dash means the field is unavailable in that mode. For example, when an axis starts sharing a circular deadzone, its independent low deadzone disappears. Gains are shown in order from 10% to 100% travel. LED colors use red, green and blue values from 0 to 7. If the controller family is ambiguous, detent types may appear only in the byte view.

Large comparisons have a filter and a **Show more settings** control. Try a line number, axis name, shortcut or old value. Clear the filter to see all named settings. Expand any section below the table for its changed bytes and addresses. Always review those sections too, particularly when importing a file with fields the editor does not decode.

**Compare RAM** reads live settings and compares them with the last stored settings. **Read slot** temporarily selects an alternate profile, reads it and returns to the primary slot. It checks that the primary contents are unchanged even if reading the alternate failed. Close other tools and start with the primary slot active. If a restore cannot be verified, restart and reconnect before continuing.

VKB Unleashed uses the zero-based slot index sent in the controller command. Slot 0 is primary and 1–7 are alternates. The Windows chooser calls these profiles 1–8. The experimental XT2 chooser requires firmware newer than 2.19.E. Some products do not support multiple profiles. Inventory suppresses reads of empty slots when available. Without inventory, a controller that ignores selection may return the primary settings for any slot.

Use **Export .cfg** to archive a comparison or **Import settings** to merge it into the editor. The workspace keeps its existing baseline. Undo restores your previous draft.

## Switch the running profile

Use **Diagnostics → Read device info**. On an XT2 controller with an inventory and single-device status, **Running profile** lists the occupied slots. Choose a slot and review the selected mode before confirming. Check its bindings in advance, since switching can change axes, buttons and keyboard output immediately.

- **On the fly** requests a live switch.
- **Set active** may change the startup profile. The firmware may restart. The app cannot prove persistence without a restart.

On desktop, **Game profiles** can request an on-the-fly switch when a game starts or closes. The app reads and fingerprints the reviewed slots, then verifies them before each session. It disables automatic activation for changes to the controller’s interfaces, modules, calibration or unrecognized settings. A restart or new inventory invalidates the session’s checks.

Both options use a short command. Neither uploads a configuration. The app checks the controller identity and listens for a fresh joystick report with the requested slot. If a command fails, use **Check active slot** and move a control if needed. Return to slot 0 before changing stored settings. An active alternate does not replace the editor’s draft. The switcher requires an explicit single-device marker (`MD-`). An unknown status cannot confirm that mode. If a different profile becomes active during a backup or calibration, the app stops before committing settings. An interrupted calibration or section mask can require a power cycle and a new session.

These controls follow VKB-Link 0.8.2. Its `ShowTargetProfile` at `0x00406668` reads USB string 15, and `RBClick` at `0x004098BC` blocks switching for devices reporting `MD+`. VKB Unleashed also blocks switching if the mode string is absent or the second multi-device string reports multiple devices. See [the command catalogue](COMMANDS.md) for the wire values. No physical switch has been tested here.

## Check the primary before writing

On XT2 controllers with slot support, the profile currently running and the slot selected for reading or writing are independent. A previous utility or an interrupted session could leave a spare selected even when the stick reports slot 0.

- Close other configuration tools. Finish any pending operation and reconnect the controller before making changes. Keep a copy of your known-good settings outside the app.
- To check before editing, choose **Check device → Check primary slot**. With a draft open, use **Review → Check primary slot**. This compares the current selection, the last read and an explicit read of slot 0 on the same unit. A warning tells you if the two reads disagree. The command changes the transfer selection without activating a profile or writing settings.
- **Check now** normally reads the current selection. A match can be a match with a spare. When a previous primary selection or write is pending, the check requests slot 0 again. A failed read clears the previous comparison. Export any edits before loading a different copy.
- Use the current web app or desktop 0.24 and later. For a primary write, the app selects slot 0 and reads it back before saving a recovery copy. It selects slot 0 again immediately before sending the settings or a section mask. After restart, it selects slot 0 on the same controller before checking the result. These steps also apply to desktop game rules that write a profile.
- If a write was interrupted, reopen the same browser profile or desktop app within 24 hours and connect the same controller. If the local record is available, the app checks the stored settings again. A mismatch leaves a warning until you dismiss it or the record expires. This check does not resend the write.
- Recovery archives, factory resets, firmware preparation in normal mode, calibration and module discovery also check the primary before saving it. Onboard game rules verify the actual primary when you review a return to slot 0 and again just before switching.
- If the primary differs, the write stops. Choose **Check now** under **Check stored settings** and review the differences. Export your edits before choosing **Load controller settings**, then check again. If selection was interrupted, restart the controller and check again before writing.
- If an older preview reported a failed write, compare both the primary and any spare that was open with your backups. A failed check after restart does not guarantee the spare was untouched.

The selector has no separate acknowledgement. Identical contents alone cannot prove which slot a device returned. Keep other configuration tools closed while VKB Unleashed is connected.

## Write an alternate

1. Choose **Read device info**. The device must identify as XT2 and report a primary slot in its inventory. Select a slot from 1–7 and choose **Review slot write**.
2. The app checks the primary settings, selects and reads the alternate, then returns to the primary and verifies it. A supposedly empty slot must return all zeroes or all ones. An occupied slot must contain a valid, compatible profile different from the primary. Matching the primary could mean the controller ignored selection.
3. Review the entire draft against the existing contents. For an empty slot the comparison is with the primary. You can export an existing alternate here. Writing an exact copy of the primary prevents independent verification of which slot was read and blocks further writes to that alternate in this app.
4. Confirm the slot. The app backs up the primary and any existing alternate in your local library, verifies both sources have stayed unchanged, writes the selected profile and checks both profiles after restart. A failed or interrupted write can leave slot selection uncertain. Reconnect the controller, check the primary settings, then check the alternate. Refresh the inventory after every restart.

The current draft stays in the editor. The ordinary **Review** action still targets the primary configuration. This feature is experimental and has no physical hardware confirmation.

See [the command catalogue](COMMANDS.md) for the transfer sequence and generation flags. Onboard slot handling and the desktop string helper have automated tests with simulated devices. Physical device behavior remains to be confirmed.

## Write selected sections

Open **Review → Choose sections**. Only groups with changes appear. Clear the selection and check the edits you want to send. The comparison and **Export selection** show the exact combined profile. The app starts with the last controller read and merges selected changes. The normal write transfers that combined profile. After a successful readback, the draft keeps the remaining edits.

For example, changing a curve may also enable processing on the sensor. Both edits are part of **Response curves**. The anti-deadzone value next to the curve number belongs to **Logical axes**. Similarly, changing LED brightness leaves the release time in the same byte untouched. Recheck dependencies, especially virtual keyboard and mouse interfaces, when selecting only some sections.

**Also request the firmware mask** adds an experimental XT2 partial-write command before sending the combined profile. The app derives a mask from the selected data and includes the physical sensor bit for a curve-enable change. It omits this option for detents, unclassified data and a mask covering all eight sections. The packet must be acknowledged before any profile frames are sent. A controller that responds differently may reject this option. If confirmation fails, save your draft, restart the controller and reconnect before using the normal write.

The mask labels come from the configuration utility. Actual firmware coverage of individual fields can vary. A full profile readback checks selected and unselected settings.

## Recovery archives and factory resets

In **Diagnostics** use **Read device info** before choosing **Export recovery ZIP**. A fresh inventory includes each reported alternate profile. If your controller or driver cannot provide an inventory, the ZIP contains only slot 0 and, when selected and supported, the macro bank. The app reads stored data, so save any local edits separately. Keep this archive private. It includes controller settings and any recorded keystroke sequences.

The ZIP contains one ordinary `slot-N.cfg` per stored profile, optional `macros.mcr`, and `manifest.json` with the source product, date and SHA-256 file digests. The app opens the new archive and verifies every profile and macro byte before offering the download. An interrupted or corrupt member stops import. Digests detect damage but cannot establish who made the file.

Use **Profile library → Open recovery ZIP → Import copies** on the web or desktop. Preview the file list first. All profiles and the macro bank are added together as new local copies. Existing files and game rules remain intact. Find the bank in **Macros → Macro files**. Importing a ZIP never writes to hardware. Review settings and send each desired file separately. You can also extract the ZIP with a standard archive tool.

Before starting a firmware update or factory reset, refresh the inventory in the review screen. When changing a real device the app saves verified local backups and requests a ZIP download. Additional profiles can only be included if the controller supplied an inventory. Recheck all other slots independently. The archive contains no firmware image.

In **Calibration → Restore defaults**, full reset can erase every profile and macro. On XT2 with a valid inventory, **Selected slots** displays only populated profiles. An empty selection cannot be sent. If your firmware ignores the mask it could reset everything. Check the primary and refresh the inventory after restart. Actual reset behavior still needs hardware validation.

## Check a profile

Open **Device report → Check profile** to look for conflicts and values that the editor cannot offer in its menus or ranges. A stored value can be valid on another firmware version. Leave it alone unless you know what it controls. The check runs locally and never contacts the controller. It does not verify the wiring, establish write compatibility or replace the checks before a write. XT2 detents are skipped when the throttle layout is unknown.

* Select **Show original** before checking to inspect the file or last read. Check the draft and choose **Only new** to narrow the list to findings introduced since then.
* Search for a setting or line number and use **Inspect** to open its editor. The editor keeps your current draft even if you inspected the original.
* **Export filtered JSON** includes the format, firmware, draft status and all matching findings, including results beyond the visible page. It leaves out file names and raw profile data. Review the settings in the report before sharing it.

For V20, open [Report → Check profile](V20.md#check-a-profile).

## Print or share assignments

For game actions, notes and illustrated layouts, use [Binding sheets](BINDINGS.md). Each sheet is saved separately from the controller profile.

Open **Device report** and choose **In use**, **All records** or **Edited records**. Search for a name, function or output. Selecting the number on a button or axis opens the corresponding editor. **Show original** switches back to the configuration you opened or last read. An asterisk marks a changed record. For a short reference sheet, turn off the sections you do not need.

* The physical function describes the contact. The logical output belongs to that numbered line. **Normal**, **Shift 1** and **Shift 2** show how the contact is routed, including alternate destination lines. A dash in a Shift column repeats the normal action. Encoders can route to two consecutive buttons or adjust a trimmer.
* The axis table lists the sensor source, precision, low or centre and high deadzones, anti-deadzone, and selected response curve. The Boolean table lists the current operations, inputs and targets.
* Select **Function details** for the extra parameters on screen or on paper. Use **Print / PDF** in the browser or **Save PDF** on desktop. CSV and JSON always include those parameters. Every export follows the search and section filters. The report may include personal control labels and keyboard shortcuts.

Reports describe the configuration. Time-dependent actions, macros, modal switches and Boolean feedback can change what a game receives. Check actual behavior with the input monitor. For restoration keep the original profile or a recovery ZIP.
