# MobiFlight controller definitions

Open **Device report → MobiFlight definition** in either version of VKB Unleashed. This builds a local `.joystick.json` file for MobiFlight Connector. It sends no USB commands and saves no serial number, macro, profile or calibration data in the file. USB product names and control labels are included, so check them before sharing.

## Build a definition

1. Read your controller. If it has custom labels, **Diagnostics** can read compatible USB names first. For a modular STECS grip, identify the fitted controls from the control map. A profile opened without a controller needs the exact USB product name and four hexadecimal digits of the product ID. Find these on the connected controller or in the USB tester.
2. For a draft, the selected **Show original** setting determines the source. Report search and section filters apply to CSV, report JSON and printing. The definition has its own input and LED selectors.
3. Check the joystick button numbers in **Input monitor**. The app follows known physical controls through simple shifts and encoder routes to their logical joystick buttons. A two-button output labels both. Multiple routes to one button share a label. Edit labels to suit your simulator. Enable any extra inputs you use for timing, Boolean rules or other dynamic functions. Verify numbering on controllers that expose multiple virtual devices.
4. Review **Axes**. Connector recognizes Generic Desktop usages 48–55, from X through the two sliders. Select the visible axes you want. One label per usage is possible. The stick's axis slot can differ from that usage.
5. Review optional **Encoders** and **LEDs** as described below. **Save .joystick.json** writes a definition with the VKB vendor ID and your chosen product ID.
6. Close Connector and keep a backup of any previous definition. Follow [MobiFlight’s installation instructions](https://docs.mobiflight.com/game-controllers/vkb/create-definition/) to place the file in its `Joysticks` folder. Avoid duplicate files for the same device. Reopen Connector and verify each label and output in a test configuration. The generator checks IDs and labels. Real hardware and Connector with this export have yet to be tested together.

## Encoder channels

[MobiFlight’s advanced encoder support](https://docs.mobiflight.com/game-controllers/vkb/encoder-support/) requires firmware 2.18.5 or later. On a compatible XT2 device, turn on **Virtual bus over USB** and **External encoder virtualization** under **Device settings → USB & keys**. Applying these two device settings requires the ordinary profile review, backup, write and reconnect. Basic encoder button bindings can work without them.

With reporting enabled on the actual controller, select **Encoders** in the definition dialog. Turn one dial at a time. The app reads service report 8, subtype 19, and shows the zero-based channel and direction including counter rollover. Enable and name each pair. Add a channel if the controller has more encoders than physical pairs. Suggestions are initially unchecked because the firmware chooses channel order. The two IDs for channel *n* are `1000 + 10 × n` for decrease and five more for increase. Matching labels let Connector mark matching legacy joystick inputs. Keep both directions in the file.

## LED outputs

The editor uses module addresses, LED counts and common layouts for the base, SCG, MCG Ultimate, SEM, FSM-GA and STEM. Verify the actual addresses with the lighting tool. Customize or disable guesses for different base revisions, extra lights and modified modules. Avoid duplicate names and addresses.

Connector assigns the LED number to `Byte`. The channel index is `Bit`. RGB uses red, green and blue in order. A two-color lamp uses blue or green first and red second. A single-color lamp uses one channel. The generated label includes the channel color where required by the driver. Blink patterns and hardware brightness are outside this definition format. See [LED mapping](https://docs.mobiflight.com/game-controllers/vkb/led-support/technical/).

## Interoperability checks

The export targets the [Connector schema](https://github.com/MobiFlight/MobiFlight-Connector/blob/300c1c4434a3adee62b7823109fb4bbe41cfd708/src/MobiFlightConnector/Joysticks/mfjoystick.schema.json) and [VKB input and output handling](https://github.com/MobiFlight/MobiFlight-Connector/tree/300c1c4434a3adee62b7823109fb4bbe41cfd708/src/MobiFlightConnector/MobiFlight/Joysticks/VKB). Unit tests cover the selected controller examples, logical remapping, multiple buttons per line, shift destinations, address bounds and channel pairing. Browser tests download and inspect the generated files and feed simulated WebHID reports to the live encoder monitor.
