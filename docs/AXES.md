# Tuning axes

Start with a saved profile and a working calibration. A physical sensor produces a signal. Logical outputs assign that signal to axes such as X, Y and throttle. An output can be hidden from the PC and still participate in the controller’s logic. The live bars always show what the controller currently sends. An edit takes effect on hardware after writing the draft and restarting.

For a V20 controller, use the separate [full calibration guide](V20.md#calibrate-axes) and [shared curve editor](V20.md#edit-a-shared-curve).

For two Space Combat grips, [compare the axes in both drafts](CONTROL-MAPS.md#compare-the-axes). You can match an individual direction, deadzone or active response curve while keeping separate calibration data.

## Quick setup

Open **Quick setup** in a Classic, XT or XT2 workspace, or [try it with a simulated Gladiator](https://weldawadyathink.github.io/vkb-unleashed/?demo&tab=setup).

1. On a connected device, **Clear ranges** and move one control. The marker shows the current value and the band spans the lowest and highest readings. Choose a number above the list to focus that output. In the demo open **Demo controls** and move a slider.
2. **Invert** reverses the logical output. Choose the deadzones in tenths of a percent. **Centre** adjusts the region around neutral and **Ends** covers both extremes. An uncentred axis has separate low and high ends. Use **Shared with** to find the primary in a circular pair.
3. Use **Tune deadzones** to [adjust several outputs together](#quick-deadzones). Choose the axis name for sensor selection, response curves and advanced settings. Use **Undo** to reverse a change.
4. Save a copy and review the changes before writing. Check the centre, full travel and direction again after restarting. **Guided calibration** is separate and needs a clean draft.

The movement list shows every output spanning at least 5% of its configured range since the last reset. Coupled axes can appear together. The threshold is a display filter. It never changes any setting. The meter samples all complete joystick reports and refreshes up to 25 times per second. Scaling follows the last configuration read from the controller. Disabled or out-of-range channels have no percentage. A file has no live readings.

### Outputs 9–16

Some profiles put extra axes on a second joystick. For example, a Gunfighter with a brake lever can split a single input into two toe brakes on outputs 9 and 10.

1. Connect the controller and open **Quick setup**. Move one brake at a time. The report number identifies a separate joystick. Clear the ranges before repeating the test.
2. Check the output in **Axes → Outputs**. The raw count and percentage use the configuration on the controller. Edits to the draft do not change the scale.
3. **Paused** means this output has gone more than 1.5 seconds without a valid sample. Moving the other joystick does not reset that timer. Some controllers only send changes.

**No matching live channel** means the app could not map an output to a specific USB field. The stored profile needs a virtual controller and a visible, enabled output with a unique name and matching range on an additional joystick. The app checks the actual USB report layout, including the bit position and padding. A repeated name, relative movement, an unknown report or a range mismatch can prevent a match. Use the [controller tester](TESTER.md#multiple-joystick-reports) to inspect each joystick directly.

These mappings have been tested with example profiles and simulated USB reports. Compare the readings with the physical controls before using them to tune a device.

## Quick deadzones

1. Open **Axes → Outputs → Tune deadzones**. Choose the enabled outputs to change. A shared centre belongs to the primary axis in a circular pair.
2. With your hand off the stick, use **Measure rest**. This inspects every complete joystick report for three seconds. Each range is a percentage of the configured full output. Each channel needs at least two readings during the test, including channels on a second joystick. A stable output can mean that an existing deadzone, filter or curve is already masking noise. The app does not infer a raw sensor deadzone from that measurement.
3. Choose **Adjust by** to add or subtract percentage points from each value, or **Set to** for the same absolute value. Changes use tenths of a percent and stop at 0% or 25%. An unchecked field keeps the stored setting.
4. **Centre** changes the deadzone around the neutral position on axes with a centre. **Ends** changes both extremes. On an axis without a centre, the lower and upper limits are separate values and an adjustment changes both. To edit them independently use the two individual output fields.
5. Check the before and after values. **Apply to draft** creates one undo step. Use **Review** before writing.

A secondary axis stores its partner’s number in place of a low deadzone value. The quick adjustment never overwrites that reference. To remove it, set **Circular deadzone** to **Off** in the individual editor. Check both axes again after changing a pairing.

## Guided calibration

**Calibration** works on the controller. Write or discard a pending profile draft first. On desktop, stop game detection for this controller so a rule cannot immediately replace a new calibration. If you plan to restore factory settings, save unsaved macro edits or undo them first. A reset can clear the device’s macro bank. The app reads the controller again, checks its identity and saves a backup before starting. For a full calibration keep all axes selected. For a partial calibration choose individual sensors or use a module button to select just the axes bound to that module. Confirm the selection against your hardware, especially if your profile has custom bindings. Module buttons are shortcuts based on the stored profile.

Check the starting positions for your model before continuing. See VKB's [Gladiator NXT and EVO](https://www.youtube.com/watch?v=2ghsBvOaujg), [Gunfighter SCG](https://www.youtube.com/watch?v=Vagms3zgLdI), [Gunfighter MCG and MCGU](https://www.youtube.com/watch?v=j7bmFNrOP60) and [STECS](https://www.youtube.com/watch?v=efbdFvC4c_4) guides. After starting, use the group instructions as a checklist. **Next group** only advances the instructions. The device keeps measuring the complete selection until you finish or cancel.

On a Gladiator NXT or EVO with a recognized Space Combat grip, check the **Left** or **Right** label against the stick in front of you. Calibrate one hand at a time. The guide identifies familiar physical sensor bindings and narrows each movement to the selected sensors.

* Move the stick through its selected X and Y limits. Return spring-loaded axes to centre.
* Roll the small **Base wheel** to both stops. The rotary encoder and spring-loaded base switch send button presses.
* Rotate an unlocked grip in both directions. Leave a locked twist alone.
* For an analogue **A1 mini-stick**, use axis mode and move through the requested directions. If the diagram and profile disagree, check **Grip & base** and the module bindings before starting.

The labels are suggestions. Unknown or shared bindings can appear as **Other base sensors** or **Other grip sensors**. The guide never changes which sensors the controller calibrates. After restarting, [check travel on both sticks](CONTROL-MAPS.md#check-travel-on-both-sticks) and [measure return to centre](CONTROL-MAPS.md#check-return-to-centre).

For a full calibration on a recognized STECS, align each throttle lever with the **50** mark before starting. Centre the STEM up/down lever if present. Follow the physical scale down to **0** and up to **100**, then work through the grip and remaining controls. The Space grip uses a two-axis gimbal. Use **Next step** to follow the guide. The marker illustrates the target position. A reversed or remapped joystick output may show a different value. Partial selection keeps the sensor group instructions. Try the [STECS Standard](https://weldawadyathink.github.io/vkb-unleashed/?demo=stecs&tab=calibrate) or [STECS Space](https://weldawadyathink.github.io/vkb-unleashed/?demo=space&tab=calibrate) simulation first.

The live bars show the primary joystick outputs and any matched [additional outputs](#outputs-916). Some controllers suspend joystick reporting during calibration. Finish only after moving all selected physical controls. Wait for the controller to restart and check the comparison. Cancellation instead asks the firmware to discard the calibration and checks that the original settings remain intact. If the target disconnects while the movement guide is open, the app ends the guide and blocks further commands on that session. If interrupted, power cycle the device and reopen the workspace. Compare against your backup.

The [calibration commands](COMMANDS.md) are experimental. Simulated tests cover eight sensors on older controllers and sixteen on XT2 firmware 2.21.4 and above. A successful readback does not prove that the physical calibration is correct. Verify the centre and limits in **Input monitor**.

## Scan connected NXT modules

For a Gladiator NXT, EVO or GNX USB controller, open **Calibration → Device maintenance → Scan modules**. If you use a custom device name, try reading the USB platform in Diagnostics first. Finish unsaved edits and stop games before you start. **Find and show modules** saves a backup, asks for an inventory and restarts the controller after receiving the list. It compares the stored profile with the original before displaying results. The restart interrupts input.

Match each reported module to a stored slot by type and address. On SEM, THQ and FSM modules the final two address bits select one of four subaddresses. A module may appear in a different order in each list. **No match** means the report and the saved profile disagree. Check the physical setup and any custom addresses.

**Detect modules** sends the separate *Find and auto-configure* command. This can replace your mappings. Use a backed-up profile and recalibrate after hardware changes. Neither operation runs automatically when you connect. Hardware validation of both commands is still pending.

## Individual editors

* **Outputs** controls visibility, inversion, precision, source selection, deadzones and combinations such as differential braking.
* **Sensors** controls physical input type, filtering, trimmers and manual calibration values. Prefer the calibration tool to copying offsets from another controller.
* **Response curves** edits ten gain points. Check which sensors use the same curve before adjusting it. To keep other sensors unchanged, copy to a free slot and assign it to this sensor. Use the CSV controls to exchange individual curves.
* **Axis to buttons** assigns groups of virtual button lines to ranges of travel. Keep each group within the 128-line table and check it against the other groups.
* **Trigger & brake** configures supported MCG functions. Test the resulting lines in the input monitor.

### Copy a curve between sticks

1. In **Axes → Response curves**, select the source sensor. On V20 select a curve in **Response curves**.
2. Choose **Copy response gains**. It keeps a snapshot of the ten stored gains in this window. You can change the source after copying.
3. Switch to the other workspace and choose its sensor or curve. Choose **Compare and paste**. Check both workspace numbers and all sensors and buttons that share the destination slot. The dashed line shows the destination and the solid line shows the copy.
4. **Paste gains into draft** changes only those ten points. Undo restores them as one step. Sensor assignments, calibration, deadzones, 99% mode and enable flags stay unchanged. If the curve was off, use **Apply response curve** on the intended sensor to turn it on.
5. **Clear copy** removes the snapshot. It also disappears on reload or close. Use CSV to transfer a curve between computers.

The plot estimates output using linear interpolation between stored gains and a full-scale limit. A falling section means moving farther can briefly reduce output, even between two increasing sample values. Check the indicated travel range on your controller. An intentional reversal is allowed.

### Button-controlled curves

A curve can take effect only while a button is pressed. In **Axes → Response curves**, check the lines listed under the curve. Select one to inspect the button assignment. **Switch curves** (CrV) follows the slot assigned to each selected sensor. **Select numbered curves** (CrV2) names the curve directly for up to three sensors on newer XT2 profiles.

**Copy and assign** only offers slots without an active sensor or a known button switch. Changing gains in place still affects every sensor and button using that slot. When rebuilding a profile, check that button assignments and sensor routing still match.

On desktop 0.23 and earlier, **Copy and assign** could replace gains used only by a button switch. If a button started changing the response unexpectedly, compare the curve points with your backup.

## Forced limits on relative axes

In **Device → Timing & trim**, select the forced limit mode for relative axes that use this function.

* **Static** ignores how quickly you move the control.
* **Dynamic** uses a speed setting from 0 to 15. At 0 it behaves like Static. Raise it to require a faster movement to reach the limit.
* **Double tap** uses two movements and a timing setting from 0 to 15. The time unit is unconfirmed.

Speed and time share one stored value. Check it after changing modes. To try a different mode without changing your controller, edit a copy and compare the changed settings.

## Reference

The NJoy32 2.19 manual, section 3.3, describes the centre flag and low and high deadzones. Wizzo 1.00 updates output inversion (byte 0, bit 6) and the low and high bytes in `RefreshParam` (0x00405408), changes both ends together for fixed non-centred controls and caps its quick adjustments at 250 tenths (0x00407404 and 0x00407464). VKB Unleashed follows the profile’s centre flags, supports both banks where present and protects circular axis links. See [axis fields](BLOCK-AXES.md) and [profile sizes](FORMATS.md).
