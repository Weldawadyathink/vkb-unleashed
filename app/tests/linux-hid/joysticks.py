"""Two temporary joystick-only HID interfaces for the Linux integration test."""
import os
import select
import stat
import struct
import sys
import time
from pathlib import Path

# Fixed joystick inputs, a vendor-defined output and a 128-byte feature.
# No keyboard, mouse or consumer input collections. No physical USB devices.
descriptor = bytes.fromhex("""
05 01 09 04 a1 01 85 01
15 00 26 ff 0f 75 10 95 08
09 30 09 31 09 35 09 32 09 33 09 34 09 36 09 37 81 02
05 09 19 01 29 80 15 00 25 01 75 01 95 80 81 02
05 01 09 39 09 39 09 39 09 39 25 07 46 3b 01 65 14 75 10 95 04 81 42
06 00 ff 65 00 46 00 00 26 ff 00 75 08 95 17 09 02 81 02
85 0c 09 06 95 3f 81 02 85 08 09 07 95 3f 81 02
85 58 09 03 95 3f 91 02 85 59 09 04 95 80 b1 02 c0
""")
pack = struct.pack


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def send(fd, data):
    require(os.write(fd, data) == len(data), "Short UHID write")


def create(side, serial, uid):
    fd = os.open('/dev/uhid', os.O_NONBLOCK | os.O_RDWR | os.O_NOFOLLOW)
    require(os.fstat(fd).st_rdev == os.makedev(10, 239), "Unexpected UHID node")
    name = 'Unleashed CI EVO ' + side + ' ' + serial
    unique = 'unleashed-' + serial + '-' + side
    pid = 0x201 if side == 'L' else 0x200
    send(fd, pack('<I128s64s64sHHIIII', 11, name.encode(), unique.encode(), unique.encode(),
                  len(descriptor), 3, 0x231d, pid, 0x220c, 0) + descriptor)
    for _ in range(100):
        time.sleep(0.03)
        for dev in Path('/sys/devices/virtual/misc/uhid').glob('0003:231D:%04X.*/hidraw/hidraw*' % pid):
            marker = (dev.parent.parent / 'uevent').read_text().splitlines()
            if 'HID_UNIQ=' + unique not in marker or 'HID_NAME=' + name not in marker:
                continue
            # Only the new virtual node, for the invoking user. The kernel
            # removes it automatically as soon as the UHID handle closes.
            if not os.geteuid():
                entry = os.open('/dev/' + dev.name, os.O_PATH | os.O_NOFOLLOW)
                try:
                    info = os.fstat(entry)
                    number = os.makedev(*map(int, (dev / 'dev').read_text().split(':')))
                    require(stat.S_ISCHR(info.st_mode) and info.st_rdev == number, "Wrong virtual node")
                    os.chown('/proc/self/fd/%d' % entry, uid, -1)
                finally:
                    os.close(entry)
            return fd
    raise RuntimeError("The driver did not create the simulated joystick")


def main():
    uid = os.getuid() or int(os.environ['SUDO_UID'])
    gid = os.getgid() or int(os.environ['SUDO_GID'])
    require(uid > 0 and gid > 0, "Run the test from an ordinary user account")
    for d in Path('/sys/class/hidraw').glob('*/device/uevent'):
        require(not any(':0000231D:' in line for line in d.read_text().splitlines()
                        if line.startswith('HID_ID=')), "Disconnect existing VKB products first")
    serial = os.urandom(8).hex()
    handles = {side: create(side, serial, uid) for side in ['R', 'L']}
    if not os.geteuid():
        os.setgroups([])
        os.setgid(gid)
        os.setuid(uid)
    require(os.getresuid() == (uid, uid, uid), "Could not release elevated privileges")
    print('ready', serial, flush=True)
    deadline = time.monotonic() + 240
    commands = bytearray()
    while time.monotonic() < deadline:
        events = select.select([0, *handles.values()], [], [], 1)[0]
        if 0 in events:
            message = os.read(0, 32768)
            if not message:
                return
            commands.extend(message)
            while b'\n' in commands:
                line, _, commands = commands.partition(b'\n')
                side, what, value = line.decode('ascii').split()
                fd = handles[side]
                if what == 'disconnect':
                    del handles[side]
                    os.close(fd)
                elif what == 'ack':
                    send(fd, pack('<IIH', 14, int(value), 0))
                else:
                    data = bytes.fromhex(value)
                    if what == 'input':
                        require(len(data) == 64 and data[0] in (1, 8, 12), 'Wrong joystick input')
                        send(fd, pack('<IH', 12, len(data)) + data)
                    else:
                        require(len(data) == 129 and data[0] == 89, 'Wrong feature reply')
                        send(fd, pack('<IIHH', 10, int(what), 0, len(data)) + data)
        for side, fd in handles.items():
            if fd not in events:
                continue
            event = os.read(fd, 4380)
            kind, = struct.unpack_from('<I', event)
            if kind in (9, 13):
                code, report, mode = struct.unpack_from('<IBB', event, 4)
                require(report == 89 and mode == 0, 'Unexpected feature request')
                if kind == 13:
                    length, = struct.unpack_from('<H', event, 10)
                    require(length == 129 and event[12] == 89, 'Wrong feature length or ID')
                    print('send', side, code, event[13:12 + length].hex(), flush=True)
                else:
                    print('receive', side, code, flush=True)
            elif kind == 6:
                raise RuntimeError('Unexpected joystick output')
    raise TimeoutError('Test took too long')


if __name__ == '__main__':
    main()
