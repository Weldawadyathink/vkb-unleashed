// Return only VKB capability strings. No feature commands, interface claiming, kernel driver
// changes, writes, device resets or arbitrary USB requests. The caller supplies one PID.
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

#if defined(_WIN32)
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <setupapi.h>
extern "C" {
#include <hidsdi.h>
#include <hidpi.h>
}
#elif defined(__APPLE__)
#include <CoreFoundation/CoreFoundation.h>
#include <IOKit/IOCFPlugIn.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/usb/IOUSBLib.h>
#elif defined(__linux__)
#include <fcntl.h>
#include <linux/usbdevice_fs.h>
#include <sys/ioctl.h>
#include <unistd.h>
#include <filesystem>
#include <fstream>
#else
#error Unsupported USB platform
#endif

static constexpr uint16_t vendor = 0x231d;
using Descriptor = std::array<uint8_t, 256>;
enum Result { OK = 0, BAD_ARGUMENT = 2, ABSENT, AMBIGUOUS, UNAVAILABLE, NO_STRINGS };

static uint16_t word(const uint8_t* data) {
  return static_cast<uint16_t>(data[0] | (data[1] << 8));
}

static size_t sizeOfString(const Descriptor& d, int received) {
  return received >= 4 && d[0] >= 4 && d[0] <= received && !(d[0] & 1) && d[1] == 3
    ? static_cast<size_t>(d[0] - 2) : 0;
}

// Emit only decimal integers and hex UTF-16LE. A string can never introduce another record.
static void emit(unsigned index, const uint8_t* bytes, size_t size) {
  std::printf("%u ", index);
  for (size_t i = 0; i < size; ++i) std::printf("%02x", static_cast<unsigned>(bytes[i]));
  std::putchar('\n');
}

#if defined(_WIN32)
struct Device {
  HANDLE handle = INVALID_HANDLE_VALUE;
  USHORT version = 0;
  ~Device() { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }

  Result find(uint16_t pid) {
    GUID guid{};
    HidD_GetHidGuid(&guid);
    HDEVINFO devices = SetupDiGetClassDevsW(&guid, nullptr, nullptr, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
    if (devices == INVALID_HANDLE_VALUE) return UNAVAILABLE;
    Result result = ABSENT;
    SP_DEVICE_INTERFACE_DATA entry{};
    entry.cbSize = sizeof(entry);
    for (DWORD i = 0; SetupDiEnumDeviceInterfaces(devices, nullptr, &guid, i, &entry); ++i) {
      alignas(SP_DEVICE_INTERFACE_DETAIL_DATA_W) uint8_t path[4096]{};
      auto* detail = reinterpret_cast<SP_DEVICE_INTERFACE_DETAIL_DATA_W*>(path);
      detail->cbSize = sizeof(*detail);
      if (!SetupDiGetDeviceInterfaceDetailW(devices, &entry, detail, sizeof(path), nullptr, nullptr)) continue;
      // Check the interface path before opening even a metadata handle.
      std::wstring id(detail->DevicePath);
      for (auto& c : id) if (c >= L'A' && c <= L'Z') c += L'a' - L'A';
      wchar_t expected[32]{};
      swprintf_s(expected, L"vid_231d&pid_%04x", static_cast<unsigned>(pid));
      if (id.find(expected) == std::wstring::npos) continue;
      HANDLE h = CreateFileW(detail->DevicePath, 0, FILE_SHARE_READ | FILE_SHARE_WRITE, nullptr,
                             OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
      if (h == INVALID_HANDLE_VALUE) continue;
      HIDD_ATTRIBUTES attr{};
      attr.Size = sizeof(attr);
      PHIDP_PREPARSED_DATA data = nullptr;
      HIDP_CAPS caps{};
      bool candidate = false;
      if (HidD_GetAttributes(h, &attr) && attr.VendorID == vendor && attr.ProductID == pid &&
          HidD_GetPreparsedData(h, &data)) {
        candidate = HidP_GetCaps(data, &caps) == HIDP_STATUS_SUCCESS && caps.FeatureReportByteLength >= 129;
        HidD_FreePreparsedData(data);
      }
      if (!candidate) { CloseHandle(h); continue; }
      if (handle != INVALID_HANDLE_VALUE) { CloseHandle(h); result = AMBIGUOUS; break; }
      handle = h;
      version = attr.VersionNumber;
      result = OK;
    }
    SetupDiDestroyDeviceInfoList(devices);
    return result;
  }

  bool read(unsigned index) const {
    std::array<WCHAR, 128> value{};
    if (!HidD_GetIndexedString(handle, index, value.data(), sizeof(value))) return false;
    size_t n = 0;
    while (n < value.size() && value[n]) ++n;
    if (!n || n >= value.size()) return false;
    emit(index, reinterpret_cast<const uint8_t*>(value.data()), n * sizeof(WCHAR));
    return true;
  }
};
#else
struct Device {
  uint16_t version = 0, language = 0x0409;

#if defined(__linux__)
  int handle = -1;
  ~Device() { if (handle >= 0) close(handle); }

  static unsigned attribute(const std::filesystem::path& name, bool hexadecimal = false) {
    std::ifstream stream(name);
    unsigned result = 0;
    if (hexadecimal) stream >> std::hex;
    return (stream >> result) ? result : 0;
  }

  Result locate(uint16_t pid) {
    unsigned bus = 0, number = 0;
    for (const auto& entry : std::filesystem::directory_iterator("/sys/bus/usb/devices")) {
      const auto& node = entry.path();
      if (attribute(node / "idVendor", true) != vendor || attribute(node / "idProduct", true) != pid) continue;
      if (number) return AMBIGUOUS;
      bus = attribute(node / "busnum");
      number = attribute(node / "devnum");
      if (!bus || bus > 999 || !number || number > 999) return UNAVAILABLE;
    }
    if (!number) return ABSENT;
    char path[64]{};
    std::snprintf(path, sizeof(path), "/dev/bus/usb/%03u/%03u", bus, number);
    // Linux requires write permission for USBDEVFS_CONTROL, including GET_DESCRIPTOR.
    handle = open(path, O_RDWR | O_CLOEXEC | O_NOFOLLOW);
    if (handle < 0) return UNAVAILABLE;
    uint8_t device[18]{};
    if (::read(handle, device, sizeof(device)) != sizeof(device) || device[1] != 1 ||
        word(device + 8) != vendor || word(device + 10) != pid) return UNAVAILABLE;
    version = word(device + 12);
    return OK;
  }

  int request(unsigned index, uint16_t lang, Descriptor& output) const {
    usbdevfs_ctrltransfer get{};
    get.bRequestType = 0x80;
    get.bRequest = 6;
    get.wValue = static_cast<uint16_t>(0x0300 | index);
    get.wIndex = lang;
    get.wLength = 255;
    get.timeout = 300;
    get.data = output.data();
    return ioctl(handle, USBDEVFS_CONTROL, &get);
  }
#elif defined(__APPLE__)
  IOUSBDeviceInterface** handle = nullptr;
  ~Device() { if (handle) (*handle)->Release(handle); }

  Result locate(uint16_t pid) {
    CFMutableDictionaryRef query = IOServiceMatching(kIOUSBDeviceClassName);
    if (!query) return UNAVAILABLE;
    int vid = vendor, product = pid;
    CFNumberRef v = CFNumberCreate(nullptr, kCFNumberIntType, &vid);
    CFNumberRef p = CFNumberCreate(nullptr, kCFNumberIntType, &product);
    CFDictionarySetValue(query, CFSTR(kUSBVendorID), v);
    CFDictionarySetValue(query, CFSTR(kUSBProductID), p);
    CFRelease(v);
    CFRelease(p);
    io_iterator_t list = 0;
    // MACH_PORT_NULL requests the default IOKit port on every supported macOS SDK.
    if (IOServiceGetMatchingServices(MACH_PORT_NULL, query, &list) != KERN_SUCCESS) return UNAVAILABLE;
    io_service_t first = IOIteratorNext(list), other = IOIteratorNext(list);
    IOObjectRelease(list);
    if (!first) return ABSENT;
    if (other) { IOObjectRelease(first); IOObjectRelease(other); return AMBIGUOUS; }
    IOCFPlugInInterface** plugin = nullptr;
    SInt32 score = 0;
    auto result = IOCreatePlugInInterfaceForService(first, kIOUSBDeviceUserClientTypeID,
        kIOCFPlugInInterfaceID, &plugin, &score);
    IOObjectRelease(first);
    if (result != KERN_SUCCESS || !plugin) return UNAVAILABLE;
    auto status = (*plugin)->QueryInterface(plugin, CFUUIDGetUUIDBytes(kIOUSBDeviceInterfaceID),
                                            reinterpret_cast<LPVOID*>(&handle));
    (*plugin)->Release(plugin);
    UInt16 foundVendor = 0, foundProduct = 0;
    if (status != S_OK || !handle || (*handle)->GetDeviceVendor(handle, &foundVendor) != kIOReturnSuccess ||
        (*handle)->GetDeviceProduct(handle, &foundProduct) != kIOReturnSuccess ||
        foundVendor != vendor || foundProduct != pid) return UNAVAILABLE;
    (*handle)->GetDeviceReleaseNumber(handle, &version);
    return OK;
  }

  int request(unsigned index, uint16_t lang, Descriptor& output) const {
    IOUSBDevRequest get{};
    get.bmRequestType = 0x80;
    get.bRequest = 6;
    get.wValue = static_cast<UInt16>(0x0300 | index);
    get.wIndex = lang;
    get.wLength = 255;
    get.pData = output.data();
    return (*handle)->DeviceRequest(handle, &get) == kIOReturnSuccess ? static_cast<int>(get.wLenDone) : -1;
  }
#endif

  Result find(uint16_t pid) {
    const auto result = locate(pid);
    if (result != OK) return result;
    Descriptor languages{};
    const int received = request(0, 0, languages);
    if (sizeOfString(languages, received)) language = word(&languages[2]);
    return OK;
  }
  bool read(unsigned index) const {
    Descriptor d{};
    const int received = request(index, language, d);
    const size_t size = sizeOfString(d, received);
    if (size) emit(index, &d[2], size);
    return size != 0;
  }
};
#endif

static bool productId(const char* value, uint16_t& id) {
  if (std::strlen(value) != 4) return false;
  unsigned pid = 0;
  for (int n = 0; n < 4; ++n) {
    const char c = value[n];
    if (c >= '0' && c <= '9') pid = pid * 16 + (c - '0');
    else if (c >= 'a' && c <= 'f') pid = pid * 16 + (c - 'a' + 10);
    else return false;
  }
  if (pid < 0x100 || pid > 0x41ff || (pid >= 0x911 && pid <= 0x916)) return false;
  id = static_cast<uint16_t>(pid);
  return true;
}

int main(int argc, char** argv) {
  uint16_t pid = 0;
  if (argc == 2 && !std::strcmp(argv[1], "--check")) {
    Descriptor test{6, 3, 'X', 0, 'T', 0};
    if (!productId("0200", pid) || pid != 0x200 || productId("0916", pid) || productId("020/", pid) ||
        sizeOfString(test, 4) || sizeOfString(test, 6) != 4 || word(&test[2]) != 'X') return 1;
    emit(12, &test[2], 4);
    return OK;
  }
  if (argc != 3 || !productId(argv[1], pid)) return BAD_ARGUMENT;
  const bool labels = !std::strcmp(argv[2], "labels");
  if (!labels && std::strcmp(argv[2], "info")) return BAD_ARGUMENT;
  try {
    Device device;
    const Result result = device.find(pid);
    if (result != OK) return result;
    std::printf("version %04x\n", static_cast<unsigned>(device.version));
    bool found = false;
    if (labels) {
      for (unsigned n = 100; n < 200; ++n) found |= device.read(n);
    } else {
      for (unsigned n : {7U, 8U, 10U, 12U, 13U, 14U, 15U, 19U, 20U, 21U, 22U, 23U, 24U, 25U, 26U, 27U}) found |= device.read(n);
    }
    return found ? OK : NO_STRINGS;
  } catch (...) { return UNAVAILABLE; }
}
