# Updating VKB Unleashed

Desktop 0.4 and later can find and verify a new app package. If you have an older version, [choose a download](https://weldawadyathink.github.io/vkb-unleashed/?downloads) for the first upgrade. The [web app](https://weldawadyathink.github.io/vkb-unleashed/) loads the current web build when you reload it. If you enabled [offline use](OFFLINE.md), save your work and close all tabs of the app to activate a downloaded update.

## Mac compatibility

Check **Apple menu → About This Mac** for your processor and OS version. Apple Silicon uses the ARM64 download. Intel uses x64. Both 0.20 apps specify macOS 13, but their USB helpers were built for macOS 15. On macOS 13 and 14, the editor might open while USB identification fails. The same issue can affect 0.21 and earlier downloads. In 0.22 the app and both USB helpers target macOS 13. We check this on each package. USB access on macOS 13 and 14 still needs testing with controllers. Try the [web app](https://weldawadyathink.github.io/vkb-unleashed/) in a supported browser for file editing and USB diagnostics.

## Check for a new desktop version

1. Open **App updates** from Home, the editor sidebar or the Help menu. If the home button already says **Update available**, choose it to see the details.
2. Choose **Check for updates**. Leave **Include preview releases** on to see the current preview series. Turn this off to see only stable releases. There may be no stable release yet.
3. Compare the version with the one you have. Read **Release notes** before downloading. The app chooses an archive for your operating system and CPU. On an Apple Silicon Mac running the Intel build under translation it can offer the native build of the same version.
4. Choose **Download and verify**. Keep the window open until verification completes. Use **Cancel download** to stop it. **Show in folder** reveals the verified archive in its own folder under Downloads.

**Check automatically once a day** is optional and off initially. If enabled, the app checks when open and due, with no separate service running after quit. Automatic checks are deferred during firmware transfers. A failed check leaves the previous successful result visible with a warning. You can retry manually. The app never downloads, installs or restarts automatically.

## Install the verified download

Finish controller transfers, save any drafts and quit the old version first. Keep copies of important profiles and macro banks outside the app. For portable builds, extract the new archive to a fresh folder.

* **macOS** — Move the extracted VKB Unleashed.app to Applications. Check that you have the right architecture before you replace the previous copy.
* **Windows** — Open VKB Unleashed.exe from the new folder. Keep the other files in that folder with it.
* **Linux** — The [Debian package](LINUX.md) checks for a matching `.deb`. Open it with your package manager after quitting. The portable version checks for a `.tar.gz`. Open the executable from the extracted folder. See [Linux device permissions](LINUX.md#linux-usb-access) for USB access.

You can confirm the new version in **App updates**. Your local library stays in your operating system user account. Keep the old folder until you have confirmed the new version works.

## Verification and privacy

Checks query the public [GitHub Releases](https://github.com/Weldawadyathink/vkb-unleashed/releases) API. The app sends no controller data, game list or profiles. GitHub receives normal connection metadata such as an IP address. Settings, the last check times and a small release summary stay on this computer. Clearing them resets automatic checking to off. Opening release notes uses your default browser.

The desktop app checks the byte count and SHA-256 digest against the GitHub release asset before giving the package its final extension. A missing digest or a mismatch blocks the download from being offered as verified. This detects damaged transfers. It still relies on the GitHub project and release pipeline. The preview packages have no publisher signature. Mac apps have an ad hoc signature and no Apple notarization. Your operating system may block the application.

If the service is offline or the matching package is missing, use **GitHub Releases** to review the published files and compare the appropriate entry in `SHA256SUMS.txt`. App updates are separate from [controller firmware](FIRMWARE.md).
