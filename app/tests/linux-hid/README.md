# Test two joysticks through Linux HID

This opt-in test takes two synthetic Gladiator EVO Premium controllers through the Linux HID subsystem and the application's regular device picker. It uses Chromium's real `navigator.hid`, including feature and input reports and disconnects. Each device has its own [simulation](../../src/core/mock.ts), hand, device ID and temporary name. The Electron test answers the native choice dialog for these two names only.

Run on an isolated Linux test machine. Disconnect any VKB hardware and leave it unplugged until the test exits. Other programs on the machine can see the simulated joysticks. They have joystick and vendor reports only. The test stops when it detects an existing VKB device.

## Packaged app

1. From `app/`, run `npm ci` and `npm run package`.
2. Use an ordinary user account with access to `/dev/uhid` and the simulated `hidraw` nodes. Run `npm run test:linux-hid`. On a headless machine use `xvfb-run -a npm run test:linux-hid`. Set `UNLEASHED_EXE` to the absolute path of a different package to test that copy.
3. Expect both profiles to load, six separate contacts to respond on the left stick and twist travel to appear on the right. The centre check measures both sticks at rest, then moves only the right X output and measures again. After a simulated left disconnect, the right trigger and travel history should still work. The tool checks for unexpected feature commands throughout monitoring.

If access requires root, review [joysticks.py](joysticks.py) before opting in with `UNLEASHED_TEST_UHID_SUDO=1`. This runs only the Python helper with `sudo -n`. It creates two temporary virtual HID devices and assigns their new device nodes to the invoking user. It checks the virtual device path, name, unique token and device number. It drops privileges before accepting any input from the test. The kernel removes the devices when the helper exits. Never run Electron, npm or the test runner as root.

## Web app

Run `npx playwright install chromium`, then use `npm run test:linux-hid -- --web` from a graphical session. Pick the temporary **Unleashed CI EVO R** stick first and **Unleashed CI EVO L** next. Match the random suffix printed in the terminal. The test serves the built static files inside Playwright without an external server. Chromium owns its native HID chooser.

## Optional simulated write

Add `--verify-write` after the npm separator, for example `npm run test:linux-hid -- --verify-write`. This test proceeds only when the right-hand mock is the sole open interface and has the expected product ID and random name. It uses **Review** to change the first axis anti-deadzone to 4.5%. It checks the original download and resulting mock profile byte for byte, expects a single write and checks the slot selection before and after reopening the HID device. The simulated right stick pauses briefly on the same kernel device. The earlier left disconnect is a separate removal test.

## Optional simulated calibration

Run `npm run test:linux-hid -- --verify-calibration` separately from `--verify-write`. Add `--web` to use the Chromium picker. The helper checks the sole open interface and temporary product name before sending commands. It selects the right Premium grip’s vertical mini-stick sensor, cancels a calibration and checks that the profile is unchanged. Then it finishes a second calibration and verifies both backups, the selected sensor, restart and readback. The simulator changes a synthetic gain by one count.

## Limits

The Linux UHID driver supplies the joystick interfaces. There are no physical USB descriptors for the optional USB string helper. A passing result checks OS and browser integration with simulated data. Physical timing, restart, calibration, sustained high-rate input, saved configuration, firmware and recovery require separate tests.
