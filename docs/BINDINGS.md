# Game binding sheets

Open **Binding sheets** in a workspace, **Bindings** in the V20 editor or **Record game actions** in a device report. [Try a Gladiator EVO sheet](https://weldawadyathink.github.io/vkb-unleashed/?demo&tab=bindings) with no hardware.

A sheet records what you assign to each control in a game. It never edits the game or writes a controller setting. You can keep a sheet for every aircraft, vehicle or role using the same controller profile.

## Fill in a sheet

1. Give the sheet a title. Add any reminders to **Notes**.
2. Find a control by name, number, output or game action. The table follows the current editor draft, including any [local control names](CONTROL-MAPS.md#give-controls-local-names). Select a control name to visit the corresponding profile setting.
3. Type an action in the space beneath or beside the controller output. Press Enter to move down that column. **Shift layers** adds two more action columns. The axis table uses logical output numbers.
4. With a connected controller, enable **Select by pressing a control** and pick a layer. In V20, first choose **Watch buttons**. Automatic selection pauses when the running profile differs from the slot in the editor. A button press clears filters and selects its action. This needs physical line reports. The button you press still runs the installed controller settings.
5. Use **Save sheet** or Ctrl/⌘ S to keep a local copy. **Sheets** opens the library. Update a sheet or save a copy with another name. Undo and redo on this page apply only to the sheet.

V20 sheets support 32 logical axes and 128 contacts on three layers. The table uses unit numbers and contacts in the current draft. Select a line to open its physical contact. Complex functions such as Tempo can produce different outputs depending on how you press a button. The sheet gives the function name for these routes. The [V20 report](V20.md#print-or-export-assignments) has details for each layer. Diagrams apply to supported Classic, XT and XT2 layouts.

Sheets remain in their workspace while you switch tools or controllers. Closing a workspace discards unsaved changes after confirmation. Browser and desktop libraries are separate. **Export JSON** saves the complete sheet, including notes, selected control names, previous output labels and game actions. The export leaves out the hardware ID and profile data. Check these names and notes before sharing.

## Reuse and review

Open **Sheets → Import JSON** on the other computer or choose a saved sheet. The preview shows the number of actions that need review. Imported files open as new drafts. Save a copy before leaving.

Sheets follow physical line numbers and logical axis slots. If an action refers to a different label or output, choose **Review bindings**. Compare the old and current settings before accepting the current output or removing the action. Editing the action alone keeps the warning. Actions on missing axes remain visible for review. For example, a note on V20 axis 32 survives a round trip through an eight-axis profile. You can remove such an action or keep it for another controller. Switching between V20 and earlier formats flags previous labels for review.

A sheet with any action on axes 17–32 uses JSON version 2. Open it in VKB Unleashed 0.14 or later. All other sheets still export as version 1.

The comparison uses the displayed labels and routes. Firmware timing, macros, Boolean rules, game mapping, module wiring and the fitted hardware can change the result without changing those labels. Test the actual outputs in the [controller tester](TESTER.md).

## Transfer VKB diagram labels

Open **VKB diagram INI** from a binding sheet. Use the INI saved by **Visual Mapping → Diagram** in VKBDevCfg. A diagram holds text for physical contacts, and some versions also have an axis list. The file does not describe the joystick outputs that those controls send.

1. Select **Open diagram INI**. Check the encoding if accents or Cyrillic labels look wrong. Select the source diagram when the file has more than one. Early files can have seven, starting with `[Diagram]` and ending with `[Diagram7]`. A numbered diagram is a separate set of labels. Choose the intended module or controller yourself.
2. Confirm **Line numbering** against a familiar control. The [NJoy32 guide](https://www.njoy32.vkb-sim.pro/home/configurator/visual-mapping-diagram) and VKBDevCfg-C 0.93.89 use `Line10` for physical line 10. A later build appears to store it under `Line11`. **0.94.52** moves each button label back one position on import and forward one on export. It is experimental. The INI file cannot reliably identify that version.
3. Choose **Normal**, **Shift 1** or **Shift 2**. The chosen layer affects the button labels only. Check **Include shared axis labels** to include the file's `[Axes]` section when present. Axis numbers never shift. The diagram supports axes 1–16.
4. Review the controls and their outputs. Only empty cells start selected. Check a row to replace its note. A name over 96 characters, an unavailable control or an unchanged entry cannot be selected. Changing a section, encoding or layer resets the selection. **Apply labels** is one undo step.
5. To create a new INI, choose **Export INI**. Check the numbering, layer, text preview and any omissions. Changed assignments need review before export. The 0.94.52 layout cannot fit physical line 128. **Save diagram INI** writes the selected layer and available axes in UTF-16 LE. It excludes device IDs, profile IDs, sheet notes, font settings and other INI sections. Use **Export JSON** to retain all sheet data.

The reader accepts INI files up to 256 KiB. Import and export act on the current sheet only. Confirm actual line numbers if the fitted grip, register assignments or module order change.

### Diagram format evidence

In VKBDevCfg-C 0.93.89, the diagram editor at `0x0048CA40` subtracts one from the physical number before indexing the edit boxes. `SyncENs` at `0x004A1E38` copies those labels. The saver at `0x004A1F34` adds one to each index and writes up to seven sections.

VKBDevCfg-C 0.94.52 passes the physical number directly to the edit box creator at `0x0049347C` from `0x0049560F`. Axis edit boxes start at tag 1000. `SyncEdits` at `0x004AEC20` copies the input arrays by index. The writer at `0x004AED3C` still adds one when creating `Line` and `Axis` keys. This is a static interpretation. Verify the preview against the source diagram before applying it.

## Import DCS World bindings

1. In DCS World, save the joystick column for one aircraft and controller. Use the matching controller workspace in Unleashed. A [DCS joystick profile](https://forum.dcs.world/topic/183972-help-understanding-joystick-profiles/) stores changes to the aircraft defaults. It can leave out working bindings that you never changed.
2. Choose **Import DCS bindings → Open .diff.lua**. Review the action, DCS input and proposed sheet control. The controller profile can send a different number than the physical line. In the Gladiator example, the first trigger on line 10 sends `JOY_BTN1`.
3. Only direct, unambiguous matches on empty controls start selected. Check the selected total across all pages and filters. **Clear all** starts over without selections. **Reset all choices** restores the initial suggestions.
4. Choose **Needs a choice** to see remaining conflicts, game modifiers, multiple outputs, extra virtual controllers and unsupported keys. **Place** lets you pick a control, adjust the wording or explicitly replace an existing note. Each sheet cell holds one label. Combine names yourself if several game commands share a button.
5. Choose **Removed in DCS** to inspect cleared defaults. They never clear notes. Choose **Selected** to check your choices. **Apply to sheet** changes all selected labels in one undo step. Save the sheet when you are satisfied.

DCS modifiers appear in the label. They can come from a keyboard or another device. Only choose a hardware Shift column if it sends the intended output. Slider order depends on the game, so confirm each slider. The importer cannot infer missing default bindings, multi-step functions, virtual joystick numbering or the installed hardware. Verify the result in DCS.

Files stay local. Unleashed accepts literal UTF-8 `.diff.lua` data tables up to 1 MiB and 4,096 changes. It never runs Lua or copies the filename into a sheet. The action label is limited to 96 characters. Importing a file leaves axis filters, DCS files and controller settings untouched.

The reference implementation is the diagram load command in VKBDevCfg-C 0.94.52 at `0x004AF7BC`, with the DCS reader at `0x004531B4`. We also checked the data layout using [Gladiator EVO profiles](https://github.com/gmaghera/dcs-flight-controls) and [Gunfighter profiles](https://github.com/ashchan/dcs-bindings).

## Both Gladiator binding sheets

Open [Dual Gladiators](CONTROL-MAPS.md#dual-gladiators) and choose **Both binding sheets** for a single-page reference. Set **Grip & base** separately on each hand first. The picture uses the current drafts in both editors, including unapplied profile changes. The live input view uses the last read configurations.

1. Choose a layer for each hand. If the shifted output is identical to Normal, its Normal action appears until you give the layer its own note. Axes use one action across all layers.
2. Choose a row by mouse, touch or keyboard. Enter a game action and choose **Apply note**. Clearing the action removes that layer’s note. These notes stay in the individual sheets. They do not bind controls in a game or write to a controller.
3. Use **Open left sheet** or **Open right sheet** for that hand’s full table, undo history, saved copies and review of changed outputs. Save each sheet separately to keep your edits after closing its workspace.
4. **Save PNG** exports a 3104 × 2132 picture. Choose **Print / PDF** in a browser or **Save PDF** on desktop for one landscape A4 page. On a narrow screen, scroll across the picture to reach the other hand.

The reference shows the grip and base controls, up to six axes and the first four nonempty note lines per hand. An exclamation mark flags an assignment to check. An ellipsis marks shortened text. Use the full tables for other inputs and complete notes.

## Print and share

- **Print / PDF** in the browser or **Save PDF** on desktop uses the current view. Use **With actions** for a compact table or **In use** for a blank worksheet with space to write. The table includes the full notes. **CSV** follows the visible rows and layers.
- On a supported Gladiator SCG layout, choose **Stick diagram** for the standard or Omni Throttle illustration. Select the layer to print. Choose a row to return to its game action. **Save PNG** saves the illustrated layer at double resolution.
- Choose **Panel diagram** for a [supported module](CONTROL-MAPS.md#panel-diagrams). Select the panel and layer. Choose a control or row to edit its action. **Save PNG** exports a 2560 × 1700 reference. Print one panel per landscape A4 page. The panel’s # numbers refer to contact lines and AX numbers refer to logical axes.
- The first number is the physical line, A identifies an axis and B identifies a joystick button. A shifted output matching the normal one uses the normal action on the diagram unless you supplied a different note. An exclamation mark indicates a route to review.
- The stick diagram uses the chosen grip and base layout with up to six standard axes. Long lines and notes are shortened to fit. Check the table for expansion modules, additional axes and full text. A profile file may lack a USB product ID to identify an Omni adapter.
