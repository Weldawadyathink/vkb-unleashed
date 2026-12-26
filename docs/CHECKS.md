# Check a connected controller

If a device fails to connect, start with [USB interfaces](TESTER.md#inspect-usb-interfaces) from the home screen to check the exposed reports without opening it.

Use **Diagnostics → Run read-only checks** after a successful connection to a Classic, XT or XT2 controller. On V20, use [Controller check](V20.md#check-the-controller) instead. The [demo](https://weldawadyathink.github.io/vkb-unleashed/?demo&tab=diagnostics) has the same workflow and marks its report as a simulation. No controller output, calibration, reset, slot selection or profile write is part of this check.

1. Close other configuration tools and stop game switching or links. Keep the primary profile active. Connect using the [appropriate USB format](FORMATS.md). V20 uses a [separate reader](V20.md).
2. Leave both optional boxes clear for your first check. Move a stick or press a button while the test runs.
3. Check the rows. If a step failed, follow the message above the table. Save your draft before reloading settings or disconnecting.
4. If useful, include **RAM comparison** or **macro bank** and run again. These options add USB reads. Old firmware can lack the newer macro layout.
5. Expand **Preview check report** to see exactly what **Save check report** will download. Save it before leaving Diagnostics. A new run replaces the previous result.

For two Space Combat grips use [Review both checks](CONTROL-MAPS.md#check-travel-on-both-sticks) to save an input snapshot with travel, contact changes and diagram choices. The paired snapshot uses incoming reports. Run the configuration checks in each workspace separately.

Developers can exercise this flow through the [Linux HID integration test](../app/tests/linux-hid/README.md). Chromium and the packaged Linux ARM64 app read both simulated XT2 controllers, detected a twist, caught both directions of the switch, encoder and rapid-fire trigger, and kept the right side active after removal of the left device. A separate simulated write also verified the backup and readback. The test uses the kernel HID subsystem and synthetic controllers. It does not verify physical hardware.

## Interpret a result

- **Identity and stored settings** rechecks that the same controller is connected and still holds the settings the editor last read. It checks the USB transfer and configuration checksums. Unsaved edits do not affect the result.
- **Second independent read** requests the identity and stored settings again. It compares the entire block with the first read. After an identity request, some controllers return the previous reply once. A successful retry appears in the count below the table.
- **Profile file round trip** builds a native-size `.cfg` in memory, reopens it and compares the bytes. It leaves your library and downloads alone.
- **Live memory comparison** can show **Differs** even when both reads are valid. Use **Compare RAM** farther down the page to inspect the changes.
- **Two macro bank reads** validates the storage marker and compares all 1,024 bytes. It does not execute macros or grade individual actions.
- **Input reports** are counted during the test. A count of zero may mean the device only reports changes or exposes input through another interface. Use the [controller tester](TESTER.md) to check buttons, axes and timing.

A failure stops subsequent reads. If a configuration changes, **Check device** lets you review it. The test never approves a write, marks a profile as trusted or clears a pending verification. A passing result says nothing about calibration accuracy, physical wiring, write or firmware compatibility.

### USB information disagrees with the profile

A mismatched USB firmware version invalidates the previous inventory and button labels. Use **Read device info** again on the same controller. A new matching version clears the conflict. A verified read of a different controller requires a new workspace. If the reported generation is unknown or does not match the open profile size, confirm the correct generation before using the configuration editor. For example, a future generation called XT20 cannot be treated as XT2.

## Share an observation

A check report includes the app version, web or desktop environment, simulation or USB source, product and hardware type numbers, firmware, profile size, HID report layout summary, input report IDs and counts, timings and fixed result codes. The check report omits serial numbers, identity hashes, names, profiles, macros, USB report contents, timestamps and raw error messages. A rare hardware combination may still be recognizable.

Nothing is submitted automatically. If you want to [report a problem](https://github.com/Weldawadyathink/vkb-unleashed/issues/new?template=controller.yml), include the base, grip, modules, operating system and the relevant results after review. Other exports such as profiles, device reports, full descriptors and tester recordings can contain sensitive information. Never repeat a failed write or firmware transfer just for a report.
