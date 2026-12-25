# Controller tester

Open **Controller tester** on the home screen. It works independently of the configuration editor. Testing does not issue feature commands or send output reports.

## Pick an input source

* **Game inputs** uses the [Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API). Bring the window to the front and press a button on the controller. Pick the device and slot. The available buttons and axes, their order and any normalization are determined by the browser and operating system. A tap shorter than a screen refresh can fall between samples.
* **VKB USB** uses [WebHID report descriptions](https://developer.mozilla.org/en-US/docs/Web/API/HIDDevice/collections). Choose a controller and grant access. This path works without a supported VKB configuration format. Each input report is processed on arrival. System-restricted HID interfaces and distinct keyboard or mouse collections are excluded. In the desktop app and on HTTPS in a supported browser, the USB picker is restricted to vendor 231D. The standalone tester skips bootloaders.

One physical controller can expose several interfaces. If an interface lists only vendor data, open **USB reports** to inspect the layout, then return to **Controllers** to try another interface. If you need VKB service reports or the physical and logical button layers, use **Input monitor** in the configuration workspace.

## Check a setup

1. Use **Controls**. Sweep each axis through its full travel. The shaded band marks the observed range. Each tested button keeps a highlight. Select one for the number of presses, input level and last duration. The optional click combines simultaneous presses.
2. In **Axis plots**, set X and Y and select a two-, five- or ten-second history. Select up to eight independent traces. **Mark reference** lets you see how far the axes move from that position. Reset with the controller stationary to measure jitter from the standard deviation.
3. **Event log** lists the most recent 256 button transitions and hat changes. Times refer to the local clock. USB delivery and game sampling latency affect durations. Pausing skips new samples and wall time continues to advance.
4. Start **Capture**, reproduce a problem and stop. Save the CSV before resetting, leaving the tester or closing the window. Captures stay in memory and stop at 10,000 samples. USB files contain raw input bytes. Gamepad files contain sampled axes and button levels. The final state and capture remain available after unplugging.
5. In **USB reports**, **Export descriptor** saves the product name, IDs and collections in JSON. It leaves out HID item strings and recorded data. Check what you share, especially raw reports.

## Measure timing

Open **Timing** to see the time between consecutive input reports of one ID or between Gamepad samples. The top-line rate on **Controls** combines all accepted input reports. Choose a specific report in **Timing** to separate a joystick from a slower auxiliary stream.

The mean, shortest and longest interval, jitter and count of gaps of at least 50 ms cover the run since **Reset test**. Jitter is the population standard deviation. The histogram, median and percentiles cover up to 2,048 recent intervals. Use **Export intervals** to share only the interval number, report ID and duration in milliseconds. No raw control data or hardware identifier is included.

Pause and resume, or move away from the tab, without introducing a long gap into the timing measurements. The next reading starts a fresh interval. Timing measures arrivals at this app. Changes in host scheduling, time precision, display refresh and devices that only report changes can all affect the numbers. A long gap alone does not establish packet loss or the USB polling rate.

## Interpretation

The [WebHID specification](https://wicg.github.io/webhid/index.html) defines each top-level collection's report items as a flattened view. The tester counts nested items once. It supports little-endian absolute fields of up to 32 bits including signed and unaligned values, up to 32 axes, 256 buttons and 16 hats. It shows opaque vendor payloads as bytes. It skips ambiguous duplicate input report IDs, malformed lengths, arrays and padding when decoding game controls. USB report counts exclude headers. Chart data uses a fixed-size ring and display updates are rate-limited independently of incoming reports.
