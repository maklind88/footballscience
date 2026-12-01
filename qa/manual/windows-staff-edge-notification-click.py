import csv
import json
import re
import subprocess
import sys
import time

from pywinauto import Desktop
from pywinauto.keyboard import send_keys


SHELL_PROCESSES = {'shellexperiencehost.exe', 'shellhost.exe', 'explorer.exe', 'startmenuexperiencehost.exe'}


def process_ids(images):
    snapshot = subprocess.check_output(['tasklist.exe', '/FO', 'CSV', '/NH'], timeout=10).decode(errors='replace')
    return {int(pid) for image, pid, *_ in csv.reader(snapshot.splitlines()) if image.lower() in images}


def matching_notification(desktop, processes, label):
    roots = [window for window in desktop.windows() if window.process_id() in processes]
    pattern = re.compile(re.escape(label))
    matches = []
    for root in roots:
        for item in root.descendants(title_re=f'.*{pattern.pattern}.*'):
            if item.process_id() not in processes or not item.is_visible():
                continue
            name = item.window_text()
            rect = item.rectangle()
            if pattern.search(name) and rect.width() > 0 and rect.height() > 0:
                matches.append((name != label, rect.width() * rect.height(), item))
    return min(matches, key=lambda entry: entry[:2])[2] if matches else None


def main():
    label, = sys.argv[1:]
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
    send_keys('{VK_LWIN down}n{VK_LWIN up}', vk_packet=False)
    deadline = time.monotonic() + 17
    while time.monotonic() < deadline:
        try:
            item = matching_notification(desktop, processes, label)
            if item is not None:
                control = item.element_info.control_type
                item.click_input()
                print(json.dumps({'clicked': True, 'control': control, 'surface': 'Windows Notification Center'}))
                return 0
        except (RuntimeError, OSError):
            pass
        time.sleep(0.4)
    print(json.dumps({'clicked': False, 'surface': 'Windows Notification Center', 'reason': 'synthetic notification not found in Windows shell UI'}))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
