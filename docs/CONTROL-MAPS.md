# Find a control

Open **Control map** and press a switch. Select a line or an axis to edit it. In the diagram view for a Gladiator with SCG grip, use **All controls** to reach the entire profile, including any expansion modules.

On a small screen the SCG **Diagram** uses 12 markers around the drawing. **TRG** selects the main trigger, **RAP** the rapid-fire trigger and **DIAL** the base encoder. Choose a marker or use **Control group**, then pick the stage, switch or direction to edit. Choose **Axes** to see the six axis readouts. **List** displays every group together. The **Names** button starts at the first contact in the selected group.

The module map lists enabled axes and groups contacts by slot. Search by control, line, physical function or output. Use **All 128 lines** to include spare lines. **Edit last press** remembers even a brief tap received between frames. Resting contacts in the first sample do not count. Physical selection requires a joystick report containing the extended contact map. On controllers without that data, use **Input monitor** to watch logical outputs.

With **Live** selected, holding Shift changes the displayed routes. Choose Normal, Shift 1 or Shift 2 to inspect a layer without holding the button. The names and routes follow the draft. Live values follow the stored controller settings until a write succeeds. Use [Device report](PROFILES.md#print-or-share-assignments) for a printable version.

## Panel diagrams

Choose **Panel diagram** in the control map on a [GNX USB Controller](https://weldawadyathink.github.io/vkb-unleashed/?demo=gnx) or [STECS Standard](https://weldawadyathink.github.io/vkb-unleashed/?demo=stecs) demo. Pick a panel by name. Press a switch to highlight its contact, or point to a control to see the selected layer’s output. Select the control or focus it and press Enter to open the corresponding editor. On narrow screens, scroll sideways or use **Fit full panel**.

- THQ, SEM, FSM-GA and STEM use the register addresses in the open profile. Multiple modules have separate tabs. A WWII quadrant with a second register adds a separate page for the handle.
- **STECS throttle**, [**STECS Space**](https://weldawadyathink.github.io/vkb-unleashed/?demo=space) and **ATEM** use the detected layout. A profile file alone might not identify the throttle. Check the printed grip labels against the input monitor. The six insert positions have their own diagram.
- Select **Read grip modules** above the map to identify interchangeable switches. **STECS inserts** shows only known push contacts before the read. If a fitted insert differs from the configuration, directions from that insert onward stay blank because each hat changes the offsets of later hats. Repeat the read after any swap.
- [**MCG**](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter) and **MCG Ultimate** show the main trigger and three hats on one page. The levers page adds the GATE CONT and MASTER MODE controls, enabled folding trigger positions and brake contacts. Disabled positions leave gaps. The lever shortcuts are unavailable if the profile contains multiple MCG grips or the lines overlap.
- [**F14**](https://weldawadyathink.github.io/vkb-unleashed/?demo=f14), **KG12** and [**SCG-M**](https://weldawadyathink.github.io/vkb-unleashed/?demo=scgm) have their own diagrams. Check the line number when buttons have the same name. Read the SCG-M grip to fill in optional controls.
- **#** identifies a physical line. **AX** identifies a logical axis when the profile uniquely associates a lever with an enabled sensor route. A dash marks controls with no clear connection. Use the table and input monitor to check overlapping registers, custom wiring, switches configured as axes and additional grip controls.
- The diagrams group related controls. Their orientation can differ from your grip or mounting. See the [physical layout templates](https://vkbsimcontrollers.com/pages/downloads) for more views. Dial contacts A and B describe encoder inputs. Check rotation and actual game outputs on the controller.

Use [Binding sheets](BINDINGS.md#print-and-share) for a printable panel with game actions.

## Dual Gladiators

[Try two upright NXT EVOs with Premium Space Combat grips](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual). Choose a diagram label, then **Tap** a contact to simulate a press and release. The last press and contact checklist remember short taps. Use **Demo controls** to hold the left trigger and press **A2** on the right. Each diagram lights independently.

For a pair like the demo, check **Diagram · NXT EVO · Premium** under each hand. In **Grip & base**, choose **NXT EVO** if a custom profile suggests an original NXT. Squeeze the main trigger through both stages. Move the extra rapid-fire trigger in each direction and release it. Try **SW1** up and down, letting the spring-loaded switch return to centre. Turn the **DIAL** rotary encoder in both directions. One step may change both contacts. The small throttle wheel on the base is separate from the grip mount. Both sticks can remain upright.

1. Choose **Connect two Gladiators** on Home and select either stick first. Choose the other stick when prompted. Use **Next USB format** if the two profiles have different sizes. If you cancel, any connected sticks stay open. If you already have one stick open in the editor, use **Switch controller → Connect opposite grip**.
2. Choose **Open in Dual Gladiators**. To return to the pair later use **Switch controller → Dual Gladiators**. The app checks all eight module slots for the configured grip. Two left grips, two right grips or conflicting grip records do not make a pair. Files, demos and USB sessions stay in separate groups. Select the desired workspace if several fit one side.
3. Move the sticks and press a button on each hand. Look for the current axis values, measured minimum and maximum, USB buttons and last physical press. **Reset readings** clears the measurements for both hands. Physical contacts require an extended joystick report. An active alternate slot pauses its side until you return to slot 0.
4. Select a diagram marker to inspect its assignments. An axis, contact or last press opens the matching editor. Use **Switch controller** to return to the pair. The display uses the last read or opened profile on each side. Each editor keeps its own draft, history and calibration.
5. **Save originals (ZIP)** downloads the two original profiles as left and right `.cfg` files. If either profile has edits, **Save drafts (ZIP)** saves both current profiles instead. Look for the word `draft` in the ZIP and profile filenames. Both options leave out other slots, macros and game notes. Choose [Back up both sticks](PROFILES.md#back-up-both-gladiators) to read the current profiles from both controllers, including reported slots and optional macro banks.
6. Open that ZIP from the home screen and choose **Open in Dual Gladiators** to restore the pair as new offline workspaces. You can also select two profiles from a larger batch or the library. Verify the selected hands when several workspaces are open.
7. **Both binding sheets** opens a [combined game reference](BINDINGS.md#both-gladiator-binding-sheets). Edit actions and export one landscape page with separate layers for the left and right hands.

An offline profile does not identify the mount. Check the physical controls before relying on labels. Each hand needs its own calibration. To match response curves without moving that calibration, [copy just the gains](AXES.md#copy-a-curve-between-sticks).

### Compare controls

Open **Compare controls** in Dual Gladiators to see the button outputs from both **current drafts**. Choose Normal, Shift 1 or Shift 2. **Differences only** includes controls that are missing or cannot be matched. Names can differ on your sticks. The app matches each contact within the installed part, even if the line numbers differ. A mini-stick and a four-way hat, or a spring-loaded switch and a second encoder, stay separate. Select either side of a row to open its button editor.

To match button numbers, choose **Normal** and select the direction under **Copy buttons**. Check the desired differences and choose **Review copy**. The preview lists the old and new numbers and warns about shared outputs. Loading the selection changes the receiving draft in one undo step. Check game bindings and test before writing. The other editor and both controllers stay unchanged.

Copying needs matching controller type, header, format and firmware, logical mapping and a single ordinary joystick button on each contact. It leaves Shift destinations, calibration, grip records, lighting, game notes and other settings in place. A Shift layer that follows the normal button will use its new number. Lines used by other settings can require individual editing. The comparison shows contact outputs only. It cannot verify physical wiring, timing, macros or game actions.

### Compare the axes

In **Compare controls**, switch to **Axes**. The two columns show enabled outputs from the current drafts, paired by logical axis number. **Differences only** highlights changes in output, sensor, logical direction, deadzones and active response curves. Each side opens its own axis editor. If one output is off, you can still inspect the other.

For example, two upright sticks can have opposite Y directions. Check the sensor row too. Inverting a logical output and inverting the physical sensor are separate settings. Choose **Left → Right** to use the left stick as the source, check **Copy direction** on the Y row, then **Review axis copy**. You can undo all selected changes together in the receiving editor. Save and test each hand separately.

Copying requires matching controller type, header, format and firmware. It leaves sensor inversion, calibration, routing and curve assignments on the receiving stick intact. A shared centre deadzone needs individual review. You can copy all ten gains between independent active curves in the same 99% mode. For a shared curve, a button-controlled curve or a falling response, open the [curve editor](AXES.md#button-controlled-curves).

### Check both grips

Open **Contact check** under each diagram with the pair connected, or use **Demo controls** to try it on the simulated sticks. Leave the controls at rest and choose **Reset readings**. Exercise both stages of each trigger, move hats in all directions and turn dials both ways. The summary counts physical contacts that switched both on and off after the first sample. A quick tap counts even if the screen only shows the released state.

**Show all contacts** includes the completed rows. Choose a group name to show it on the diagram. The count reflects the layout under **Grip & base**. A mini-stick may need to be in hat mode, and some lines depend on the profile and wiring. A missing change alone does not prove a fault. USB reports without extended contact data cannot run this check.

Checks restart when you reset, leave the paired view, change the selected workspace or switch the running slot. They need no configuration commands. Use [Diagnostics](CHECKS.md) to test configuration reads.

### Check travel on both sticks

Open **Travel check** under each diagram. On the paired demo, expand **Demo controls** on one stick and choose **Sweep axes** to see the readings change independently.

1. Choose **Reset readings** with the controls at rest. Move each stick fully left, right, forward and back. Exercise the twist if unlocked and the small wheel on each base. Both mounts can stay upright.
2. If a mini-stick is installed, [switch it to axes](BUTTONS.md#mini-stick-switching) and move it through both directions. Use hat mode for its contact check.
3. Look for **Both ends** as you exercise each output. The check remembers the lowest and highest readings even if you release the control between screen refreshes. It uses the scale of each enabled primary output (1–8) in the last read. **Both ends** means the output reached 10% or below and 90% or above. Release spring-loaded controls and check where **Now** settles.
4. **Check range** means a reading exceeds the expected maximum. Confirm the stored precision, routing and active profile. Limits, alternate modes and assignments can restrict travel. This check never starts calibration. Use [Quick setup](AXES.md#quick-setup) for more outputs or a separate inspection.
5. Choose **Review both checks** to freeze the displayed results for both hands. **Preview JSON** shows exactly what **Save check JSON** will download. The snapshot includes app version, input source, firmware, diagram choices, axis values and contact activity. It omits device identifiers, free-text labels, assignments and raw packets. Close and reopen the report to refresh it. Nothing is sent automatically.

### Check return to centre

Use **Return to centre** in Dual Gladiators to measure both sticks at once. This check uses joystick output after the current deadzones, trim and curves. It doesn't start calibration or send configuration commands.

1. Open **Choose axes**. The list covers enabled, centred outputs 1–8 in the profiles that were read. The default skips sensor 4, which normally drives the small base wheel, even if the profile sets the centre flag. Check the selected sensors if you changed their routing. Omit a locked twist or a control without spring return.
2. For Premium grips, switch both mini-sticks to axes if you want to check them. Let go of the controls and choose **Measure at rest**. Hold still for three seconds.
3. Move the controls and release them. After they settle, choose **Measure return**. You can **Repeat return** from several directions with the same first sample. Choose **Start over** to change the selection.
4. Compare each axis with its own first reading. **Offset** shows how far the average falls outside the two middle counts. For a 0–4,095 output, either 2,047 or 2,048 counts as centred. **Spread** is the peak-to-peak movement in each sample. **Mean change** is the return average minus the first average. A short burst may affect spread even when the mean barely changes.
5. **Preview centre JSON** shows the exact data saved by **Save centre JSON**. It contains separate readings for each stick. A disconnect cancels the test. Keep the page visible throughout each sample.

The control's precision affects these counts. A narrow spread alone cannot establish sensor accuracy, particularly if a centre deadzone is active. Inspect the [axis settings](AXES.md) and repeat the test before deciding whether to recalibrate.

## Match the installed grip and base

Choose **Grip & base** in the control map or under either stick in Dual Gladiators. The initial diagram assumes the [Premium grip](https://flightsimcontrols.com/product/gladiator-evo-space-combat-edition/). Select **Standard** for the A1 four-way hat, C1 button and no rapid-fire trigger. Set the three components individually after swapping parts. A1’s analogue click and the physical hat push use different lines. Check the line that lights up on your own stick.

The [original NXT and NXT EVO](https://flightsimcontrols.com/2022/03/10/gladiator-evo-is-available-for-pre-order/) have different base controls. **From profile** suggests two dials when encoder assignments start on lines 1 and 3. Otherwise the diagram shows a rotary encoder and a spring-loaded switch. Remapped controls can give the wrong suggestion. Choose your actual base to override it.

The setting changes diagram labels, visible contacts, axis shortcuts and illustrated binding sheets. The outline stays the same. **All controls** retains every assignment. Choosing a different layout leaves the controller, calibration and profile file unchanged. The app remembers the choice locally per controller and per demo. Offline choices last until the workspace closes.

## Try a simulated controller

Use the arrow next to **Try the demo** or one of these links. Demo controllers are independent. A reset returns to that model's starting profile. Closing the workspace discards the current simulation. Library copies and desktop rules stay on the computer.

| Demo | A task to try |
| --- | --- |
| [Gladiator EVO R](https://weldawadyathink.github.io/vkb-unleashed/?demo) | Select the trigger and change its output. |
| [Gladiator EVO L](https://weldawadyathink.github.io/vkb-unleashed/?demo=left) | Inspect the left-hand grip without the Omni adapter. |
| [Dual Gladiators](https://weldawadyathink.github.io/vkb-unleashed/?demo=dual) | Test both upright grips side by side. |
| [Gladiator EVO Omni L](https://weldawadyathink.github.io/vkb-unleashed/?demo=omni) | Compare the illustrated stick and the full list. |
| [SCG-M](https://weldawadyathink.github.io/vkb-unleashed/?demo=scgm) | Read the replaceable grip controls. Try selecting second-bank sensors in the simulated calibration dialog. |
| [Gunfighter MCG Pro](https://weldawadyathink.github.io/vkb-unleashed/?demo=gunfighter) | Inspect the virtual folding trigger and brake lines, then open **Axes → Trigger & brake**. |
| [Gunfighter F-14](https://weldawadyathink.github.io/vkb-unleashed/?demo=f14) | Follow the four weapon selector contacts. |
| [STECS Standard](https://weldawadyathink.github.io/vkb-unleashed/?demo=stecs) | Read grip modules, press line 42 in **Demo controls** and open the corresponding BRK assignment. In **Detents**, measure a lever stop. |
| [STECS Space](https://weldawadyathink.github.io/vkb-unleashed/?demo=space) | Find the pointer directions and the speed limiter. |
| [GNX USB Controller](https://weldawadyathink.github.io/vkb-unleashed/?demo=gnx) | Compare the THQ, SEM and FSM-GA panels. Reverse the landing gear labels without editing the profile. |
| [T-Rudder](https://weldawadyathink.github.io/vkb-unleashed/?demo=rudder) | Hold **Linked brake** and move yaw, or use [T-Link](LINK.md). |
| [NJoy32 V20](https://weldawadyathink.github.io/vkb-unleashed/?demo=v20) | [Trace an offline button chord](V20.md#try-the-editor-without-hardware) from two inputs to a light. No live simulation. |

The examples use synthetic settings, identities, inputs and calibration. Keep their files off real hardware. The simulator illustrates button and Shift routes, input displays and device transactions. Timed actions, complex firmware logic and pedal response are approximations.

## Give controls local names

Choose **Control names** in the control map, button editor or device report. The editor follows physical line numbers. Open it from a selected button to start on that line, or enable **Select by pressing a control** if the controller reports physical contacts. Choose the line manually if the device only reports logical outputs.

1. Enter a local name of up to 48 characters. Press Enter to advance. Search for a line number, device label, original control or local name.
2. Choose **Save names** to store the list locally for the connected controller. A demo has its own list. **Use default name** removes one override. **Clear all** stages removal of every override and asks for confirmation.
3. Use **Export names** to keep a JSON file with line numbers and names. **Import names** previews a merge. **Replace the whole list** also removes names missing from the file. Review the line numbers, apply to the draft, then save.

Local names appear in the button editor, maps, simulated inputs and reports. The button search still finds the original name. Local names take precedence over USB labels. They follow the line even after changing modules or switching profiles, so check them again after moving a switch or replacing a grip.

The browser and desktop app keep separate local lists. An offline profile has no verified controller identity. For an offline file, **Apply names** lasts until you close the workspace. Export names separately to keep them. Neither the controller nor its profile file receives the names. A library ZIP does not include them. The names file omits controller identifiers, but anything you type can appear in a report or export.

## Names and module positions

* **Diagnostics → Read button labels** retrieves optional USB names. They override the app's inferred names until the next restart or disconnect. Review the physical contacts before changing assignments.
* A grip or panel's first register determines which eight-line bank starts its range. Identical panels occupy independent slots. A panel claiming only two registers will show at most sixteen names. Gaps retain their line numbers. With two modules in the same register range, check device settings and any alternate configurations before assuming either label is correct.
* The SEM diagram has two valid orientations. **Reverse landing gear labels** swaps the endpoints for that slot in this workspace. It never changes a profile byte.
* On a standard STECS use **Read grip modules**. Read the inserts again after changing the grip or restarting. If a module's detected and configured types disagree, the app leaves dependent directions unnamed. The fixed handle and ATEM mappings use the USB product ID. Offline files can lack this context. A custom product ID may change the inferred layout.

## Evidence

The mapping in [wiring.ts](../app/src/core/wiring.ts) and [stecs.ts](../app/src/core/stecs.ts) uses the contact numbers and offsets from VKBDevCfg-C 0.93.89. It contains no vendor pictures. These additions are checked against synthetic profiles and still need verification on the corresponding hardware.

| Vendor function | What it establishes |
| --- | --- |
| `TForm36::FormCreate`, `0x00489D8C` | Module type, address and first register select the table and offset. THQ address low byte `1B` selects the WWII version. |
| `0x00494528`, `0x00494FF4`, `0x00495A80`, `0x00496A74`, `0x0049730C`, `0x00497B68`, `0x004987B4` | SEM, FSM-GA, THQ, THQ WWII and STEM contacts. THQ WWII shows the same caption on two contacts, so one keeps the line number. |
| `TMainForm::DevListBoxClick`, `0x00415480`, and the tables at `0x00491718`, `0x00492BB8`, `0x00493884`, `0x004994F8` | Handle variants, the sixteen-line ATEM offset and additional grip directions. |
| `TForm36::FormCreate` and `0x00491718` | On firmware 2.17.8 and later, request module slot 2 with command `19 21`. The reply data at offset 12 after excluding the report ID starts with the little-endian version and contact count, then five packed insert types, or six above `1265` hex. Mismatched nibbles are reported. Older firmware returns eight-byte slots. The app avoids interpreting a ninth byte from an adjacent slot. |

The [Gladiator notes](BLOCK-BUTTONS.md#91-which-control-is-on-which-line) include observed differences between the diagrams and a physical stick.

## Identify an SCG-M or SCG-U grip

A configured module with a matching type and address has a **Read grip** action on the control map. **Diagnostics → Inspect module** gives the raw data too. A successful read updates local labels without changing your profile. A restart discards the result.

* **SCG-M** reports a mini-stick or 4-way hat at A1, and a push button with or without a hat at C1. The C1 directions and the appropriate A1 push are named after inspection. The module map uses the configured starting register. The extra brake axis is visible among the configured axes.
* **SCG-U** reports a button count and five insert identifiers. The identifiers are shown in hexadecimal. Check the buttons on hardware, or read the USB labels to name the contacts. These IDs do not use the STECS interpretation.

This support is experimental and based on VKBDevCfg-C 0.94.52. The utility associates external types 26/27 (MR/ML) and 28/29 (UR/UL) with different grip families. The inspection handler at `0x00440B84` selects SCG-V3 for masked addresses `0x1110`–`0x1111` and SCG-U for `0x1112`–`0x1113`. The response handlers at `0x0043FA78` and `0x0044024C` interpret the third payload byte differently. The first uses two option bits when the `0xA0` flags are both present. The second uses it as a button count, followed by the A1–A5 identifiers. The SCG-M contact positions match the stick and base tables at `0x004985F4` and `0x004AB524`. Do not use a grip’s module address alone to identify it.

## Use a switch as an axis

On the [GNX example](https://weldawadyathink.github.io/vkb-unleashed/?demo=gnx), open **SEM switch setup** in the control map. The [STECS Standard example](https://weldawadyathink.github.io/vkb-unleashed/?demo=stecs) has **STEM switch setup**. Both tools also appear in **Device settings → Modules** when you select the relevant module.

1. On the SEM choose a destination for **Flaps**, **Landing gear** or both. On the STEM choose **Up / down**. Use **Buttons** to remove an axis binding. Reversing the landing gear *labels* is a separate display preference.
2. Choose an unused, independently routed axis. Active destinations and other module bindings are marked. One switch per axis is required. The suggested axis names come from your profile. Check that your desired game controller actually exposes the selected usage, especially above slot 8.
3. Check the preview. On release, the app keeps the original axis enabled unless you choose to disable and hide it. Shared axes stay enabled. Check shortcuts and all other uses of the axis, including trimmers and Boolean rules.
4. Choose **Apply to draft**. This edits the module record and enables the assigned logical output. A single Undo restores the whole operation. Calibration, sensor type, response curves and button assignments stay intact. Before writing, inspect the sensor type, usage, visibility and precision on the Axes page. Custom roles remain available through the individual slot controls.
5. Back up and review the changes. After the controller restarts, follow the calibration procedure for your hardware. Confirm the full movement in Input monitor.

This is experimental. Verify the module’s hardware mode and fitted detents independently. See VKB's [SEM setup](https://www.youtube.com/watch?v=moj2FOYNNe0) and [STEM axis tutorial](https://www.youtube.com/watch?v=GB-pf6dEICM). The app handles the controller configuration. Mechanical changes and the module’s own hardware setup are separate steps.
