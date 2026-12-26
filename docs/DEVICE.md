# Device settings

These settings affect the whole controller. Make a [backup](PROFILES.md) and change one group at a time. For a V20 controller use [Configure the controller and hats](V20.md#configure-the-controller-and-hats).

## USB, keyboard and media

In **USB & keys**, check how many outputs the operating system can see. Review imported key, media and system actions first. Some actions can send power commands. A keyboard shortcut needs both logical mapping and the virtual keyboard. When held modifiers do not work as expected, check whether the keyboard uses Modified mode. Classic mode supports key combinations.

Set the actual key or media action on a logical output in [Buttons](BUTTONS.md). See [Macros](MACROS.md#build-a-keyboard-sequence) for sequences.

Changing the USB identity can invalidate game bindings and require a new permission grant. Keep the original product ID unless you know the hardware and firmware support the intended setting. A hidden vendor interface can prevent configuration access.

### Profile names and IDs

Open **Device settings → USB & keys → Profile names** on a Classic, XT or XT2 profile. The **User profile ID** is a number from 0 to 255 stored in the configuration. It is independent of the USB product ID and the controller’s onboard slot number. The local name table is shared by all controllers in this browser or desktop app.

1. Choose an ID and type a label. **Save name** stores the text locally. **Remove name** deletes only that entry. Neither action edits the draft.
2. To use a different ID, choose **Use ID … in draft**. Undo reverses this change. Save or export the profile to keep the number. In **Save profile**, you can also use its local name for the library copy.
3. In **Diagnostics**, use **Read device info**. Onboard slots that advertise a nonzero ID show that number, its local name if present, and the controller’s own description. The same labels appear when switching slots or assigning desktop game rules. Verify the slot before using it. Several profiles can share one ID.

**Open names INI** reads `Profile N=Name` entries from `[ProfileNames]` in `VKB-ProfileID.ini`, `[User]` in `zconfig.ini`, or `[Profiles]` in `zconfig_GNX_profiles.ini`. Other settings stay out of the app. Check the preview and choose a Windows encoding if necessary. Conflicting local names are kept unless you select **Replace conflicting local names**. Unrelated entries remain intact.

**Export VKB-ProfileID.ini** saves all local names as a Unicode INI file. This is separate from a profile or library export. Keep a backup of an existing INI before replacing it. Test non-English text with your utility version. The original software may use the Windows system code page.

The [NJoy32 guide, section 2.4.8](https://cdn.shopify.com/s/files/1/0808/7827/2731/files/Njoy32_2_19_En.pdf?v=1769327192#page=26) describes the older User section. VKBDevCfg-C 0.93.89 and 0.94.52 read name tables at `0x0040F24C` and `0x0040F72C`. VKB-Link 0.8.2 loads the ProfileNames section at `0x004039B8` and reads the high byte of each slot’s eight-digit USB attribute at `0x00406877`. ID zero leaves the original slot text in place. The standard editor stores the ID at [byte 0x1B](BLOCK-GLOBAL.md). This mapping has file and simulated USB tests.

## Timing and trim

Open **Timing & trim** to review shared button timing, encoder settings, trim behavior and fixed axes. Check the [encoder assignment](BUTTONS.md#set-up-an-encoder) before changing a shared value. Several controls may use the same setting.

## POV hats and mouse

Use **POV hats** to select the direction sources and check the hat assignment. For a mini-stick that switches between modes, review [mini-stick switching](BUTTONS.md#mini-stick-switching). A virtual mouse can also use the mini-stick.

Under **Mouse**, verify center and deadzone settings before enabling continuous movement. Set both screen dimensions for absolute positioning. Select a screen point, then click the preview or enter coordinates. On Classic profiles there is one point. Assign clicks, scrolling and point jumps in **Buttons**.

### Button lines and mouse sources

* **Buttons V** targets virtual lines and **Buttons L** targets logical lines. For newer XT2 files, **Buttons P** targets physical lines. VKB Unleashed uses 2.21.3 as an inferred starting point for this experimental option. V20 uses separate physical and virtual tables and has no **Buttons P** option here.
* Check the full range under **First button**. With **Buttons P**, an eight-way hat reserves eight lines in **Sequential** and four in **Simultaneous**, where diagonals use adjacent directions together. Use **Inspect line** to see the first destination. If two hats share lines on the same layer the editor lists the overlap.
* For firmware 2.22.5 or later, an axis-driven hat with **Relative mouse** or **Absolute mouse** offers **Mouse source** with the original `LA Input` and `PA Normal` labels. This field shares the Numpad center bit, so recheck it after changing outputs. On XT2, changing the type to **Discrete** switches back to POV output.

The [file layout and version evidence](BLOCK-GLOBAL.md#later-hat-outputs) come from comparing utilities. Test the actual outputs on the controller before relying on a new assignment.

### Earlier hat formats

VKB changed the format of the hat records. On older profiles, compare the format shown above the hat with the original configurator. Keep a copy before editing, especially when moving a profile between firmware versions.

* **Classic before 1.83** — Use **Buttons → POV switch** for directional assignments and **USB & keys** for the hat count. The app leaves the area used by later hat records alone.
* **Classic 1.83 through 1.85** — The [0.79.99 layout](BLOCK-GLOBAL.md#earlier-hat-layouts) packs the two axis numbers across the first two bytes. Type includes **4-way switch** and **Numpad**. An axis stored as zero is kept as an unlisted value. Confirm its behavior before replacing it.
* **1.86 through 1.88** — **Button directions** chooses eight separate buttons or four combined directions. The deadzone changes in 5% steps. The starting line on 1.86 and 1.87 is uncertain, so the app keeps its value and avoids both possible ranges when choosing a spare line.
* **1.89 through 2.00.0** — Four-way and eight-way hats have separate types. These profiles use two output bits. Changing the output leaves the neighboring flag untouched.

Those version boundaries are estimates from archived tools and files. The older Numpad key data is preserved. If the displayed layout disagrees with the original utility, stop before saving changes and [record the difference](CHECKS.md#share-an-observation).

## Modules and ports

Check the module order and address ranges against the controller you actually connected. Use the [control map](CONTROL-MAPS.md#names-and-module-positions) to identify the module behind a contact. For NXT hardware see [Scan connected NXT modules](AXES.md#scan-connected-nxt-modules).

Use **Ports** to inspect connections and **Modules** for unit settings. Keep a copy of the original configuration before adjusting addresses. A wrong assignment can leave buttons or LEDs unavailable. Check [lighting hardware](LIGHTING.md#hardware-and-channels) for serial strip settings.

## Inspect changes

Use **Summary** and **Device report** to inspect assignments. Open **Review** to see the changed fields. **Block map** displays the original and draft values in hexadecimal and binary, including fields the editor cannot yet interpret. The map is read-only. Keep your original file to restore unknown settings.

* Use **Next change** and **Previous change** to cycle through changed settings. These buttons skip the first eight bytes, including the automatically calculated checksum.
* Enter a **Hex address** such as `31C` or `0x31C` and choose **Go** to inspect that location. The folding trigger and brake lever are separate regions. They refer to those specific controls on compatible grips. The SCG Premium rapid-fire trigger is a pair of [button contacts](CONTROL-MAPS.md#check-both-grips).
* Select a byte to keep it selected after hovering elsewhere. Move with the arrow keys, **Home** and **End**, or use **Ctrl+Home** and **Ctrl+End** for the whole profile. The number of bytes in each row adapts to the window.
