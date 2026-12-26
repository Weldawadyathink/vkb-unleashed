# Game binding sheets

Open **Binding sheets** in a workspace or choose **Record game actions** in the device report. [Try a Gladiator EVO sheet](https://weldawadyathink.github.io/vkb-unleashed/?demo&tab=bindings) with no hardware.

A sheet records what you assign to each control in a game. It never edits the game or writes a controller setting. You can keep a sheet for every aircraft, vehicle or role using the same controller profile.

## Fill in a sheet

1. Give the sheet a title. Add any reminders to **Notes**.
2. Find a control by name, number, output or game action. The table follows the current editor draft, including any [local control names](CONTROL-MAPS.md#give-controls-local-names). Select a control name to visit the corresponding profile setting.
3. Type an action in the space beneath or beside the controller output. Press Enter to move down that column. **Shift layers** adds two more action columns. The axis table uses logical output numbers.
4. With a connected controller, enable **Select by pressing a control** and pick a layer. A button press clears filters and selects its action. This needs physical line reports. The button you press still runs the installed controller settings.
5. Use **Save sheet** or Ctrl/⌘ S to keep a local copy. **Sheets** opens the library. Update a sheet or save a copy with another name. Undo and redo on this page apply only to the sheet.

Sheets remain in their workspace while you switch tools or controllers. Closing a workspace discards unsaved changes after confirmation. Browser and desktop libraries are separate. **Export JSON** saves the complete sheet, including notes, selected control names, previous output labels and game actions. The export leaves out the hardware ID and profile data. Check these names and notes before sharing.

## Reuse and review

Open **Sheets → Import JSON** on the other computer or choose a saved sheet. The preview shows the number of actions that need review. Imported files open as new drafts. Save a copy before leaving.

Sheets follow physical line numbers and logical axis slots. If an action refers to a different label or output, choose **Review bindings**. Compare the old and current settings before accepting the current output or removing the action. Editing the action alone keeps the warning. A sheet can keep axis slots 9–16 even while open on an eight-axis profile.

The comparison uses the displayed labels and routes. Firmware timing, macros, Boolean rules, game mapping, module wiring and the fitted hardware can change the result without changing those labels. Test the actual outputs in the [controller tester](TESTER.md).

## Print and share

- **Print / PDF** in the browser or **Save PDF** on desktop uses the current view. Use **With actions** for a compact table or **In use** for a blank worksheet with space to write. The table includes the full notes. **CSV** follows the visible rows and layers.
- On a supported Gladiator SCG layout, choose **Stick diagram** for the standard or Omni Throttle illustration. Select the layer to print. Choose a row to return to its game action. **Save PNG** saves the illustrated layer at double resolution.
- Choose **Panel diagram** for a [supported module](CONTROL-MAPS.md#panel-diagrams). Select the panel and layer. Choose a control or row to edit its action. **Save PNG** exports a 2560 × 1700 reference. Print one panel per landscape A4 page. The panel’s # numbers refer to contact lines and AX numbers refer to logical axes.
- The first number is the physical line, A identifies an axis and B identifies a joystick button. A shifted output matching the normal one uses the normal action on the diagram unless you supplied a different note. An exclamation mark indicates a route to review.
- The stick diagram uses the grip and base layout with six standard axes. Long lines and notes are shortened to fit. Check the table for expansion modules, additional axes and full text. A profile file may lack a USB product ID to identify an Omni adapter.
