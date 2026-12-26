# Firmware and bootloader recovery

**Experimental. No physical firmware update has been verified for VKB Unleashed.** These tests exercise the protocol against an in-memory device. A wrong image, interrupted update or protocol incompatibility can leave a controller unusable. Keep access to VKB’s official recovery tools and the hardware guide. If you are only adjusting mappings or calibrating, you do not need to flash firmware.

## Identify files before connecting

Open [Firmware guide](https://weldawadyathink.github.io/vkb-unleashed/?firmware) from the home screen. It works without WebHID, does not open a USB connection, and never starts an update.

- **Identify hardware** narrows the 2.20.C release by the physical features below. Compare the exact filename with the entry in the VKB archive. A shared base may have several images for different grips.
- **Check files** compares SHA-256 digests calculated locally. Select the original 2.20.C ZIP, individual `.vkb` files or historical ZIP and RAR packages. You can also drop `.vkb` files on the home screen. Expand a result to see its catalog name, expected version, size and digest. A matching digest identifies the file, even after a rename. Check the actual hardware separately.
- **Catalog** searches by title, filename, family, version or at least eight characters of a digest. The guide includes 54 release images, the complete ZIP, 57 developer builds and 50 archived V20 images, plus 73 earlier firmware images and their 51 original packages. Unknown results include modified downloads and other versions.

Select up to 192 files at once, totaling up to 32 MB. The checker reads one file at a time. It never opens the contents of an archive or sends files to a server. Duplicate numbers refer to the first identical file in the list.

Archived **V20 testing** images come from the NG folder in the [NJoy32 developer’s firmware archive](https://alex-oz.strana.de/). The folder’s introductory note warns that configurations may differ across builds. The guide can identify 2.03.8, 2.06.0, 2.06.5 and 2.06.8 NG files. Neither normal updates nor recovery can install these experimental images.

### Identify an older package

In **Catalog**, choose **Historical image** or **Historical package**. Search by model or the version printed in a filename, such as `0.92b`, `1.59f` or `1.91.E`. The guide connects each image with its original package. A package match lists the firmware members from the catalog. The app never runs bundled utilities.

These entries record 43 ZIPs and eight RARs from the `Firmware/` and `VKB_Cobra/Firmware/` directories of the VKB archive at `ftp.vkb-sim.pro`. They include early BlackBox, Gladiator, Mamba, KingCobra, Cobra M5 and Z, Gametrix, pedal and controller boards. The archive was served over HTTP. A matching hash identifies the particular archived bytes and cannot establish authenticity or suitability for a device. **Both the installer and recovery tool refuse historical files.** Preserve existing backups and consult the original instructions for the exact controller before attempting recovery.

## Supported files and controllers

Use the original **2.20.C** firmware ZIP from [VKB downloads](https://vkbsimcontrollers.com/pages/downloads) or one of its 54 extracted `.vkb` files. The app compares SHA-256 digests with a pinned catalog. Filenames have no bearing on acceptance. When a ZIP is selected, the app checks the whole archive before expanding a single known member. The same check against the individual image digest follows extraction. Selecting a file does not start a USB transfer.

Individual **2.22.9** files from the [NJoy32 developer’s archive](https://alex-oz.strana.de/) are recognized separately. These 57 developer builds include three Unified MD variants. They are experimental and are never selected by opening the standard release ZIP. The warning on a recognized file identifies the development version. Check the exact hardware revision and intended operating mode. The normal update path refuses any version older than the installed one. Recovery has no access to the installed version.

The catalog covers VKB's first generation, Gladiator, Gladiator NXT and EVO, GNX USB, BlackBox MK1–MK3 and STECS directories. Catalog inclusion establishes which files were checked. Hardware support depends on the controller and bootloader protocols. The normal update path requires a verified Classic, XT or XT2 profile. Bootloader support is limited to USB vendor `231D`, product `0915` or `0916`, feature report `0x59` with exactly 272 data bytes. Other bootloader interfaces and external-module flashing are unsupported.

**Older loaders** with product IDs `0911`, `0912` and `0913` appear under **USB interfaces** for identification only. Use the original recovery utility for the exact board. The [early loader protocol](COMMANDS.md#4-device-identification-and-feature-flags-static) differs from the supported one.

Suggestions use the connected name, product ID and the platform string when available. The app narrows the list when the controller explicitly reports a BlackBox revision. A custom name or product ID may change the match. They cannot identify every grip, twist module, generation or installed adapter. Check the physical labels and the illustrated guides inside the ZIP. The controller also checks the image signature. Never assume that a passed signature check identifies the correct grip.

The updater checks the connected name, product ID and any available USB generation and firmware version again before sending the first bootloader command. An unknown reported generation, mismatched version or conflicting profile size stops the update. If the controller advertises extra slots without a usable XT2 inventory, refresh the inventory first. See [USB information conflicts](CHECKS.md#usb-information-disagrees-with-the-profile).

### Identify by hardware

When you open the original ZIP, choose **Hardware family → Identify by hardware**. This filter is available both on the Firmware screen and in home-screen recovery. It leaves the final choice blank even if one image matches. Changing an answer clears the filtered selection and risk confirmation.

The guide opens by default for a connected XT2 with an unrecognized name and product ID, and for names that span multiple boards such as a Gunfighter with no BlackBox revision. In those cases, a standalone file or a choice from **All families** still requires matching physical details. Changing an answer keeps that file visible but clears approval. Conflicting controller and platform names stop the normal update. The guide cannot override the family check or enable updates on an unknown Classic or XT device.

| Hardware | Distinguishing feature |
| --- | --- |
| Gladiator NXT and EVO | Look beside the throttle on the base. Two encoders indicate original NXT electronics. A left up/down switch and a right encoder indicate EVO. A replacement gimbal alone does not change the electronics. Select the straight or Omni Throttle adapter variant as fitted. |
| STECS | Modern Mk.I and Mk.II and the left Space grip use Unified. The right Space grip uses COSMO R. |
| BlackBox | [VKB Europe’s revision guide](https://flightsimcontrols.com/product/vkb-main-controller-blackbox-stand-alone/) identifies Mk.I by the orange metal case, Mk.II by the black case with a grey button and Mk.III by the black case with a red button. Verify the attached grip, pedals, twist option and mode separately. |
| GNX | A panel attached to a Gladiator follows the base firmware. A separate GNX USB controller has its own image, with a Mod Start variant for startup problems. |
| Gladiator-K and Mk.II | Select the exact base and grip. The K series has a separate left SCG file. |
| First-generation controllers | Match the original board or model. Black, Fat and Vintage Mamba each have separate MCG Pro files. King Cobra and Fat King Cobra also have different files. Verify MKXXI, ThrottleBox, TinyBox and original NJoy32 board labels directly. |

The guide covers all 54 images in the 2.20.C ZIP. First-generation choices follow the archive’s model names. A generic NJoy32 platform string alone does not identify the original NJoy32 board. If a label is ambiguous or the hardware has been modified, check with the manufacturer before flashing.

## Updating a Classic or XT controller

**Check the bootloader model first.** Old controllers can use different bootloaders. Only proceed if you know the device uses the supported 0915 or 0916 interface. A controller with a different bootloader may need VKB’s tools to restart. The profile length alone cannot identify the bootloader.

1. Connect with **USB format → Detect from USB**, or choose the exact size and use **Read device info** on the firmware screen. Updating requires an independently reported USB generation and version that match the profile, a recognized firmware family, and a valid internal profile checksum. An [unverified legacy read](FORMATS.md#inspect-an-unverified-legacy-read) is limited to offline use.
2. Complete the normal update procedure below. Check the recovery ZIP before confirming installation. Keep old-generation profiles separate. A newer version may change the layout.
3. After installation, choose **Read new USB format** on the same unit. The app checks the new format before it reads the profile, then verifies the unit, version and internal checksum. If it cannot confirm the format, reconnect from the home screen to inspect the controller. A failed restart check does not trigger a second installation.

Tests cover a simulated switch from Classic to XT2 and an XT controller whose size remains unchanged. These are protocol examples. They do not establish bootloader support on a specific physical base.

## Normal update

1. Try **Demo → Firmware → Rehearse update** first. Choose the synthetic transfer or a recognized file. The simulator checks the transfer and leaves its installed version unchanged.
2. Save changes, disarm automatic game switching, export extra onboard slots, and close other controller utilities. Keep the selected controller on a reliable direct USB connection. Keep the app open and visible, and the computer powered.
3. Connect the controller and open **Firmware**. Choose the image for the exact hardware. Review the warning. **Back up and start bootloader** rechecks the device and stored settings and verifies the active configuration backup in local storage. Choose **Read onboard inventory** first to include additional profiles. Supported macro banks are saved separately as well. The app requests a [recovery ZIP](PROFILES.md#recovery-archives-and-factory-resets) with individual configuration and macro files. Any backup error stops the operation.
4. After the device reappears, choose its bootloader. The app checks the same microcontroller identity in both modes. A different unit stops the operation. At the final confirmation, either restart without writing or type the displayed model to install.
5. Leave the USB cable connected until verification finishes. The app waits for the controller's signature check, sends the records in the vendor's order, requires acknowledgements and checks the device's reported firmware checksum. It then restarts and checks the unit identity, firmware version and profile checksum. A browser may ask you to select the normal controller again.
6. Review your settings, module inventory, calibration and inputs. Calibrate axes on the physical device. Only load a profile compatible with the reported device type and firmware. To bring over individual settings from an older backup, [rebuild settings on the new profile](PROFILES.md#rebuild-settings-after-a-firmware-update).

## If the unit already starts in bootloader mode

On the home screen, choose **Firmware recovery**. With a known intact installation, **Restart without an update** sends only identity and reset commands. After restart, choose the expected **Profile format after restart** or **Detect from USB**. Select the normal controller for verification. The identity must match the bootloader, even if the product ID changed.

If a transfer was interrupted, the previous firmware may no longer start. Check the official recovery instructions for the hardware. The recovery installer accepts the same verified files and checks the bootloader identity again before programming. This mode cannot obtain a pre-update profile or compare against a previous normal-mode unit. Connect only the intended device, manually confirm the exact hardware and select the matching image.

A failure after erasure is an unverified installation. The app does not resend a failed programming write or restart automatically after a failed checksum. Save the error and verify device state before deciding how to proceed. A cable disconnect, machine shutdown or process crash can interrupt the operation despite the desktop close guard and temporary power request.

## Implementation and evidence

In VKBDevCfg-C 0.93.89 the normal NJoy32 device branch at `0x00412B20` calls the same bootloader entry routine at `0x00412A9C` across single-block generations. The app separately checks the bootloader report layout and identity before offering an installation. WebUSB reads the original device version from [Chromium’s three version fields](https://github.com/chromium/chromium/blob/main/services/device/usb/usb_descriptors.cc#L276-L278), keeping hexadecimal revision numbers intact.

The reference is **ZBootloader2 1.96**, specifically HID enumeration at `0x0040A550`, identity at `0x00405FA0`, programming at `0x00406E88`, final checksum at `0x00406790` and restart at `0x00406260`. VKBDevCfg-C 0.93.89 has corresponding identity and reset routines at `0x00479B08` and `0x00479F04`. The normal-device entry sequence uses the [two boot commands](COMMANDS.md) and switches to a separate WebHID interface.

ZBootloader2 2.01 enumerates the same two product IDs at `0x0040A9E4`. Its programming routine at `0x00406F60` also uses the 272-byte record path. The older ZBootloader-C 1.18 enumerates product 0915 at `0x00405C5C` and sends a 273-byte Windows feature buffer including its report ID at `0x004045A4`. Sharing an ID or length does not establish file or bootloader compatibility. The updater only offers pinned complete images and still requires the controller to identify itself and accept the signature.

Each file in these catalogs has a 192-byte envelope followed by 272-byte transport records. The app verifies the complete file, checks the declared record count and the unique page address range, and leaves the vendor payload and page order intact. The first record has page address zero. Other addresses can be in any order. The simulated peer validates the command sequence, status, identity and checksum handling. This is an interoperability implementation. No firmware, proprietary executables, hardware tokens or bootloader options are distributed.

### Reproduce the catalog and tests

Run from `app/` with Node 24 or later, Python 3 and the original archive.

```sh
python3 scripts/firmware-catalog.py /absolute/path/to/v2_20_C.zip
git diff --exit-code src/core/firmware-catalog.ts
export VKB_FIRMWARE_ZIP=/absolute/path/to/v2_20_C.zip
npm test
npm run build
npm run test:e2e -- firmware.spec.ts usb.spec.ts
```

Optionally reproduce the developer catalog with the original folder structure from `Firmware/v2_22_9_`. Set `VKB_FIRMWARE_NEXT` to that directory in the same shell to include the additional transfer and UI tests.

```sh
export VKB_FIRMWARE_NEXT=/absolute/path/to/v2_22_9_
python3 scripts/firmware-catalog.py --developer "$VKB_FIRMWARE_NEXT"
git diff --exit-code src/core/firmware-developer.ts
npm test
npm run test:e2e -- firmware.spec.ts
```

The developer test verifies 57 complete files, replays the records, and rejects a change to the last byte of each file. The optional archive test checks all 54 files, compares the vendor container checksum, simulates each transfer, and compares all transmitted records byte for byte. The browser tests supply a virtual HID bus, including a bootloader with a different identity. The standalone rehearsal and fault tests need no vendor files. Tests never request physical USB devices.

Reproduce the inspection-only index using the complete NG directory. The additional tests check each file under an unrelated name and verify that it cannot become an installable image.

```sh
export VKB_FIRMWARE_NG=/absolute/path/to/NG
python3 scripts/firmware-catalog.py --ng "$VKB_FIRMWARE_NG"
git diff --exit-code src/core/firmware-ng.ts
npm test
npm run test:e2e -- firmwareCheck.spec.ts
```

For the historical index, use a local copy of the 51 original packages under their original directory names. The [index](../app/src/core/firmware-history.ts) lists the paths. Regeneration uses Python with `libarchive-c` and a local libarchive with ZIP and RAR support. For tests, use a separate folder containing the 51 packages and 73 individual `.vkb` files, with their recorded filenames. The application itself has no RAR dependency.

```sh
python3 scripts/firmware-history.py /absolute/path/to/archive-root
git diff --exit-code src/core/firmware-history.ts
export VKB_FIRMWARE_HISTORY=/absolute/path/to/historical-test-files
npm test
npm run test:e2e -- firmwareCheck.spec.ts
```
