# Controller tester

Open **Controller tester** on the home screen. It works independently of the configuration editor. Testing does not issue feature commands or send output reports.

In a [V20 device draft](V20.md#test-inputs-while-editing), **Test inputs** opens the tester for that specific USB interface. Return to your draft after saving any captures.

## Inspect USB interfaces

If a controller does not appear, open [USB interfaces](https://weldawadyathink.github.io/vkb-unleashed/?usb) on the home screen. After a connection error you can also use **Inspect USB**. This provides the VKB interface list and USB identifiers you might look up in Show_HID. Only interfaces exposed by the system and authorized for this app can appear.

1. Select **Choose VKB device** and grant access. The list refreshes on connection and disconnection. **Refresh list** checks again. The inspector never opens a device, reads inputs, changes settings or switches to bootloader mode.
2. Find the product and read its vendor and product codes. The same controller can expose several interfaces. An **Already open** badge means a tool in this window has the interface open. Keep any existing session open if you only want to inspect its descriptor.
3. Expand **Report layout**. Each row identifies the collection by usage page and usage, the direction, report ID and size. WebHID can include nested items in a parent report. The size check uses the outermost report for that ID. Byte counts round up, so check the bit count for an exact match.
4. **Export descriptor** saves USB IDs, numeric report data and field metadata locally. You can open the JSON here on another computer without a device. **Open descriptor** accepts files up to 1 MiB, including older JSON exports from Diagnostics and the tester. The app recomputes the results from the collections. A file cannot authorize USB access.

| Report | Expected data size, excluding ID | What the app checks |
| --- | --- | --- |
| Configuration feature `0x59` | 128 bytes | Nonzero product ID outside the bootloader list. The [profile format](FORMATS.md) still needs to match the device. |
| Bootloader feature `0x59` | 272 bytes | Product `0915` or `0916`. Older `0911`, `0912` and `0913` are listed for identification only. |
| Link output `0x58` | 63 bytes | A candidate output path. Check support before using [T-Link](LINK.md) or [Z-Link](ZLINK.md). |

The layout cannot identify the installed firmware, grip or wiring. A matching size does not prove a device is ready to program. Older exports may contain product names or item strings. The app drops these when opening and re-exporting the file. The remaining USB information may still identify an unusual setup.

## Pick an input source

* **Game inputs** uses the [Gamepad API](https://developer.mozilla.org/en-US/docs/Web/API/Gamepad_API/Using_the_Gamepad_API). Bring the window to the front and press a button on the controller. Pick the device and slot. The available buttons and axes, their order and any normalization are determined by the browser and operating system. A tap shorter than a screen refresh can fall between samples.
* **VKB USB** uses [WebHID report descriptions](https://developer.mozilla.org/en-US/docs/Web/API/HIDDevice/collections). Choose a controller and grant access. This path works without a supported VKB configuration format. Each input report is processed on arrival. System-restricted HID interfaces and distinct keyboard or mouse collections are excluded. In the desktop app and on HTTPS in a supported browser, the USB picker is restricted to vendor 231D. The standalone tester skips bootloaders.

One physical controller can expose several interfaces. If an interface lists only vendor data, open **USB reports** to inspect the layout, then return to **Controllers** to try another interface. If you need VKB service reports or the physical and logical button layers, use **Input monitor** in the configuration workspace.

## Check a setup

1. Use **Controls**. Sweep each axis through its full travel. The shaded band marks the observed range. Each tested button keeps a highlight. Select one for the number of presses, input level and last duration. The optional click combines simultaneous presses.
2. In **Axis plots**, set X and Y and select a two-, five- or ten-second history. Select up to eight independent traces. **Mark reference** lets you see how far the axes move from that position. Reset with the controller stationary to measure jitter from the standard deviation.
3. **Event log** lists the most recent 256 button transitions and hat changes. Times refer to the local clock. USB delivery and game sampling latency affect durations. Pausing skips new samples and wall time continues to advance.
4. Start **Capture**, reproduce a problem and stop. Save the CSV before resetting, leaving the tester or closing the window. Captures stay in memory and stop at 10,000 samples. USB files contain raw input bytes. Gamepad files contain sampled axes and button levels. The final state and capture remain available after unplugging.
5. In **USB reports**, **Export descriptor** saves USB IDs and collections in JSON. It leaves out product names, HID item strings and recorded data. Check what you share, especially raw reports.

### Multiple joystick reports

In the configuration editor, [Quick setup](AXES.md#outputs-916) matches visible outputs 9–16 to additional joystick reports using their axis names and ranges. If it finds a match, open **Input monitor → Axes** and choose **Report 2** or another report number. Move the controls to check their travel and stability.

- Each joystick has a separate sample count, history and statistics. X and Y come from the same report. Switch between reports without losing readings. **Reset statistics** and **Resume fresh** reset every report.
- **Paused** beside a report number means no valid sample arrived for that report in the last 1.5 seconds or you paused the monitor. The plot keeps the most recent readings.
- The extra plots require a complete sample with all matched axes in range. You can still inspect the original report bytes in **Reports** or save the capture. In the standalone tester you can inspect every supported report without opening a configuration.

A controller with virtual controllers enabled can put a separate joystick on each USB input report. **Controls → Show controls** lets you view one report or all at once. Each group shows its report ID. The filter only changes this view. The app still counts presses, updates the plots and records samples from every eligible report. The same filter is available during replay.

Button, axis and hat names in the event log and plots include the report ID when multiple reports provide controls. For example, **Button 1 · 0x02** belongs to the joystick on report 2. This number identifies a USB report. It does not establish the physical contact or which joystick number a particular game assigned. Two sliders on the same report appear as **Slider** and **Slider #2**.

A trace leaves a gap when a different joystick is still reporting and the selected axis has gone more than 160 ms without a sample. The meter keeps the last known value. An idle controller may send data only on changes.

### High-resolution POV hats

In the controller tester, look at **Controls** and **Event log**. In a controller workspace, use **Input monitor → Axes** and **Events**. Four-way and eight-way hats show compass directions. When a high-resolution hat declares a physical rotation, the first number is its angle in degrees. The number after the dot separator is the original USB value when different. For example, `90.16° · 9016` represents 9,016 hundredths of a degree. The control map uses the nearest of eight directions for its highlight.

The app shows raw positions if the descriptor lacks a usable angle. **Centre** indicates a value outside the reported logical range. A missing sample is shown as a dash. The editor reads hat fields in the four two-byte NJoy32 slots at offsets 32, 34, 36 and 38 on report 1. Use the standalone USB tester for other layouts.

The [WebHID report item](https://hid.spec.whatwg.org/#hidreportitem-dictionary) supplies the logical and physical ranges, unit system and exponent. The app converts pure rotation units in degrees or radians. The [USB HID Usage Tables, section 4.3](https://www.usb.org/sites/default/files/hut1_5.pdf#page=40) describe the general hat switch and null state. Interpretations have been tested with synthetic descriptors and recordings.

## Save plots and events

In **Axis plots**, choose the time window and axes. **Pause** freezes a live test. In replay, pause at the end of the section you want to share.

* **Save plot PNG** exports the selected traces, X/Y plot, reference marker if set, and a table of readings. The graph covers the selected window. Statistics include all samples since reset or the beginning of the replay. The table shows USB readings in controller units and Gamepad levels in the range −1 to 1.
* **Save traces CSV** exports normalized travel for the selected traces. Times are milliseconds from the first input. A single controller uses channel 1. The plot samples up to 60 times per second and breaks the line across gaps longer than 160 ms. For full-rate USB input, use **Capture**.
* In **Event log**, choose **Save events CSV** to save the latest 256 changes in chronological order. The log includes release durations in milliseconds.

These exports omit controller names, device identifiers, file names and raw reports. Review movements and button numbers before sharing. A saved PNG or traces CSV cannot be opened as a recording. Use **Save replay** to preserve interactive playback.

## Compare controllers

Choose **Compare controllers** in the tester. Add a stick, throttle or pedals from the Gamepad and USB lists. Each source gets a number and color. Choose a second source to close the picker, then **Add controller** to add more. Up to eight sources can share the view. A single physical controller may appear in both lists, and the USB list can include several interfaces from the same controller.

- Select **Trace** on each card. The graph aligns the selected axes using the computer’s clock. Each trace covers its own input range, with 0% at the bottom. A gap in delivery can leave a gap in the trace. The graph cannot measure the input latency of the controller itself.
- Use **Pause all** to freeze the comparison. **Save plot PNG** creates a chart and table indexed by channel number. **Save traces CSV** exports the selected window with the same time origin as the event log. The axis number is the position in the source’s list. Travel is normalized to a percentage. These points are sampled for plotting at up to 60 Hz. Use the individual controller’s **Capture** tool when you need raw USB packets.
- Inspect held buttons and hats, or expand **All axis readings**. The USB path reads each input report. Gamepad polls once per display frame while visible. Reset with the controls at rest to start a fresh set of measurements.
- The event table shows the latest 256 transitions across the listed controllers. **Save events CSV** exports them in time order with a source number and type. The file contains button and hat activity. It omits product names and USB identifiers. Keep a note of which source number belongs to each device.
- Disconnecting one device keeps its last measurements visible and leaves the others running. Remove that card before selecting its replacement. **Reset measurements** clears the log and removes disconnected sources. Save events before resetting, removing a controller or leaving this view.

Choose **Controllers** to release all devices. For full input recordings and replay, select an individual controller from the main tester.

## Replay a recording

In **Controller tester**, start **Capture**, move the controls, then **Stop capture → Save replay**. You can also save the last recording after disconnecting. A `.vkbtest` file keeps the timing, USB input layout and reports, or Gamepad axis values, levels and exact press flags. It leaves out USB serials, label strings, controller names and feature and output reports. Captures still reveal your inputs. Review the contents before sharing.

Choose **Open recording** on the tester home screen or drop a recording onto the app home screen. No controller or USB permission is needed for playback.

* Open a `.vkbtest` file by itself. For an older **Controller tester** USB CSV, select the CSV and its matching **Export descriptor** JSON together. A CSV alone opens as raw USB reports with timings.
* Older Gamepad CSV files store levels and omit digital press flags. Replay treats levels of 50% or above as presses for these files only.
* In a hardware workspace, choose **Input monitor → Capture input**. After **Stop capture**, save both **CSV** and **Descriptor JSON**. Open them together to restore the reported axis and hat ranges. Additional service reports appear in the replay’s **Input monitor** view.
* An **Input monitor** CSV alone uses the full 16-bit axis range and assumes eight-direction hats. It still contains the original USB bytes. Input monitor logs may include virtual keyboard reports.

Use **Next sample** and **Previous sample** to inspect individual reports, including several delivered at the same timestamp. The slider moves by sample. **Play** follows the original times at the selected speed. Going back reconstructs state and statistics from the start. The event log and **Timing** always use recorded times. The viewer does not drive a controller, virtual gamepad or keyboard.

The reader accepts up to 10,000 tester samples or 20,000 Input monitor reports. It checks time order, column counts, USB layouts and value ranges in a worker. The file limit is 64 MiB with up to 512 KiB for the layout. There is no cloud upload.

## Measure timing

Open **Timing** to see the time between consecutive input reports of one ID or between Gamepad samples. The top-line rate on **Controls** combines all accepted input reports. Choose a specific report in **Timing** to separate a joystick from a slower auxiliary stream.

The mean, shortest and longest interval, jitter and count of gaps of at least 50 ms cover the run since **Reset test**. Jitter is the population standard deviation. The histogram, median and percentiles cover up to 2,048 recent intervals. Use **Export intervals** to share only the interval number, report ID and duration in milliseconds. No raw control data or hardware identifier is included.

Pause and resume, or move away from the tab, without introducing a long gap into the timing measurements. The next reading starts a fresh interval. Timing measures arrivals at this app. Changes in host scheduling, time precision, display refresh and devices that only report changes can all affect the numbers. A long gap alone does not establish packet loss or the USB polling rate.

## Sensor and bus errors

For a connected configuration workspace, open **Diagnostics → Sensor and bus errors**. To experiment without hardware use the [Gladiator demo](https://weldawadyathink.github.io/vkb-unleashed/?demo&tab=diagnostics).

* **Read sensors once** asks for eight MaRS sensor levels. Some firmware may only support the live statistics stream. The one-time sample stays visible for comparison.
* **Request statistics** enables the controller’s statistics stream. Firmware may continue sending reports until the next restart, even if you close this panel. The view warns when the last statistics report is more than 2.5 seconds old.
* **Latest** shows the most recent report. **Peak** includes brief spikes between screen updates. **Average** uses all readings since you opened Diagnostics or chose **Reset statistics**. Resetting clears the local statistics and leaves the controller running.

A dash indicates no reading. A displayed zero means no errors reported. Sensor levels are scores, while module bus errors are percentages. The color bands mirror the vendor utility. A sensor level under 9 is green, 9 to 49 is amber, and 50 or above is red. Treat these as diagnostic clues. Verify the device, ports and cabling before changing a profile.

## Interpretation

The [WebHID specification](https://wicg.github.io/webhid/index.html) defines each top-level collection's report items as a flattened view. The tester counts nested items once. It supports little-endian absolute fields of up to 32 bits including signed and unaligned values, up to 32 axes, 512 USB buttons and 16 hats. Gamepad mode reads up to 32 axes and 256 buttons. It shows opaque vendor payloads as bytes. It skips ambiguous duplicate input report IDs, malformed lengths, arrays and padding when decoding game controls. USB report counts exclude headers. Chart data uses a fixed-size ring and display updates are rate-limited independently of incoming reports.
