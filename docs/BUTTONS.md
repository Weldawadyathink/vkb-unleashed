# Button assignments

Open **Buttons → Assignments**. A line's physical function tells the firmware how to interpret the contact. Its logical output controls what the computer receives when the logical line becomes active. A shift, encoder, Boolean record or other function can activate a different line. Check the destination before changing an output.

Select a control on the map or choose **Select what I press**. A controller must supply physical button data for press selection. The list also accepts a name, line number or output as a filter. **All 128** includes spare lines. **Edited** compares your draft with the last device read or opened file.

For **Joystick button**, enter 1–127. To send button 128, use **Auto** on logical line 128. **Second button** accepts 1–127 or 0 for no second button. Press Enter or Tab to apply a new number, or Escape to cancel. Leaving the field with an incomplete or invalid value restores the previous assignment.

## Radio groups and alternate latches

Choose **Radio group** for switches that select one member of a group. Assign each participating contact the same number from 1 to 7. Turn on **Master at startup** on the contact you want selected when the controller starts. Avoid marking several masters in one group. **Alternate action** is independent of the startup selection. Verify its behavior on your firmware.

The list under a radio assignment shows the other physical lines in the same group. Select a line to inspect it. **Use line … at startup** selects the current line and clears the startup flag on the other members in one undoable edit. Review warns about newly introduced duplicate startup selections. Existing duplicates remain visible in the group even if you have changed nothing.

Use **Alternate latch** for a control that changes state on each press. Choose **Start on** to set the initial state and **Pulse** for momentary outputs. The standard editor shows the second pulse line on supported profiles. **Reset set** can be Off, Set 1, Set 2 or Set 3. Check your **Synchronize** assignment when using reset sets. The editor preserves the original bytes until you make a change.

For V20 use the physical contact table. Review any V20 radio group previously edited in desktop 0.14 or earlier against a backup. See [V20 button functions](V20.md#edit-button-functions).

## Synchronize switches

A simulator may start with a different switch position than your panel. Assign **Synchronize** to a physical button. Choose **Sync** and turn on **Toggles** for a pulse from each active toggle when you press the button. The list shows all configured candidates. The physical position at the time determines which ones actually send pulses.

Enable **Alternate latches** for latches configured with both **Pulse** and **Start on**. Choose a **Sync set** to match a latch’s **Reset set**, or **All** to include eligible latches even when their reset set is Off. Select a listed line to inspect it. The editor skips the second halves of paired records.

**Set** mode targets alternate latches. Changing to Set enables them and hides the toggle and Boolean options. Switching back to Sync restores those options. If an older file has Set mode with alternate latches off, use **Enable alternate latches** to repair the assignment or keep it as stored. Neither opening the file nor viewing this list changes any bytes.

The list matches the set selector in both modes. The [NJoy32 2.19 guide, sections 4.3.3 and 4.3.26](https://cdn.shopify.com/s/files/1/0808/7827/2731/files/Njoy32_2_19_En.pdf?v=1769327192#page=98) illustrates Set mode with All selected. Check the behavior of individual sets in **Tester** on your firmware. Standard profiles also have a separate **Boolean functions** switch. The list covers toggle and latch contacts only.

## Set up an encoder

Select the first contact of a pair, for example line 1 for lines 1–2. On a new pair choose **Encoder** and confirm replacing both physical functions. Each direction can pulse a separate logical output. Set **Normal first output** to the first line. The other direction uses the next line.

* Use **Modifier 1** or **Modifier 2** to choose a different destination with Shift. XT2 extensions also support modal switches. A modifier with the same stored destination as Normal is off. Changing the normal route keeps disabled modifiers linked to it.
* Choose **Trimmer** to adjust an axis. Select an axis and multiplier. On supported XT2 firmware **Scroll** is also available as a normal action. Choose its direction and multiplier. Test the physical result before relying on it.
* **Use multiplier table** changes the interpretation of every trimmer assignment on the pair. Check each axis and slot after switching. Open **Encoder multipliers** here or under **Device → Timing & trim** to inspect all users of each slot. Enter factors from 1 to 4095. Applying the table is one undoable draft edit. **Reset line** leaves shared factors alone.
* For a partial transfer, **Common settings and hats** includes the shared table. **Buttons and logic** includes the encoder routes. Copying a button range keeps the destination controller's multiplier values. The paste preview lists differences for referenced slots.

See [encoder storage](BLOCK-BUTTONS.md#24-encoder-record-type-12-4-bytes). This mapping has software and simulated-device tests. Timing, scrolling and modal behavior need physical confirmation.

## Control an axis with a button

Select **Trimmer** as the physical function. **Trim** and **Auto** apply a step to a selected axis. On newer XT2 firmware, choose **Custom** for a multiplier from 1 to 256. **Set +** and **Set −** use positions in 5% steps. **Set 2** stores one signed position from −100% to +100%. Firmware 2.17.6 and later also offers **Incremental** for that position. **Reset**, **Return** and **Disable trimming** use a check list of axes. The last option requires firmware newer than 2.19.D.

For a relative axis choose **Relative axes**. Reset and FA3 use a check list of axes. On supported XT2 profiles **Set values** can set two positions. The first target is required. Set **Second axis** to 0 to disable the second target.

These modes share storage. Switching between a mask and a position clears the previous targets. Review the new values before writing. The firmware-specific actions have been tested with constructed profiles only. See [the byte layout](BLOCK-BUTTONS.md#trimmer-and-relative-axis-extensions).

### Auxiliary axes

Choose **AUX axes**. **Swap** exchanges the source and target. **Remap** duplicates an axis. **Switch** reroutes it while holding the original position. **Switch zero** uses zero instead. If both numbers are the same, the stored function becomes **Switch off**. With **Invert** or **Split reverse**, only the source is required. Check both axes of a two-axis assignment and enable **Independent second pair** if the second pair does not follow the first.

**Attenuator** (XT2 firmware 2.20.9 and later) applies a percentage to the target. From 2.22.5 choose **By logical axis** to control it with another channel. A static percentage, a controlling channel and the independent pair share storage. Changing modes resets the previous parameters. See [AUX functions](https://www.njoy32.vkb-sim.pro/home/input-functions/aux-axes) and [the physical records](BLOCK-BUTTONS.md#auxiliary-axis-variants).

### Firmware-specific choices

- **Pulse generator → G8** repeats while pressed. From XT2 2.22.3 the editor exposes **Repeat period** and **First repeat delay** in milliseconds. Both advance in steps of 10 ms. The delay is the pause after the first pulse. Earlier firmware uses the original generator field. See [Generator](https://www.njoy32.vkb-sim.pro/home/input-functions/generator).
- **Manual filter** requires XT2 2.20.B or later. Use **Disable deadzone** for a deadzone switch. [Parametric controls](https://www.njoy32.vkb-sim.pro/home/input-functions/parametric) describes both.
- On 2.17 and later use the Boolean counter for a cyclic switch. On 2.20 and later use the mini-stick switch for POV-only mapping. Retired assignments remain in the file until replaced. See the [firmware history](https://www.njoy32.vkb-sim.pro/home/whats-new).

## Mini-stick switching

For a standard single mini-stick on a Gladiator, select the mini-stick push on the control map to choose a fixed hat, fixed axes or a switchable mode. The shortcut is hidden for custom switches, multiple switches or a click with another advanced function. These assignments remain available under **Buttons → Assignments**.

Choose **Mini-stick switch** and enter the **POV number**. Use up to two switches, each for a different mini-stick. Check the matching hat under **Device settings**. See the [NJoy32 mini-stick guide](https://www.njoy32.vkb-sim.pro/home/input-functions/ussw).

- **Button** follows a press. **Cyclic** advances through positions. One position toggles between hat and axis modes. Before 2.19.F the cyclic code was an alternate latch.
- **Tempo** and **Tempo B** use press duration. Select whether a short press resets relative axes. Tempo B also forwards the button. From XT2 2.21.0 both modes have a separate position count.
- **Shift** and **SubShift** listen to a modifier regardless of the physical contact. SubShift 4 is encoded as zero in the two-bit selector and needs testing on hardware.
- On XT2 2.20.0 and later, **POV only** changes hat activity without switching off the axes. Older profiles can use the separate micro POV switch.

## Boolean logic

**XT and XT2** have a **Boolean logic** tab for their separate table. Choose a function, its input layers and numbers, then the output layer and number. Review any affected virtual lines and logical outputs.

For a chord, choose **AND · 2** and set the two **Physical** contact numbers. Select a **Virtual** output, then assign the destination under **Assignments**. A rule with **No output** can still feed another record or LED event. On XT2, select a **Color group** to mark records that work together. Timing is available on XT2 from 2.17.3. The displayed total includes the multiplier. Delay mode needs 2.18.5.

- A [jumper](https://www.njoy32.vkb-sim.pro/home/boolean/standard-logic) copies the selected signal. Check **Invert result** to reverse it. If you created a jumper in an earlier preview, recheck the input. The editor now uses the middle pin in the vendor diagram.
- A [comparator](https://www.njoy32.vkb-sim.pro/home/boolean/comparators) monitors an axis relative to one or two thresholds. Use [Axis to buttons](https://www.njoy32.vkb-sim.pro/home/boolean/axis-2-buttons) to divide travel into zones. **Edge 1** uses two directions. **Edge 2** and **Zone** use a line per zone. The editor follows the configurator’s limit of 15 zones.
- A [modal switch](https://www.njoy32.vkb-sim.pro/home/boolean/modal-switch) gives a position selector a number from 1 to 4. Choose the same number in a ButtonM assignment. Up to eight consecutive inputs define the positions. **Neutral position** leaves the first unmodified.
- An [M counter](https://www.njoy32.vkb-sim.pro/home/boolean/m-counter) can drive a single wrap signal or multiple lines. **Separate count inputs** requires 2.19.C and gives you a count-down input and a count-up input. Enabling it changes auto reverse to no overload.

**Connections** shows active input pins, available live state and any records or LED events that read this result. Follow a link to inspect its assignment. A live value describes the controller’s current profile. The draft may differ. **Truth table** lets you try the raw inputs of a jumper, AND, OR or XOR without a device. It accounts for inversion and uses odd parity for XOR. It excludes timing, extra outputs and edge detection.

**Arrange** previews a copy, move or swap before changing the draft. Copy requires an inactive destination and leaves the original links in place. Move inserts a record and shifts intervening entries. Swap exchanges just two entries. During a move or swap, direct Boolean references and LED triggers follow their records. A move that would break a switch’s consecutive positions is refused. After rearranging records, check the order of evaluation and any external references. **Undo** reverses the entire operation.

Overlapping outputs, thresholds, empty references and feedback loops appear alongside the record. Review highlights new issues. A feedback path can be intentional. These checks trace explicit Boolean and LED links. They cannot infer every indirect path through physical assignments or firmware state.

These advanced records need device tests. See the [input and timing layout](BLOCK-BUTTONS.md#6-boolean-functions) for evidence and limits.

On **Classic** profiles, choose **Assignments → Physical function → Boolean · Classic**. This older format reserves two adjacent physical lines within the same group of eight contacts. It can start on lines 7 and 15. Lines 8 and 16 are at the end of a group and cannot start a pair. Confirm the pair before entering the operation. AND, OR, XOR, RS and RT combine two operands. CMP uses numeric operands with limits of 32 and 100. JMP uses a physical or virtual destination. The first operand can also use Shift or SubShift.

Each half keeps a separate logical output. Select the second half to edit its output, or follow **Edit line** to change the Boolean function. **Reset line** on the first half restores the physical pair and the first line’s original output. The Classic layout is based on static analysis and needs hardware tests.

## Follow a modifier to its output

In **Buttons → Assignments**, choose a button with Shift destinations, ButtonS, ButtonX or ButtonM. The table below the assignment shows the output for each modifier combination in the draft. Select another line in the table to edit its logical output. **Also used by** takes you back to the controls that share it. The device report includes the combinations for ButtonS, ButtonX and ButtonM.

- **ButtonS** uses its own line until its SubShift is active.
- **ButtonX** uses SubShift 7. Shift 1 and Shift 2 each add a pair of destinations. For example, with the SubShift output set to 51, Shift 1 uses 52 or 53 and Shift 2 uses 54 or 55. The second line in each pair is selected by SubShift 7.
- **ButtonM** needs a matching modal switch in Boolean logic. Follow **Open Boolean record** to check the positions and the optional Shift input. Under **Connections**, follow the ButtonM link back to the control. Each switch number should appear in only one Boolean record. If neutral is on, check the first position with Shift on your controller. Its exact output is unconfirmed.
- **Review** flags ranges that extend beyond 128, missing switch definitions and other new conflicts. Moving a starting line can change several assignments.

**Modifiers match** uses the Shift and SubShift flags from the running controller. It does not mean the control is pressed. **Virtual on** and **Logical on** indicate activity on the reported layers. Other contacts may be driving the same line. The modal value is shown as reported. The app leaves the selection unmarked when the position or Shift priority is uncertain. Return to slot 0 to resume live indicators on controllers that report an active slot.

## Shared output lines

When you assign a new Shift layer from the control map, VKB Unleashed looks for an unused line. It skips the additional output pairs used by ButtonX with Shift 1 or Shift 2. For ButtonM it reserves a whole bank for the matching Boolean modal switch and a second bank if the switch has a Shift input. Removing an ordinary Shift route keeps an output that is still shared with those assignments.

If you used automatic Shift assignments in previews before 0.17, check your ButtonX and ButtonM ranges for overlap. Manual line selection still lets you share a destination deliberately. See sections 4.3.5 and 7.16 of the NJoy32 2.19 guide.

### Unlisted values

An older profile may use a value the editor does not offer. For example, a mini-stick’s short press can appear as **Stored value 3**. The editor preserves this value when you change the startup mode or export the profile. Pick a replacement only when you know the intended behavior. **Undo** restores the original value.

## Edit several lines

Choose **Edit range**. Enter the first and last line, including both endpoints. Check the preview and choose **Apply to draft**. One undo restores the entire batch. USB writes still need a separate review.

* **Number buttons in order** sets sequential joystick buttons. Button 128 requires Auto on line 128. **Use automatic outputs** sends each line's own number.
* **Repeat an output** takes one existing logical output and duplicates it across a range. An automatic output follows each new line number.
* **Copy**, **Move** and **Swap** work on physical functions, logical outputs or both. Enter the first line of the destination. Copy and move use a snapshot so overlapping ranges are supported. Move disables the vacated lines. Swap requires disjoint ranges.
* **Disable** sets the chosen functions or outputs to No function. **Restore original** replaces the selected layer from the baseline. Neither command affects the other layer unless you choose both.

Physical operations keep both halves of an encoder or inline Boolean record together. A new encoder must start on an odd-numbered line. If a plain button stores its own line for a Shift layer, that default follows the new line. Explicit destinations in shifts, encoders, logic and LED events keep their numbers. Recheck them after moving a range.

## Copy between workspaces

Use **Clipboard** in Buttons, Boolean logic or Lighting. Each tool keeps a single local copy in the current app window. You can switch between controllers, demos and open files. Closing or reloading the window clears the copies. The system clipboard is untouched.

1. Select a line, record or lighting rule. Open its clipboard and choose a range. For buttons, choose physical functions, logical outputs or both. A physical encoder or Classic Boolean requires both lines.
2. Choose **Copy selection**. The copy includes the selected assignments as they are now. Later changes in the source workspace have no effect on it.
3. Open the destination in the [controller switcher](PROFILES.md#switch-controllers) and return to the same tool. Choose **Paste or copy**. Select a destination and review the differences. The profile format and firmware must match. A pair cannot be split or placed at an invalid boundary.
4. Choose **Paste into draft**. The whole paste is one undo step. The copy remains available until you replace or clear it. Writing the draft to a controller is a separate operation.

Review explicit references to line numbers, LED events and macros. They keep their original numbers. Automatic outputs and default Shift assignments follow the new line.

**Check physical button ranges copied before desktop 0.20.** Some profiles store a normal Shift destination as the contact’s own line. Older copies, moves, swaps and pastes could leave Shift 1 or Shift 2 pointing back to the old position. Open **Buttons**, select each destination and check both Shift fields. Use 0 for the normal assignment. Retain any explicit links you set intentionally. Wiring and auxiliary settings can differ even between devices on the same firmware. Use **Arrange** to move Boolean records with reference updates within the current profile.

VKBDevCfg 0.93.89 keeps temporary records in its own forms. The copy and paste actions at `0x0046A7FC` and `0x0046A838` use a local six-byte buffer, and `0x00438390` copies six bytes of LED event data. They do not expose a Windows clipboard format.

## Number by pressing

In the range dialog choose **Press in order**, choose a starting joystick button and select **Listen for presses**. Press the desired contacts one at a time. Repeated contacts are ignored. Each selected line is shown with the proposed button number. Remove an unwanted line to close the gap. **Stop listening** freezes the order for review.

This tool uses rising edges from the physical input report. Buttons held before listening are ignored until released and pressed again. Special functions such as encoders are skipped. Physical functions and alternate Shift routes remain unchanged. Check the result in **Device report** and check the live outputs after writing.

See [button records](BLOCK-BUTTONS.md), [macros](MACROS.md) and [profile backups](PROFILES.md).
