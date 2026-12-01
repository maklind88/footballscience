import csv
import ctypes
from ctypes import wintypes
import json
import re
import subprocess
import sys
import time

from comtypes import COMError
from pywinauto import Desktop
from pywinauto.keyboard import send_keys
from pywinauto.uia_defines import NoPatternInterfaceError


SHELL_PROCESSES = {'shellexperiencehost.exe', 'shellhost.exe', 'explorer.exe', 'startmenuexperiencehost.exe'}
NOTIFICATION_TASKBAR_IDS = {'systemtray.datetimeicon', 'systemtray.notificationcenterbutton', 'datetimeicon', 'notificationcenterbutton', 'clockbutton'}


def process_ids(images):
    snapshot = subprocess.check_output(['tasklist.exe', '/FO', 'CSV', '/NH'], timeout=10).decode(errors='replace')
    return {int(pid) for image, pid, *_ in csv.reader(snapshot.splitlines()) if image.lower() in images}


def matching_notification(desktop, processes, label):
    roots = [window for window in desktop.windows() if window.process_id() in processes]
    pattern = re.compile(re.escape(label))
    matches = []
    for root in roots:
        for item in root.descendants():
            name = item.window_text()
            if not pattern.search(name) or item.process_id() not in processes or not item.is_visible():
                continue
            rect = item.rectangle()
            if rect.width() > 0 and rect.height() > 0:
                matches.append((name != label, rect.width() * rect.height(), item))
    return min(matches, key=lambda entry: entry[:2])[2] if matches else None


def open_notification_center(desktop, processes):
    for taskbar in desktop.windows(class_name='Shell_TrayWnd'):
        if taskbar.process_id() not in processes:
            continue
        for button in taskbar.descendants(control_type='Button'):
            name = button.window_text().strip().lower()
            clock = (button.element_info.automation_id or '').lower() in NOTIFICATION_TASKBAR_IDS
            named_control = re.match(r'^(date and time|time and date|notification center)\b', name)
            if (clock or named_control) and button.is_visible() and button.is_enabled():
                try:
                    button.click_input()
                    return 'Windows taskbar clock or notification bell'
                except (COMError, RuntimeError, OSError):
                    break
    send_keys('{VK_LWIN down}n{VK_LWIN up}', vk_packet=False)
    return 'Windows+N'


def staff_windows(desktop):
    processes = process_ids({'msedge.exe'})
    return [win for win in desktop.windows() if win.process_id() in processes and any(
        name in win.window_text() for name in ('Staff Desktop QA', 'Football Science Staff QA')
    )]


def is_process_elevated(pid):
    kernel = ctypes.windll.kernel32
    advapi = ctypes.windll.advapi32
    kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
    advapi.OpenProcessToken.argtypes = (wintypes.HANDLE, wintypes.DWORD, ctypes.POINTER(wintypes.HANDLE))
    advapi.GetTokenInformation.argtypes = (wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(wintypes.DWORD))
    process = kernel.OpenProcess(0x1000, False, pid)
    if not process:
        return None
    token = wintypes.HANDLE()
    try:
        if not advapi.OpenProcessToken(process, 8, ctypes.byref(token)):
            return None
        elevated = wintypes.DWORD()
        size = wintypes.DWORD()
        if advapi.GetTokenInformation(token, 20, ctypes.byref(elevated), ctypes.sizeof(elevated), ctypes.byref(size)):
            return bool(elevated.value)
        return None
    finally:
        if token:
            kernel.CloseHandle(token)
        kernel.CloseHandle(process)


def edge_click(desktop, label):
    allowed = {'Install Staff QA app', 'Install', 'Desktop notifications', 'Enable on this device', 'Allow', 'Send local notification control'}
    if label not in allowed:
        raise SystemExit('Unrecognized synthetic Edge control.')
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        for window in staff_windows(desktop):
            for control_type in ('Button', 'Hyperlink'):
                for button in window.descendants(title=label, control_type=control_type):
                    if button.is_visible() and button.is_enabled():
                        window.set_focus()
                        try:
                            button.iface_invoke.Invoke()
                            method = 'InvokePattern'
                        except (COMError, NoPatternInterfaceError):
                            button.click_input()
                            method = 'native pointer'
                        print(json.dumps({'clicked': True, 'surface': 'Edge Windows UI Automation', 'method': method}))
                        return 0
        time.sleep(0.25)
    print(json.dumps({'clicked': False, 'label': label, 'staffWindowCount': len(staff_windows(desktop))}))
    return 1


def read_edge_wns_policy(desktop):
    processes = process_ids({'msedge.exe'})
    for window in desktop.windows():
        if window.process_id() not in processes or 'polic' not in window.window_text().lower():
            continue
        for control in window.descendants(title='ForceBuiltInPushMessagingClient'):
            row = control.parent()
            for _ in range(3):
                if row.element_info.control_type in {'DataItem', 'Group'}:
                    values = {item.window_text().strip().lower() for item in row.descendants()}
                    if values.intersection({'true', 'false'}):
                        return {'observed': True, 'value': 'true' in values and 'false' not in values, 'ok': 'ok' in values}
                row = row.parent()
            return {'observed': True, 'value': None}
    return {'observed': False}


def main():
    label, *extra = sys.argv[1:]
    if label == '--edge-click':
        return edge_click(Desktop(backend='uia'), extra[0])
    if label == '--read-edge-wns-policy':
        print(json.dumps(read_edge_wns_policy(Desktop(backend='uia'))))
        return 0
    if label == '--notification-state':
        state = ctypes.c_int()
        hr = ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(state))
        windows = staff_windows(Desktop(backend='uia'))
        window_pids = {window.process_id() for window in windows}
        elevated = [is_process_elevated(pid) for pid in window_pids]
        print(json.dumps({'shellQueryResult': hr, 'shellNotificationState': state.value, 'staffEdgeBrowserElevated': elevated}))
        return 0
    if label == '--edge-regular-state':
        desktop = Desktop(backend='uia')
        staff_handles = {window.handle for window in staff_windows(desktop)}
        edge_pids = process_ids({'msedge.exe'})
        regular_handles = [window.handle for window in desktop.windows() if window.process_id() in edge_pids and window.handle not in staff_handles and window.window_text()]
        print(json.dumps({'regularWindows': len(regular_handles), 'staffWindows': len(staff_handles), 'edgeProcesses': len(edge_pids)}))
        return 0
    if label == '--dismiss-staff-dialog':
        windows = staff_windows(Desktop(backend='uia'))
        if len(windows) != 1:
            raise SystemExit('A single synthetic Staff window is required.')
        windows[0].set_focus()
        send_keys('{ESC}')
        print(json.dumps({'sent': True}))
        return 0
    if label == '--close-staff':
        desktop = Desktop(backend='uia')
        windows = staff_windows(desktop)
        for window in windows:
            ctypes.windll.user32.PostMessageW(window.handle, 0x0010, 0, 0)
        deadline = time.monotonic() + 7
        while staff_windows(desktop) and time.monotonic() < deadline:
            time.sleep(0.25)
        count = len(staff_windows(desktop))
        print(json.dumps({'closed': len(windows), 'staffWindowCount': count, 'source': 'Windows UI Automation'}))
        return 0 if count == 0 else 1
    if label == '--confirm-install':
        processes = process_ids({'msedge.exe'})
        desktop = Desktop(backend='uia')
        deadline = time.monotonic() + 12
        while time.monotonic() < deadline:
            for window in desktop.windows():
                if window.process_id() not in processes:
                    continue
                for button in window.descendants(title='Install', control_type='Button'):
                    if button.is_visible() and button.is_enabled():
                        button.click_input()
                        print(json.dumps({'clicked': True, 'surface': 'Edge native PWA installation prompt'}))
                        return 0
            time.sleep(0.35)
        print(json.dumps({'clicked': False, 'reason': 'native Edge PWA installation confirmation not accessible'}))
        return 1
    if label != 'New player feedback is available.' and not re.fullmatch(r'Synthetic Desktop push check [a-f0-9-]{12}', label):
        raise SystemExit('Unrecognized synthetic notification label.')
    processes = process_ids(SHELL_PROCESSES)
    if not processes:
        raise SystemExit('Windows notification shell not found.')
    desktop = Desktop(backend='uia')
    opening_action = open_notification_center(desktop, processes)
    deadline = time.monotonic() + 17
    while time.monotonic() < deadline:
        try:
            item = matching_notification(desktop, processes, label)
            if item is not None:
                control = item.element_info.control_type
                item.click_input()
                print(json.dumps({'clicked': True, 'control': control, 'surface': 'Windows Notification Center', 'openingAction': opening_action}))
                return 0
        except (RuntimeError, OSError):
            pass
        time.sleep(0.4)
    roots = [window for window in desktop.windows() if window.process_id() in processes]
    notification_ui = []
    for root in roots:
        name = root.window_text()
        if 'notification' in name.lower() or 'action center' in name.lower():
            notification_ui.append(name)
    send_keys('{ESC}')
    print(json.dumps({
        'clicked': False,
        'surface': 'Windows Notification Center',
        'openingAction': opening_action,
        'visibleNotificationWindows': notification_ui,
        'reason': 'synthetic notification not found in Windows shell UI',
    }))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
