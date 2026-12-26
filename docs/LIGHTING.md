# Lighting

Open **Lighting** in a Classic, XT or XT2 workspace. You can preview colors and edit a profile offline. Use a controller with the correct hardware to check actual colors, numbering and timing. For V20 use [Create a lighting rule](V20.md#create-a-lighting-rule) or [Test V20 lights](V20.md#test-v20-lights).

## Classic lighting

Classic has 12 rule positions and eight base LED channel masks. Choose **All 12** to see the empty positions. You can edit a single rule, duplicate it or copy a range into another Classic profile with matching firmware. Check **Hardware** for the available channels. Axis conditions use axes 1–8. The menu offers the first 16 trigger types. A light that uses a different or newer trigger needs separate verification. Use an XT or XT2 profile for axis indicators and brightness settings.

## Set a light when a button is pressed

1. Under **Event rules**, select an existing rule or choose **Add rule**. Use **Duplicate** if you want to keep an existing condition and adjust a second light.
2. Set the **Condition**. Select the contact or output you want to follow. A physical contact is the switch itself. A logical button is the result after assignments. Follow the link to the line to check the mapping. Where available, press the switch and choose **Use last contact**.
3. In **Output**, match the LED address to your hardware. Start with a steady color. Check the preview and the two color settings. Some effects use only one color.
4. Check the order if several rules control the same light. Higher rule numbers take priority. Move the rule up or down, then review both changed positions.
5. **Reset rule** restores the bytes at that position from the original read or file. **Clear** empties the position. Use **Undo** to reverse an edit.

The editor can show whether a condition matches available live inputs. A match only reflects the condition. Other rules, actual wiring and the saved controller profile can affect the light.

## Test a light

**Test this effect** opens a confirmation for the current rule. Alternatively, open **Test lights**, choose **First LED** and a count, then select **Send test**. Start with one known address. Blinking effects can flash rapidly.

These commands send a temporary effect without writing your draft. **Turn off last test** sends an off effect to the last group tested in this panel. It does not restore saved conditions. Reconnect or restart the controller to let the original rules take over again. Finish other controller operations first.

## Set up an axis indicator

Use **Axis indicators** with a compatible serial strip. Choose one of the four indicators and select **Set up indicator** if the position is empty. Select the source and the limits for your strip. Set colors for downward and upward movement, the center zone and over-limit travel. Check the light range against other indicators and rules.

## Hardware and channels

Under **Hardware**, match serial LED settings and base channels to your device. A strip requires a matching port and starting address. Review [Modules and ports](DEVICE.md#modules-and-ports) with the original profile available. If a light is on the wrong unit, verify the address before changing hardware settings.

## Format notes

The Classic channel masks start at `0x3B0`. The low three bits select the first color's RGB channels and the next three select the second. Twelve six-byte events fill `0x3B8` through `0x3FF`. The 0.93.89 utilities at `0x00437C08`, `0x00429398`, `0x00429680` and `0x00429148` give the count, address, channel bits and axis limits. The 0.94.52 routines at `0x00438CD8`, `0x0042A2CC`, `0x0042A5B4` and `0x0042A07C` agree. Fourteen public 1 KiB profiles from firmware 1.80.8 through 1.85.F contain lighting rules at this address. This confirms file structure. Actual LED behavior depends on the device.
