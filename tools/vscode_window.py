"""Bring the VS Code window receiving a local Windows preview jump forward."""
from __future__ import annotations

import ctypes as ct
from ctypes import wintypes as w
import os
import time
from collections.abc import Callable


_user = ct.WinDLL("user32")
_kernel = ct.WinDLL("kernel32")
_enum_callback = ct.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
_user.EnumWindows.argtypes = [_enum_callback, w.LPARAM]
_user.GetForegroundWindow.restype = w.HWND
_user.GetWindowThreadProcessId.argtypes = [w.HWND, ct.POINTER(w.DWORD)]
_user.GetWindowTextW.argtypes = [w.HWND, w.LPWSTR, ct.c_int]
_user.GetClassNameW.argtypes = [w.HWND, w.LPWSTR, ct.c_int]
_user.IsWindowVisible.argtypes = [w.HWND]
_user.IsIconic.argtypes = [w.HWND]
_user.ShowWindowAsync.argtypes = [w.HWND, ct.c_int]
_user.SetForegroundWindow.argtypes = [w.HWND]
_user.BringWindowToTop.argtypes = [w.HWND]
_user.AttachThreadInput.argtypes = [w.DWORD, w.DWORD, w.BOOL]
_kernel.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
_kernel.OpenProcess.restype = w.HANDLE
_kernel.QueryFullProcessImageNameW.argtypes = [w.HANDLE, w.DWORD, w.LPWSTR, ct.POINTER(w.DWORD)]
_kernel.CloseHandle.argtypes = [w.HANDLE]


def _is_code(pid: int) -> bool:
    process = _kernel.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
    if not process:
        return False
    try:
        path = ct.create_unicode_buffer(1024)
        size = w.DWORD(len(path))
        return bool(_kernel.QueryFullProcessImageNameW(process, 0, path, ct.byref(size))
                    and os.path.basename(path.value).casefold() == "code.exe")
    finally:
        _kernel.CloseHandle(process)


def _windows() -> dict[int, str]:
    windows = {}
    processes = {}
    buf = ct.create_unicode_buffer(1024)

    @_enum_callback
    def visit(hwnd, _):
        if not _user.IsWindowVisible(hwnd):
            return True
        if not _user.GetClassNameW(hwnd, buf, len(buf)) or buf.value != "Chrome_WidgetWin_1":
            return True
        pid = w.DWORD()
        _user.GetWindowThreadProcessId(hwnd, ct.byref(pid))
        if pid.value not in processes:
            processes[pid.value] = _is_code(pid.value)
        if processes[pid.value] and _user.GetWindowTextW(hwnd, buf, len(buf)):
            windows[hwnd] = buf.value
        return True

    _user.EnumWindows(visit, 0)
    return windows


def _activate(hwnd: int) -> None:
    if _user.IsIconic(hwnd):
        _user.ShowWindowAsync(hwnd, 9)  # SW_RESTORE preserves a previously maximized window.
    foreground = _user.GetForegroundWindow()
    if foreground == hwnd or _user.SetForegroundWindow(hwnd):
        return

    # The browser received the click, while this request runs on a background
    # thread. Share its input queue only for the activation attempt.
    if not foreground or _user.GetForegroundWindow() != foreground:
        return
    current = _kernel.GetCurrentThreadId()
    owner = _user.GetWindowThreadProcessId(foreground, None)
    if owner and _user.AttachThreadInput(current, owner, True):
        try:
            _user.BringWindowToTop(hwnd)
        finally:
            _user.AttachThreadInput(current, owner, False)


def prepare_focus(filename: str) -> Callable[[], None]:
    foreground = _user.GetForegroundWindow()
    before = _windows()
    prefix = filename.casefold() + " - "

    def focus() -> None:
        # The CLI can exit before Electron updates the active tab's title.
        for attempt in range(16):
            windows = _windows()
            active = _user.GetForegroundWindow()
            if active in windows or (active and active != foreground):
                return
            matches = [h for h, title in windows.items()
                       if title.lstrip("● ").casefold().startswith(prefix)]
            changed = [h for h in matches if windows[h] != before.get(h)]
            if len(changed) == 1:
                return _activate(changed[0])
            if len(windows) == 1:
                return _activate(next(iter(windows)))
            if len(matches) == 1 and attempt >= 3:
                return _activate(matches[0])
            time.sleep(0.05)

    return focus
