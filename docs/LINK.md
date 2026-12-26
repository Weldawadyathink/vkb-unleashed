# T-Link virtual pedal controls

Use **T-Link** with a target whose installed firmware supports T-Link and whose stored profile already maps the virtual inputs. Start in the target's workspace. Connect a separate joystick through WebHID or the Gamepad API, or hold a key or one of the on-screen buttons. Each of the two routes can also be turned off.

* If a separate VKB source is already open in the editor, choose **Use #…** under **VKB input device**. Resolve any profile changes or game detection on the source first. **Release source** leaves its workspace connected. A source opened just for T-Link is closed by **Disconnect source**.
* Keep the target on slot 0. On XT2 firmware after 2.19.E, a live report that identifies a different slot stops the link. The same applies to a source selected from an open workspace with compatible firmware. The app clears queued button presses and requests a neutral state. An output already submitted can still arrive. Check the pedal response before starting again. A device without slot reports cannot signal this change.
* Confirm the basic virtual register in **Device settings** and follow each line link to **Buttons**. Line 1 of register 2 is physical line 9. The upper limit is line 128. The app checks for conflicting routes.
* The brake line normally controls a virtual axis in the pedal profile. Its combination with the rudder axis produces left and right braking. Check the profile's axis combinations and calibration before using this in a simulator. See the NJoy32 2.19 manual, §3.5.4, for a T-Rudder example.
* **Save routing** remembers sources, button and register numbers and focused keys in local browser storage for this target. The connected source must be chosen each session. The link itself never writes a stored setting. Changes in the profile editor have no effect until written separately.
* Stop the link with Escape or **Stop link** before closing the window or unplugging either controller. The browser stops when the page is hidden. Electron disables background timer throttling for the active link. Keys are local to the focused window. Losing focus releases keys and on-screen controls. Background gamepad availability can vary by operating system. Prefer a second VKB HID device for background use.
* For an input test, choose **Try demo → T-Link**. The demo accepts the same virtual button reports and displays the routed inputs. Its sensor motion is synthetic.

## Differential brakes

[Try the T-Rudder example](https://weldawadyathink.github.io/vkb-unleashed/?demo=rudder&tab=link). **Set up brakes** edits a controller profile. **Save routing** stores the T-Link input choices on this computer. Starting the link uses the controller’s stored profile, even while you have edits in the app.

1. Start with a backup and an enabled, centred yaw axis. If the profile already has a matching pair, the app shows the hidden input, both outputs and the detected brake button lines. **Route brake to line** changes the local target while keeping the precision destination in place.
2. For a new button-driven pair, choose a spare Virtual sensor in axes 1–8 as the hidden input. Choose two unused outputs with different HID usages such as Y and Z. Check their precision and other uses in **Axes**. If you already use a brake lever, see [Use a brake lever](#use-a-brake-lever).
3. Choose the mode and threshold. **BrakeV** releases one side past the threshold. **BrakeV 3** releases progressively. **BrakeV 2** introduces a deadzone as the brake input moves. **BrakeV 1** also uses yaw alone to apply one side. Toggle the brake and drag yaw in **Preview**. This illustrates the expected direction. It omits trim timing, inversion, calibration and response curves.
4. Confirm the brake line. For a new assignment the tool sets **Trimmer → Auto +** with a 64× multiplier. An existing Auto + for the same axis keeps its speed. The optional precision switch activates the yaw curve while pressed. Check the curve before use. Both assignments replace ordinary button behavior, including any underlying button output. Custom functions and two-line records need individual review in **Buttons**.
5. **Apply to draft** makes one undoable edit. Check the comparison, write separately and verify in **Input monitor**. Use **Swap sides** if needed, then assign both brake axes in the simulator. With the button released, check for unintended braking across the whole range.

The setup follows the [NJoy32 2.19 guide](https://cdn.shopify.com/s/files/1/0808/7827/2731/files/Njoy32_2_19_En.pdf?v=1769327192#page=37), sections 3.5.4 and 4.3.19. Tests include the public [BlackBox profiles](http://ftp.vkb-sim.pro/Profiles/BlackBox/) with brake buttons on lines 7 and 121. Reapplying their detected setups preserves every byte. This does not establish T-Link USB support for historical firmware. Verify on hardware before relying on the result.

For [outputs 9–16](AXES.md#outputs-916) on a second joystick, the live meters under **Differential brakes** use the brake pair stored on the controller. A draft swap takes effect after a write and restart. During a link, each additional matched output shows its report number. Stop the link if the values do not follow the expected controls.

### Use a brake lever

For a grip or throttle with a separate brake axis, choose **T-Link → Set up brakes → Use an existing brake axis**. You can edit this profile without starting a T-Link session. The tool does not add a button assignment or change the lever's calibration, trim or deadzones.

1. Check in **Axes** that the lever input is enabled, hidden, non-centred and assigned to its own sensor. Use an input and a centred yaw axis in slots 1–8. The firmware stores the yaw number in three bits.
2. Choose two unused outputs or keep the detected pair. Classic profiles have eight slots. XT and XT2 have up to sixteen. If you plan to use 9–16, first check **Device settings → Virtual controllers**. Verify that your simulator can see the additional controller.
3. Check **Brake mode** and **Threshold**, then try **Swap sides** or change the threshold. The preview illustrates the two endpoints of lever travel. It cannot predict a specific lever’s partial response.
4. Apply to the draft and review the changes. Check both axes on the correct controller in the [tester](TESTER.md) and in the simulator after a verified write.

The public [Gunfighter MCG Ultimate setup](https://github.com/roharkness/vkbconfig) uses yaw 7, lever 8 and outputs 9 and 10. The last two use Rot X and Rot Y on an additional controller. Tests check the saved file byte for byte, including that only the expected two threshold fields change before checksum calculation. This example has not been tested on physical hardware here.

## Report layout

This implementation follows the modern path in T-Link 0.7.8, `SendData2Target` at `0x00408058`, and the 40-byte state assembled by the timer at `0x00408D40`. The report has a separate WebHID output ID of `0x58`. Offsets below start at the first byte after the ID.

| Bytes | Content |
| --- | --- |
| 0–3 | `A5 09 00 00` |
| 4–19 | Eight axis words, zero for this operation |
| 20–35 | 128 buttons in register order, low bit first |
| 36–43 | Rest of the 40-byte state, zero |
| 44–62 | Zero padding to a 64-byte report including ID |

For a one-based register R and one-based button N the bit index is `8 × (R − 1) + N − 1`. The target profile's initial register comes from the low nibble at `0x018`, with zero meaning 16. Input from the second VKB device uses the 16 button bytes at offset 16 of joystick report 1.

The app requires firmware word `0x2101` or newer, the output report in the HID descriptor and an explicit capability confirmation. Choose **Check T-Link support** to read USB string 7, the capability checked by the original utility in `AssignPedals` at `0x00408348`. On the web this uses a separate WebUSB device picker. Desktop uses the bundled USB helper. If a nonempty string does not advertise T-Link, the app refuses output. If the string is missing or unavailable, verify support in the target documentation before confirming. A matching report ID alone cannot confirm T-Link support.

Each session checks the target identity and re-reads its stored profile before sending the first neutral state. Output is serialized. A state change sends immediately, short presses stay ordered, and idle heartbeats are coalesced. An overflowing queue or a lost source stops the link. Stop drains an in-flight write, drops pending presses and sends one final neutral state. A USB fault or process termination can prevent that final delivery. If in doubt reconnect the target and verify its button state.

Tests cover byte layout, queue limits, release on errors, simulated input, browser visibility and desktop background settings. Operation on physical pedals and legacy protocols remains unverified.
