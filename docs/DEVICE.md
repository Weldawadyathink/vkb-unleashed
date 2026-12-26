# Device settings

These settings affect the whole controller. Make a [backup](PROFILES.md) and change one group at a time. For a V20 controller use [Configure the controller and hats](V20.md#configure-the-controller-and-hats).

## USB, keyboard and media

In **USB & keys**, check how many outputs the operating system can see. Review imported key, media and system actions first. Some actions can send power commands. A keyboard shortcut needs both logical mapping and the virtual keyboard. When held modifiers do not work as expected, check whether the keyboard uses Modified mode. Classic mode supports key combinations.

Set the actual key or media action on a logical output in [Buttons](BUTTONS.md). See [Macros](MACROS.md#build-a-keyboard-sequence) for sequences.

Changing the USB identity can invalidate game bindings and require a new permission grant. Keep the original product ID unless you know the hardware and firmware support the intended setting. A hidden vendor interface can prevent configuration access.

## Timing and trim

Open **Timing & trim** to review shared button timing, encoder settings, trim behavior and fixed axes. Check the [encoder assignment](BUTTONS.md#set-up-an-encoder) before changing a shared value. Several controls may use the same setting.

## POV hats and mouse

Use **POV hats** to select the direction sources and check the hat assignment. For a mini-stick that switches between modes, review [mini-stick switching](BUTTONS.md#mini-stick-switching). A virtual mouse can also use the mini-stick.

Under **Mouse**, verify center and deadzone settings before enabling continuous movement. Set both screen dimensions for absolute positioning. Select a screen point, then click the preview or enter coordinates. On Classic profiles there is one point. Assign clicks, scrolling and point jumps in **Buttons**.

## Modules and ports

Check the module order and address ranges against the controller you actually connected. Use the [control map](CONTROL-MAPS.md#names-and-module-positions) to identify the module behind a contact. For NXT hardware see [Scan connected NXT modules](AXES.md#scan-connected-nxt-modules).

Use **Ports** to inspect connections and **Modules** for unit settings. Keep a copy of the original configuration before adjusting addresses. A wrong assignment can leave buttons or LEDs unavailable. Check [lighting hardware](LIGHTING.md#hardware-and-channels) for serial strip settings.

## Inspect changes

Use **Summary** and **Device report** to inspect assignments. Open **Review** to see the changed fields. A **Block map** comparison can show which bytes differ, including fields the editor cannot yet interpret. Keep your original file to restore unknown settings.
