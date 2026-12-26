# Linux installation

The [web app](https://weldawadyathink.github.io/vkb-unleashed/) needs no installation. Use a desktop Chromium browser with WebHID to connect a controller. The Electron app adds background game detection, controller linking while minimized, native USB metadata access and PDF export.

## Debian and Ubuntu

Starting with desktop 0.16, the [release files](https://github.com/Weldawadyathink/vkb-unleashed/releases) include Debian packages. Choose `linux-x64.deb` for Intel or AMD (`amd64`) and `linux-arm64.deb` for 64-bit Arm (`arm64`). Check your system with `dpkg --print-architecture`. The packages are distributed as preview builds without a publisher signature. Use the project release and compare your file with the matching entry in `SHA256SUMS.txt` before installing.

1. Save all drafts and quit any running desktop copy.
2. Open the downloaded file with the system package manager. From its download folder you can also use `sudo apt install ./VKB-Unleashed-0.16.0-linux-x64.deb`, substituting the exact filename. Installation requires administrator access.
3. Start **VKB Unleashed** from the applications menu or run `vkb-unleashed` as your regular user.
4. Reconnect the controller to apply the new HID access rule. On a desktop with systemd-logind the active local session gets access to VKB HID interfaces. Reading optional USB strings may also require the [separate USB device rule](#linux-usb-access). No devices are reset during installation.

Use **App updates** to check for a later package. **Download and verify** puts the matching `.deb` in Downloads. Quit the app and use the system package manager again. The installer does not configure a repository, add an autostart service or change controller settings. `sudo apt remove vkb-unleashed` removes the installed program. Your local library and preferences remain in your account.

## Portable archives

Extract the complete `.tar.gz` and open the **VKB Unleashed** executable inside it. Use the [device access instructions](#linux-usb-access) if needed. Portable updates download a new archive. Keep each version together in its own directory.

**Ubuntu 24.04 can refuse to start an extracted Electron app.** We reproduced this with the 0.14 ARM64 release using a normal launch. The message can mention a misconfigured SUID sandbox helper or a failure to create a namespace. Use the Debian package on supported systems or the web app. Do not disable the sandbox, turn off system-wide restrictions or make an extracted helper setuid.

## Linux USB access

The Debian package includes a rule for VKB HID devices. If you use the portable app or a browser and lack access, an administrator can add this line to `/etc/udev/rules.d/70-vkb.rules` on desktops with systemd-logind.

```udev
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="231d", TAG+="uaccess"
```

Run `sudo udevadm control --reload-rules`, then reconnect the controller. Open the application as your normal user.

For optional [USB labels and slot information](PROFILES.md#read-optional-usb-strings), the following extra rule grants the active local session raw access to VKB USB devices. Add it only if you need this feature. Reload and reconnect again after changing the file.

```udev
SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ATTR{idVendor}=="231d", TAG+="uaccess"
```

## How the package handles sandboxing

Ubuntu restricts the creation of unprivileged user namespaces. Chromium uses namespaces to isolate subprocesses. See [Ubuntu 24.04 release notes](https://documentation.ubuntu.com/release-notes/24.04/) and [Electron process sandboxing](https://www.electronjs.org/docs/latest/tutorial/sandbox).

The Debian package puts the app under `/opt/vkb-unleashed`, owned by root. On systems with AppArmor 4 it registers an [application profile](../app/packaging/linux/vkb-unleashed.apparmor) for the exact installed executable. The profile allows user namespaces. It does not cover arbitrary downloads or development directories. The package omits the Chromium setuid helper. It leaves a pre-existing administrator profile alone and removes its own profile link on uninstall. An administrator's policy may still prevent launch.

The desktop workflow installs the package in temporary Ubuntu runners, starts the installed program directly as an ordinary user, checks the window and renderer restrictions, then runs the interactive desktop checks with Chromium sandboxing enabled. An automated launch with Playwright's default Electron settings alone cannot establish normal sandbox compatibility.
