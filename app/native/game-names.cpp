// Return executable basenames in the current Windows session. No user-supplied
// filters, command lines, paths or IDs cross this interface. The Electron main
// process matches rules locally and returns only the requested matches.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <wtsapi32.h>
#include <string>

int main(int argc, char**) {
  if (argc != 1) return 1;
  const DWORD self = GetCurrentProcessId();
  DWORD session = 0;
  if (!ProcessIdToSessionId(self, &session)) return 2;

  WTS_PROCESS_INFOW* processes = nullptr;
  DWORD count = 0;
  if (!WTSEnumerateProcessesW(WTS_CURRENT_SERVER_HANDLE, 0, 1, &processes, &count)) return 3;
  std::wstring names;
  bool complete = false;
  for (DWORD i = 0; i < count; ++i) {
    const auto& entry = processes[i];
    if (entry.SessionId != session || !entry.pProcessName || !*entry.pProcessName) continue;
    if (entry.ProcessId == self) complete = true;
    names.append(entry.pProcessName);
    names.push_back(L'\0');
  }
  WTSFreeMemory(processes);
  // An incomplete result must never look like a game has just closed.
  if (!complete || names.size() >= 2 * 1024 * 1024) return 4;
  names.push_back(L'\0');
  const DWORD bytes = static_cast<DWORD>(names.size() * sizeof(wchar_t));
  DWORD sent = 0;
  return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), names.data(), bytes, &sent, nullptr) && sent == bytes ? 0 : 5;
}
