# Tuning axes

Start with a saved profile and a working calibration. A physical sensor produces a signal. Logical outputs assign that signal to axes such as X, Y and throttle. An output can be hidden from the PC and still participate in the controller’s logic. The live bars always show what the controller currently sends. An edit takes effect on hardware after writing the draft and restarting.

## Quick deadzones

1. Open **Axes → Outputs → Tune deadzones**. Choose the enabled outputs to change. A shared centre belongs to the primary axis in a circular pair.
2. With your hand off the stick, use **Measure rest**. This inspects every complete joystick report for three seconds. The range is a percentage of the configured full output range for each of the first eight channels. A stable output can mean that an existing deadzone, filter or curve is already masking noise. The app does not infer a raw sensor deadzone from that measurement.
3. Choose **Adjust by** to add or subtract percentage points from each value, or **Set to** for the same absolute value. Changes use tenths of a percent and stop at 0% or 25%. An unchecked field keeps the stored setting.
4. **Centre** changes the deadzone around the neutral position on axes with a centre. **Ends** changes both extremes. On an axis without a centre, the lower and upper limits are separate values and an adjustment changes both. To edit them independently use the two individual output fields.
5. Check the before and after values. **Apply to draft** creates one undo step. Use **Review** before writing.

A secondary axis stores its partner’s number in place of a low deadzone value. The quick adjustment never overwrites that reference. To remove it, set **Circular deadzone** to **Off** in the individual editor. Check both axes again after changing a pairing.

## Individual editors

* **Outputs** controls visibility, inversion, precision, source selection, deadzones and combinations such as differential braking.
* **Sensors** controls physical input type, filtering, trimmers and manual calibration values. Prefer the calibration tool to copying offsets from another controller.
* **Response curves** edits ten gain points. Check which sensors use the same curve before adjusting it. To keep other sensors unchanged, copy to a free slot and assign it to this sensor. Use the CSV controls to exchange individual curves.
* **Axis to buttons** assigns groups of virtual button lines to ranges of travel. Keep each group within the 128-line table and check it against the other groups.
* **Trigger & brake** configures supported MCG functions. Test the resulting lines in the input monitor.

## Reference

The NJoy32 2.19 manual, section 3.3, describes the centre flag and low and high deadzones. Wizzo 1.00 updates the low and high bytes in `RefreshParam` (0x00405408), changes both ends together for fixed non-centred controls and caps its quick adjustments at 250 tenths (0x00407404 and 0x00407464). VKB Unleashed follows the profile’s centre flags, supports both banks where present and protects circular axis links. See [axis fields](BLOCK-AXES.md) and [profile sizes](FORMATS.md).
