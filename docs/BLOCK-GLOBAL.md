# Parameter block: header, global options, external devices, LEDs

Field map of the header, global options, mouse, POV, external-device, LED,
LED-gauge and detent structures in the 4096-byte parameter block described in
[`PARAMETER-BLOCK.md`](PARAMETER-BLOCK.md). All offsets are offsets into that
block. The layout is from **static analysis** of `VKBDevCfg-C.exe` v0.93.89: the
code that moves each value between the settings page and the block was located
(§6), and the positions and encodings were taken from that code. The decode was
then checked for plausibility against real blocks — one block read from a VKBsim
Gladiator EVO R (firmware 2.20.C) and two saved profiles from another unit of
the same model — in the sense that it reads as a sensible configuration. That is
a consistency check, not a proof of what the firmware does with each field.

**A handful of fields here have been exercised on hardware**; they are marked
***verified*** where they appear:

- `block[4:8]` is a CRC-32 — the STM32 hardware CRC — of `block[8:4096]`. The
  device recomputes it itself on every write, whatever the host sends
  ([`PROTOCOL.md`](PROTOCOL.md) §4–§5).
- `block[8:10]` is the firmware version word (`0x220C` on firmware 2.20.C) and
  `block[2]` is the device type id: `0x11` on a Gladiator EVO R, and also on a
  Gladiator Omni L, so it names a family rather than a model. The stick
  keeps its own type id whatever it is sent ([`PROTOCOL.md`](PROTOCOL.md) §5).
- The pulse times T_Tgl and T_Gen, the tempo time, the number of hats, the
  virtual-keyboard and multimedia switches (as far as the HID descriptor), and
  "Virtual BUS over USB" (§1).

Two labels are used, as in [`PROTOCOL.md`](PROTOCOL.md):

- ***verified*** — observed on a real device.
- ***static*** — read out of the binary, not exercised on hardware.

Every row not marked ***verified*** is ***static***.

Confidence is **high**, **medium** or **low**:

- **high** — position and meaning were read directly from the code that moves
  the value between the settings page and the block;
- **medium** — the position was read from the code but the meaning (a name, a
  value mapping) is partly inferred, or the reverse;
- **low** — the field is known to exist but its meaning is unresolved, or only
  one reference was seen;
- **—** — the bits are not touched by any code found, and are unknown.

A split rating such as "medium (field), low (meaning)" rates the parts
separately. "Not rated" means the analysis assigned no level to the row.

Notation. Block offsets are written with three hex digits (`0x01B`); addresses
in the executable with eight (`0x0041133C`). Evidence entries of the form
`ctl 0x3E7` give the numeric ID of the control that edits the field: the tool
creates most of its settings controls at run time, tags each with an ID, and
routes them through large switch statements, the dispatchers (§6). "Case at
`0x0056EC71`" is the address of that control's case body. An address in
`0x005462D4`–`0x0056F444` is in the **UI→block** dispatcher (`0x005462D4`); one
in `0x005151B8`–`0x00546288` is in the **block→UI** dispatcher (`0x005151B8`).
The two share one ID space. Structures with several records have their own
dispatchers, whose ID numbers can repeat those of the global pair. Function
names are the tool's own method names, taken from its run-time type information;
functions without a published name, and program globals, are cited by address.
The global `0x00F08DE8` is the in-memory copy of the block, so global
`0x00F08DE8 + N` is block offset `N`.

Several rows depend on device-generation flags in the tool, at `0x00F081A3`
(A3) and `0x00F081A4` (A4), as in [`BLOCK-BUTTONS.md`](BLOCK-BUTTONS.md). This
document is for the 4096-byte layout (A3 = 0). A3 selects an alternate layout,
a 0xC00-byte per-profile record used by other device families
([`CFG-FILE-FORMAT.md`](CFG-FILE-FORMAT.md)), which is not covered here. The
analysis takes the test device to have A4 = 1.

Neighbouring regions are in [`BLOCK-AXES.md`](BLOCK-AXES.md) and
[`BLOCK-BUTTONS.md`](BLOCK-BUTTONS.md); the whole-block map is in
[`PARAMETER-BLOCK.md`](PARAMETER-BLOCK.md).

---

## Summary of structures

| Block offset | Record size | Count | What |
|---|---|---|---|
| `0x000`–`0x009` | 10 B | 1 | Device type id, marker, CRC-32, firmware word (§1) |
| `0x00A`–`0x01F` | 22 B | 1 | Global options, bit-packed (§1) |
| `0x020`–`0x021` | 2 B | 1 | Register-enable mask (§1) |
| `0x022`–`0x024` | 3 B | 3 | USART1–3 port bytes (§1) |
| `0x025`–`0x029` | 5 B | – | Never referenced; zero in the real block (§1) |
| `0x02A`–`0x033` | 10 B | 1 | Mouse block (§2.1) |
| `0x034`–`0x03B` | 4 B | 2 | POV records 0 and 1 (§2.2) |
| `0x31C`–`0x323` | Folding trigger | Axis, four virtual button positions and two thresholds (below) | static | `Trigger_VBUT1Change` `0x00514DA4` |
| `0x324`–`0x326` | unknown | – | not rated | – |
| `0x327` | key delay | Low nibble is the `cmbKeyDelay` / "Dly" combo (`block[0x327] & 0x0F`, `ctl 0x387`); bits 5–7 are the combo with `ctl 0x36`. Bit 4 unknown. | medium | `ctl 0x387` |
| `0x328`–`0x32A` | Brake lever | Axis, threshold and three virtual buttons (below) | static | `Brake_VBUT1Change` `0x00514E54` |
| `0x32B` | not described | – | not rated | – |
| `0x32C`, `0x32D` | **System Address Low / High** | The controller's own address (`AdrL` / `AdrH`) on the serial bus; the external sheet captions are "System Adress Low/High" (sic). Real block: `..` and `..`. | high | `ctl 0x33`, `ctl 0x34` |
| `0x32E`–`0x32F` | **Serial number** | A u16 entered in an edit box captioned "SN:", four digits 0000–9999, parsed as hex. Real block: `..`. | high | `ctl 0x35` |

The control builder at `0x004F60F4`, display dispatcher at `0x006DAA74`,
writer at `0x006F96D0` and line ownership routine at `0x00425AA4` agree
on the MCG layout. Control IDs run from `0x12C` to `0x14A`.

| Offset | Bits | Function |
|---|---|---|
| `0x31C` | 0–4 | Trigger axis, stored from zero. Before 2.14 this splits into 3 axis bits and 2 virtual-controller bits. |
| `0x31C` | 5–8 | Armed threshold, 1–15 |
| `0x31D` | 1–7 | First trigger line minus one |
| `0x31E`, `0x31F` | 0–7 | KdHi and KdLo |
| `0x320` | 0–12 | Signed bias |
| `0x321` | 5–6, 7 | Base, trigger enable |
| `0x322` | 0, 1, 2 | Safe, Fire 1, Fire 2 enable flags |
| `0x322` | 3–5, 6, 7 | Fire threshold (1–7), Armed enable, pulse on Safe and Armed |
| `0x323` | 0–1 | Fire mode M0, M1 or M2 |
| `0x328` | 0, 1–7 | Brake enable, first brake line minus one |
| `0x329` | 0, 1, 2 | Pulse, low limit, high limit |
| `0x329` | 3–5 | Brake threshold, 1–7 |
| `0x329` | 6–7 | Brake axis bank, each bank spans 8 axes |
| `0x32A` | 0–4 | Zero-based brake axis within the bank. The editor writes 0–7 and preserves the top three bits. |

For a first trigger line of N the four positions are Safe at N,
Fire 1 at N+1, Fire 2 at N+2 and Armed at N+3. Disabled positions leave
holes. The brake threshold uses its first line and the low and high
limits use the next two. The XT2 editor follows the utility in hiding
the legacy trigger calibration for firmware 2.14.0 and later and the
axis selectors from 2.19.F onward. Newer profiles retain those bytes.

The real block's `0x31C`–`0x32B` reads `20 00 00 00 00 00 08 00 | 00 00 00 10 |
FE 18 00 00`: the trigger record, `0x324`–`0x327`, and the brake record plus
`0x32B`.

---

## 3. External devices, `0x330`–`0x3AF`

**Left or right is a setting, not a model.** The stick's USB name and product
ID follow the grip type in record 0 (byte 2, below): SCG gives "EVO R" and an
even product ID, SCG-L gives "EVO L" and the next, odd one. That is also all
the vendor program looks at when it chooses a right-hand or left-hand picture —
the parity of the product ID. So a profile copied from a right-hand stick to a
left-hand one changes what the stick calls itself, and a game will see a
different device.

Standard or Omni is different: it is the firmware. VKB's 2.20.C package has
separate images for the Gladiator EVO and NXT with the Omni Throttle adapter,
and a stick flashed with one reports a product ID in a different range:

| Product ID | Stick | How it is known |
|---|---|---|
| `0x0200` | Gladiator EVO, right hand | the test stick |
| `0x0201` | Gladiator EVO, left hand | the test stick with its grip type changed |
| `0x3200` | Gladiator EVO Omni, right hand | *inferred*: the vendor program gives this ID the right-hand flag and its own icon |
| `0x3201` | Gladiator EVO Omni, left hand | reported by the owner of one |

The vendor program (`DevListBoxClick`, `0x00415480`) treats any ID below
`0x0600` by its parity and then names exactly two more, `0x3200` and `0x3201`,
with the same right and left flags but icons of their own. It has no text for
them, which is why a search for "Omni" finds nothing.

Eight records of 16 bytes. Block→UI dispatcher `0x006935F4` (control IDs
0x65–0x76), per-byte dispatcher `0x0068D36C`, status text `ExtDevStat`
(`0x0042A968`), type names function `0x006D6258`.

| Byte | Bits | Field | ctl | Notes |
|---|---|---|---|---|
| 0 | all | **AdrL**, device address low | 0x65 | `ExtDevStat` prints `N:byte1.byte0`. |
| 1 | all | **AdrH**, device address high | 0x66 | The VKB manual gives "AdrH=17". |
| 2 | 0–4 | **device type**; 0 = NONE (record unused) | 0x67 | Table below. The code tests `rec[2] & 0x1F` everywhere. ***Verified*** to decide which hand the stick says it is: with type 8 (SCG) a Gladiator EVO reports the USB name `Gladiator EVO R` and product ID `0x0200`; with only this field changed to 9 (SCG-L) it reports `Gladiator EVO L` and `0x0201`. |
| 2 | 5–7 | polling interval index | 0x68 | 1, 2, 4, 8, 16, 32, 64, 128 ms. Poll combo. |
| 3 | 0–1 | alternate configuration | 0x76 | 0 = none, 1–3. `ExtDevStat` prints `[n]` if nonzero. |
| 3 | 2–4 | serial port | 0x69 | 0–2 = USART1–USART3; `ExtDevStat` shows value + 1. |
| 3 | 5–7 | low 3 bits of "Ax N" (number of axes) | 0x6A | `btnReadParamClick` tests `rec[3] & 0xE0` (any axes). |
| 4 | 0–3 | spin " # (1..16)" (0 shows as 16) | 0x6B | Meaning low. The buttons document reads the same bits as the first register the device claims ([`BLOCK-BUTTONS.md`](BLOCK-BUTTONS.md) §9). |
| 4 bits 4–7, 5 bit 0 | 5 bits | **Number of registers** (0–16) | 0x6C | `(u16(rec+4) >> 4) & 0x1F`. |
| 5 | 1 | high bit of "Ax N" (bit 3) | 0x6A | |
| 5 | 2–5 | **Number of encoders** (0–9) | 0x6E | |
| 5 bits 6–7, 6 bits 0–3 | 6 bits | **Number of LEDs** (0–63) | 0x70 | `(u16(rec+5) >> 6) & 0x3F`. |
| 6 bits 4–7, 7 bits 0–1 | 6 bits | **Bind LEDs: first LED number** | 0x71 | `(u16(rec+6) >> 4) & 0x3F`. |
| 7 | 2 | "Reg bindings" checkbox | 0x6D | |
| 8–15 | 8 × u8 | per-slot binding bytes | 0x73–0x75 | See below. Type-dependent; meaning low. |

Confidence: the analysis gives no per-row ratings for this table, only
"meaning low" for the two rows so marked; it rates the explanation of the
differences between the two units' record 0 (below) **high**. The decoded
values of the real block (below) are the cross-check on the layout. Byte 7 bits
0–1 and 3–7 are not covered.

**Slot bytes.** For each of the bytes 8–15, bits 0–2 are the role (`ctl 0x73`)
and bits 3–4 are the sub-module − 1 (`ctl 0x74`). The analysis summarised
`ctl 0x75`, a "5-bit index + 1" (for example "V_MaRS X/Y → axis #"), as bits
3–7. The dispatcher code (`0x0068D36C`) computes the displayed value for
`ctl 0x75` as `(b & 0x18) + (b >> 5) + 1`, so bits 3–4 contribute in steps of 8
and bits 5–7 the low part; that formula, not a plain bits 3–7 field, is what
reproduces the worked decode of record 0 below.

### Device types

Bits 0–4 of byte 2, names from the function at `0x006D6258`; any other value
gives a blank name.

| Type | Name | Type | Name |
|---|---|---|---|
| 0 | NONE | 13 | SEM |
| 1 | Generic device | 14 | THQ |
| 2 | TRudder | 15 | FSM.DIY |
| 3 | KG12 | 16 | FSM.GA |
| 4 | KG12 Twist | 17 | FSM.XX |
| 5 | GF Base L | 18 | STEM |
| 6 | GF Base | 19 | MTG-R |
| 7 | MCG | 20 | MTG-L |
| 8 | SCG | 21 | MTS-R |
| 9 | SCG-L | 22 | MTS-L |
| 10 | TMW Adapter | 23 | TR3 |
| 11 | F14 Stick | 24 | RP |
| 12 | MCG Ultimate | 25 | LP |
| | | 31 | NXT Joker |

Other code that looks at the type: `btnReadParamClick` tests record 0 against 2
(TRudder) and `0x17` (TR3) and acts on the global at `0x00F081A9`; it stops an
enumeration of the records at type 7 (MCG) or `0x0C` (MCG Ultimate);
`TForm36` gives types `0x0D`, `0x0E`, `0x10` and `0x12` (SEM, THQ, FSM.GA,
STEM) specific icons and port numbers.

### Worked decode, record 0

Real block, `0x330`–`0x33F`:

```
0B 11 48 84 42 80 A0 00 | 81 A1 44 45 00 00 00 00
```

| Byte | Value | Reading |
|---|---|---|
| 0 | `0B` | AdrL = 11 |
| 1 | `11` | AdrH = 17 |
| 2 | `48` | bits 0–4 = 8: **SCG**; bits 5–7 = 2: poll index 2, 4 ms |
| 3 | `84` | alternate configuration 0 (none); port 1 = USART2; low 3 bits of "Ax N" = 4 |
| 4–5 | `42 80` | " #" spin = 2; number of registers = `(0x8042 >> 4) & 0x1F` = 4; "Ax N" bit 3 = 0, so Ax N = 4; encoders 0 |
| 5–6 | `80 A0` | number of LEDs = `(0xA080 >> 6) & 0x3F` = 2 |
| 6–7 | `A0 00` | first bound LED = `(0x00A0 >> 4) & 0x3F` = 10; "Reg bindings" off |
| 8–15 | `81 A1 44 45 00 00 00 00` | slot bytes: (role, index) = (1, 5), (1, 6), (4, 3), (5, 3), then four empty |

Records 1–7 are all zero.

Cross-checks: the 4 ms poll and `AdrH` = 17 agree with the example defaults in
VKB manual §12.5.2 (given there for a Gunfighter base with an MCG grip, "Poll =
4 ms, AdrH=17"); the use of USART2 agrees with manual §12.2.2 ("Combined
devices use USART #2"); the header's USART2 byte (`0x023`, §1) is the only
nonzero port byte; and the two LEDs bound starting at LED 10 are LEDs 10 and 11,
the two grip LEDs the LED events in §4.5 use.

### The other unit

The second unit's profiles hold `0C 11 49 …` in the same place: AdrL = 12, and
byte 2 `0x49` gives type **9, SCG-L**, with the same poll index. In the regions
covered by this document the two units differ in byte 0 of record 0 (`0x0B`
against `0x0C`), in the low five bits of byte 2 (8 against 9), and in the CRC
word, which follows from the other two. That is real differential evidence for
the type field: apart from the address byte it is the only value that differs,
and 8 and 9 are the adjacent entries SCG and SCG-L in the type table. Why the
address differs by one along with the type is not explained, and what the
SCG / SCG-L distinction means physically (for example whether "-L" denotes a
left-hand grip) is not established.

---

## 4. LEDs

### 4.1 Channel masks, `0x3B0`–`0x3B7`

One byte per LED number *n* from 0 to 7. In `GetLedPowerColor` (`0x00429680`):
bits 0–2 say which colour channels exist for colour 1 (R = bit 0, G = bit 1,
B = bit 2) and bits 3–5 the same for colour 2. For LED numbers 8 and up the mask
is taken as 7 (all channels). Bits 6–7 are not used by these functions.
Evidence: `GetLedPowerColor` and `GetLedEvent` (`0x0042972C`).

Real block: LED 0 is `0x0C` — colour 1 = blue only, colour 2 = red only (the
base's system LED); LEDs 1–7 are `0x40` (bit 6 set, no channels).

### 4.2 Event table, `0x3B8`

Event *n* is the six bytes at `0x3B8 + 6n` (`Get_PAR_LEDEVENT`, `0x00429398`).
The maximum number of events is returned by `Get_Max_LEDEVENT` (`0x00437C08`):
12 if the flag A4 (`0x00F081A4`) is clear; 32 if it is set and the flag at
`0x00F081CF` is clear; 52 (`0x34`) if `0x00F081CF` is set. Fifty-two events end
the table exactly at `0x4EF` (52 × 6 = `0x138`); the next structure starts at
`0x4F0`. Which of 12, 32 or 52 applies to this device was not determined; with
A4 taken as 1 for the test device it would be 32 or 52. Only the first five
events are nonzero in the real block. The LED gauge records are separate
structures, at `0x7D0` (§5.3).

### 4.3 Event record

| Byte | Bits | Field | Encoding / values | Confidence | Evidence |
|---|---|---|---|---|---|
| 0–2 | 24-bit LE word | LED state | R1 bits 0–2, G1 3–5, B1 6–8, R2 9–11, G2 12–14, B2 15–17, MODE 18–20, COLOR MODE 21–23. See below. | high | `GetLedEvent` uses fields at shifts 0, 3, 6 and 9, 12, 15; the block→UI dispatcher `0x006B7F00` reads `(rec[2] >> 2) & 7` (`ctl 0x7C` "MODE") and `(rec[2] >> 5) & 7` (`ctl 0x7D` "COLOR") |
| 3 | 0–3 and 5 | event type | `(b3 & 0x0F) + ((b3 >> 5) & 1) * 16`, 0–0x17; table in §4.4. | high | instructions `0x006BD635`–`0x006BD64C` |
| 3 | 4 | "Invert event" | | high | `ctl 0x79` |
| 3 | 6–7 | "Alt" combo | | high | `ctl 0x82` |
| 4 | all | event parameter | `ctl 0x7A` "OP1", spin 0–255. `ctl 0x81` is `(b4 >> 5) + 1`, a second operand for event types whose `Get_LEDEVENT_options` entry has a two-operand flag. The analysis lists both without saying how they share the byte. | medium | `ctl 0x7A`, `ctl 0x81`; `Get_LEDEVENT_options` `0x00429148` |
| 5 | 0–6 | LED number | Spin 0–127. | high | `ctl 0x7B` |
| 5 | 7 | checkbox | Caption unresolved; always 0 in the real block. | low | `ctl 0x80` |

The LED event dispatchers are `0x006B7F00` (block→UI) and `0x006BD608`.

**Relation to the public LED block.** Event bytes 0–2 use the same packing as
the four-byte LED block of VKB's public runtime command (`59 A5 0A …`,
described in [`PRIOR-ART.md`](PRIOR-ART.md)): the 24 bits that follow the LED
number there, `R1 G1 B1 R2 G2 B2` at three bits each, a 3-bit mode and a 3-bit
colour mode. The mode values (0 off, 1 constant, 2 slow, 3 fast, 4 ultra-fast)
and colour-mode values (0 colour 1, 1 colour 2, 2 colour 1 / colour 2,
3 colour 2 / colour 1, 4 colour 1 + colour 2) are the ones in that table. In
the public block the LED number is a separate leading byte; in a stored event it
is byte 5, bits 0–6, and bytes 3–4 hold the event type, the "Invert event" and
"Alt" bits, and the event parameter.

### 4.4 Event types

Names from `GetEventNameByIndex` (`0x00428A50`); the type is 5 bits, and values
0 and 0x18 and above give "External" (the default case).

| Type | Name | Type | Name |
|---|---|---|---|
| 0 | External (default) | 12 | Rudder Connect |
| 1 | Zero event | 13 | BUS Error |
| 2 | SHIFT | 14 | POV Active |
| 3 | Fix Axis | 15 | Mice Active |
| 4 | Calibration | 16 | Profile N |
| 5 | Physical Button | 17 | Cyclic Switch |
| 6 | Virtual Button | 18 | P-Alternate Function |
| 7 | Logical Button | 19 | V-Alternate Function |
| 8 | Axis in center | 20 | Boolean Function |
| 9 | MaRS fault | 21 | Detents Set |
| 10 | Calibration fault | 22 | Detents State |
| 11 | SubSHIFT | 23 | Trimmer in center |

The operand range per type is returned by `Get_LEDEVENT_options`
(`0x00429148`). Examples noted: buttons 0x80, SHIFT 2, SubSHIFT 7, POV 4,
profile 9, detents set 5; the other ranges were not transcribed.

### 4.5 Worked decode, the real block's LED events

Notation: `B3` is the blue field with raw value 3, `C1` and `C2` are colours 1
and 2. All five decode plausibly.

| Event | Bytes | LED | Event type | Colours | Mode |
|---|---|---|---|---|---|
| 0 @ `0x3B8` | `C0 06 04 01 00 00` | 0 (system LED) | 1 Zero event | C1 = B3, C2 = R3 | constant, colour 1 |
| 1 @ `0x3BE` | `58 01 04 01 00 0A` | 10 (grip) | 1 Zero event | C1 = G3 B5 | constant |
| 2 @ `0x3C4` | `40 01 0C 04 01 00` | 0 | 4 Calibration, operand 1 | C1 = B5 | fast, colour 1 |
| 3 @ `0x3CA` | `02 00 04 1E 01 0B` | 11 (grip) | 14 POV Active, inverted, operand 1 | C1 = R2 | constant |
| 4 @ `0x3D0` | `C0 0A 50 0D 00 00` | 0 | 13 BUS Error | C1 = B3, C2 = R5 | ultra-fast, colour 1 / colour 2 (alternating) |
| 5 onward | zeros | | | | |

The colours used on LED 0 (blue as colour 1, red as colour 2) agree with its
`0x0C` channel mask in §4.1. LEDs 10 and 11 are the two LEDs that
external-device record 0 binds (§3).

---

## 5. Other regions

### 5.1 `0x5E0`–`0x5EF`, global-option extension

`0x5E0` bits 0–2 are the "Rls Time" combo (`ctl 0xC`; 300, 400, 500, 600, 700,
800, 1000 ms). Bits 3–6 are the LED **brightness**, stored as 16 − *n* for *n*
from 1 to 16 (`ctl 0x3F`, spin "Brightness 1..16"). The real block has `0x68`:
Rls Time index 0 (300 ms) and brightness 3. `0x5EE` and `0x5EF` correspond to
control IDs 0x3D4 and 0x3D5; the controls were not located. `0x5F0` is touched
by `TForm10::ENC_TNChange` and the function at `0x007444A0` (an encoder table);
it is outside this document. No confidence level was assigned to this region.

[`BLOCK-AXES.md`](BLOCK-AXES.md) §1 and §10 list the non-zero bytes at `0x5E0`,
`0x603` and `0x607` of the real block as not tied to any axis dialog. They are
the fields described here and in §5.2.

### 5.2 `0x600` and `0x604`, POV 2 and 3

The layout is the one in §2.2. Both records are unused in the real block, each reading `00 00 00 7F` (so `0x603` and `0x607` are `0x7F`).

### 5.3 `0x7D0`–`0x7FF`, LED gauges (linear indicators)

Four 12-byte records, record *k* at `0x7D0 + 12k` (global `0x00F095B8 + 12k`,
registered in the list at `0x00F08D30`). Block→UI dispatcher `0x006CD76C`
(control IDs 0x1F5–0x201), used from `RefreshExternal` and `ShowSheetExternal`
(`0x0071704C`). All four records are zero in the real block.

Confidence: layout **medium**, names **low**.

| Byte | Bits | Field | ctl |
|---|---|---|---|
| 0 | 0–4 | axis N | 0x1F5 |
| 6 | 2–7 | N LEDs | 0x1F6 |
| 7 | 6–7 | axis type, Normal / Logical | 0x1F7 |
| 7 | 0–5 | "Serial Led Base" | 0x1F9 |
| 8 | 0–2 | Type (UFC, U±, CFS) | 0x1F8 |
| u16 at 8 | 3–9 | a 0–100 % value | 0x1FA |
| u16 at 9 | 2–8 | a 0–100 % value, labelled "OverLimit" or "Center" (the analysis does not say which) | 0x1FC |
| 10 | 1 | Reverse order | 0x1FB |
| 0 bits 5–7 and 1 bits 0–2 onward | | four colour fields; only where the first starts is recorded | 0x1FE–0x201 |

### 5.4 Detents, `0xB00`–`0xDB1`

VKBDevCfg 0.93.89 builds the STECS and TECS controls in
`TabSheetDetendsActivate` (`0x004F8EB4`). The encoders at `0x00655800`
and `0x00643920` and readback at `0x0063FF70` identify the following
packed fields. These are static findings. Hardware response is unverified.
Positions, widths and speed values use tenths of one percent. All bit ranges
start at the low bit of the listed byte and may extend into the next byte.

| Offset | Bits | Meaning |
|---|---|---|
| `0xB00` | 0–6 | Speed threshold |
| `0xB01` | 0–4, 6–10 | Pulse and static pulse, in units of 10 ms |
| `0xB02` | 3–7 | Static hysteresis |
| `0xB03` | 0–4, 5, 7 | Dynamic hysteresis, clutch, enable detents |
| `0xB07` | 4–7 | Backlash |
| `0xB0A` | 0–7 | Minimum PWM |
| `0xB0B` | 0–3, 7 | Zero-based active set, extended TECS table |
| `0xB0C` | 0–7 | Zero-based first reset button |

The fixed table has ten sets of four six-byte records.
`0xB10 + 24 × set + 6 × slot` locates a slot using zero-based indices.
The standard STECS view exposes five sets of three, with extra slots
available in the advanced layout. Changing how many slots are visible
does not modify the profile.

Extended TECS records occupy `0xC00`–`0xD7F`. The 50-byte table at
`0xD80` contains one-based starting record numbers. Successive offsets
delimit each set, with equal offsets for empty sets. The first zero ends
the list. The record base is `0xC00 + 6 × (offset − 1)`. The editor
supports the 16 sets selectable by the four-bit active field, up to five
records per set and 64 records in total. It preserves any following
indexed records when moving data and refuses to grow into occupied
unindexed space. See `0x00710738`, `0x007109B4`, `0x0041BFB8` and
`0x0041C008`. The fixed and extended tables are independent.

| Record byte | Bits | Meaning |
|---|---|---|
| 0 | 0–2 | Shape. STECS uses off, L idle, L afterburner, V, W. TECS uses off, idle, afterburner, V, double idle, double afterburner, triple afterburner. |
| 0 | 3–12 | Centre position |
| 1 | 5–12 | Width |
| 2 | 5–7 | Off, in zone, outside, at or above, at or below, above, below, two-sided |
| 3 | 1–7 | Curve correction plus one, zero for off |
| 4 | 0–6, 7 | First event line (zero disables), pulse mode |
| 5 | 0 | Soft detent |

Events use consecutive left and right lines. Two-sided events add
secondary left and right lines. The editor checks for overlap and
assignments past line 128 before applying changes.

For measurement, `Set_Detent` (`0x0043F314`) uses the signed little-endian
raw lever words of input report 8, subtype `0x37` (see `0x0042BBEC`).
For each edge, compute `floor((raw + 8192) × 1000 / 16384)`. The centre
is the floor of the average. Width is the absolute difference plus two,
both still in tenths. The editor enforces minimum widths of 2% for STECS
and 5% for TECS, and refuses spans greater than 25%.

The [macro bank](MACROS.md) is a separate 1,024-byte transfer. The main
block stores only references to its sequences.

Also noted, outside the structures decoded here: `0x6BA` is referenced together
with `0x4F0` and `0x4F4` by the functions at `0x0071F844` and `0x0071F968`; the
analysis assigns it to the boolean-button area
([`BLOCK-BUTTONS.md`](BLOCK-BUTTONS.md)). The 12-bit "port" fields at
`0x608`–`0x619` (three 24-bit groups at `0x608`–`0x610` and three at
`0x611`–`0x619`, each two 12-bit values) reuse control IDs 0x65–0x6A and
0x6F–0x74 in the UI→block dispatcher; they are zero in the real block and their
meaning is unknown.

---

## 6. How this was derived

The tool builds most of its settings controls at run time instead of in its
form resources, and registers each under a numeric ID. Two very large switch
functions copy a value between the control with a given ID and a byte or
bit-field of the in-memory copy of the block: the UI→block dispatcher at
`0x005462D4`–`0x0056F444` and the block→UI dispatcher at
`0x005151B8`–`0x00546288`. Structures with many records have their own
dispatchers: POV `0x0067A55C`, external-device record `0x006935F4` /
`0x0068D36C`, LED event `0x006B7F00` / `0x006BD608`, LED gauge `0x006CD76C`,
virtual button `0x006DAA74`, detents `0x00655800` / `0x006476B4`. These
functions defeat the decompiler, so they were read as assembly: the ID compare
tree and jump tables were followed to each ID's case, and the case body shows
the exact block offset and the masks and shifts applied for each control class.
Captions and hints come from the tool's localisation table, found through the
registration of each control. The result was then checked against one real
block and two saved profiles to see that decoded fields held plausible values;
that is a plausibility check, not a test of behaviour.

---

## 7. Not determined

- The meaning of `block[0x000]` and `block[0x001]`; the exact meaning of
  `0x003`, `0x00A` (`ctl 0x4`), `0x00B` bit 7, `0x010` bit 6, the writers of
  `0x013` bits 0 and 5, `0x025`–`0x029`, the label of `0x00E` bits 0–3 and the
  control for `0x00E` bits 6–7.
- The per-port bit layout of the three USART bytes at `0x022`–`0x024` (only
  `(b & 7) == 2` is known), and the 12-bit fields at `0x608`–`0x619` and
  `0x02D`–`0x02F`.
- The POV type and mode value-to-name tables (positions known, names not
  mapped).
- The detent-set inner layout and physical verification of LED behavior.
- USB VID / PID override fields: only the PID bias (`0x00F` bits 6–7, with bit 5)
  was found. No VID field, device name string or serial string exists in the
  header; the serial number is four digits at `0x32E`.

Also unresolved in the sections above: how many LED events this device holds
(12, 32 or 52); the captions and meaning of the two virtual-button records at
`0x31C` and `0x328`; the meaning of the external-device slot bytes per device
type; the controls behind `0x5EE` and `0x5EF`; the gauge fields' names; and how
the 1–64 SPI2 spin fits a five-bit field.
