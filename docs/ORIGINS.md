# VKBDevCfg Explained

These research notes and credits are preserved from the [original project](https://github.com/brewer-corp/vkbdevcfg-explained). They describe the upstream hardware and software at the time of that investigation.

## Headline findings

**The application.** C++Builder on the Delphi VCL, 32-bit x86, 23 MB, single
`.exe`. AlphaSkins for UI, FastReport for PDF export, DirectInput 8 for
enumeration, the Win32 HID class driver for device I/O.

**It is full of names.** Every form class carries run-time type information
mapping handler names to code addresses. `tools/rtti.py` recovers 1,277 named
methods — `btnReadParamClick`, `btnWriteParamClick`, `ReadCPUID`,
`btnSaveParamClick` — which is what turned a 23 MB binary into something that
could be followed.

**The UI, fully recovered.** All 69 embedded form definitions decode cleanly
(`tools/dfm.py`). This surfaced a long list of features the source material
never mentions — Visual Diagram, Curve Wizard, MobiFlight JSON export,
Comparators, Detents, a functional generator, scriptable tests.

**The device.** `231d:0200`, one HID interface, one interrupt IN endpoint, no
OUT endpoint. All configuration travels over **one feature report, `0x59`**, in
both directions.

**The protocol.** Frames headed `A5 command size address crc16`. A handshake
returns the microcontroller's unique ID; that ID is the RC4 key for the
configuration in transit. Reading is one request and 33 replies. Writing is 33
frames and a status word, after which the stick restarts.

**The `.cfg` files.** RC4 under a key compiled into VKBDevCfg, mixed with the
file's own CRC. **Not tied to any device.** They can be decrypted, compared and
created offline.

**Verified on hardware.** A Gladiator EVO R's configuration was read from
Linux, written back unchanged, changed by one setting, and restored to a state
byte-identical to the original.

---

## Method

- **The guide** — built from the source video (credited below), reorganised
  around the model the video describes but never names.
- **Binary analysis** — a PE resource walker, a binary-DFM decoder and an RTTI
  reader, all written from scratch (`tools/peutil.py`, `tools/dfm.py`,
  `tools/rtti.py`).
- **Decompilation** — headless Ghidra 12.1.4, driven by the scripts in
  `tools/ghidra-scripts/`: apply the recovered names, correct the calling
  conventions, decompile the application's 2,061 functions to one file each.
  Where the decompiler gave up, assembly.
- **Device** — every protocol claim marked *verified* was made on the wire from
  Linux, through `hidraw`. Writes came last, after the read path had proved the
  framing, the cipher and both checksums, and after a backup. The first write
  sent the device its own bytes.
- **Profiles** — the cipher was confirmed by decrypting two real profiles and
  re-encrypting them to the identical bytes.

Several conclusions were **overturned by evidence** during this work. They are
recorded rather than quietly fixed:

1. *"The tool imports no cryptographic functions, so it cannot be encrypting."*
   A hand-rolled RC4 is ~190 bytes and leaves no trace in an import table.
2. *"Feature reports are blocked by the Linux kernel; this needs Windows."* The
   request was malformed. See [`tools/superseded/`](../tools/superseded/README.md).
3. *"The `.cfg` key is derived at runtime from device state, and profiles may be
   locked to their device."* That buffer is the USB transport key. The file key
   is a constant. See [`docs/ENCRYPTION-ANALYSIS.md`](../docs/ENCRYPTION-ANALYSIS.md).
4. *"Report `0x58` is Set and `0x59` is Get."* Both are `0x59`.
5. *"The `.cfg` route is closed, so the clipboard is the best remaining seam."*
   The `.cfg` route is open, and so is the direct one.

The pattern in 1–3 is the same each time: absence of the obvious evidence was
read as evidence of absence.

---

## Credits and provenance

- **The source material is [“VKBDevCfg Basics” by DCS Tutorial](https://www.youtube.com/watch?v=KkrukbU1-rE)**
  (27 June 2022). The explainer site is built from that walkthrough, which is
  credited throughout, in the site header, and in the site footer.
- The configuration model comes from VKB's official **NJoy32 Configuration
  Utility User Guide v2.19** (August 2023), linked from
  <https://vkbsimcontrollers.com/pages/downloads>.
- All analysis was performed on software obtained from VKB's public downloads
  page, and on a VKBsim Gladiator EVO R owned by the project.

**This repository contains no VKB binaries, firmware images, or copyrighted
documentation.** Those were analysed locally and deliberately not redistributed.
It also contains no dump of any device's configuration and no device serial
number. It does contain two short constants from the vendor binary, without
which neither the protocol nor the file format can be described.

VKB and VKBsim are trademarks of their respective owners. This is an independent,
unaffiliated documentation and interoperability project, for configuring
hardware you own.

