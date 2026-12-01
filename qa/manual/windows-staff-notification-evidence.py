import argparse
import json
import os
import re
import sqlite3
import time
import uuid
from pathlib import Path
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree


WINDOWS_EPOCH = 11644473600
CHAT_TITLE = 'New message from Staff QA'
FEEDBACK_TITLE = 'Football Science'
FEEDBACK_BODY = 'New player feedback is available.'


def toast_xml(payload):
    try:
        if isinstance(payload, bytes) and payload.startswith((b'<\x00', b'\xff\xfe')):
            payload = payload.decode('utf-16-le').strip('\x00\ufeff')
        elif isinstance(payload, bytes) and payload.startswith((b'\x00<', b'\xfe\xff')):
            payload = payload.decode('utf-16-be').strip('\x00\ufeff')
        toast = ElementTree.fromstring(payload)
    except (TypeError, UnicodeDecodeError, ElementTree.ParseError):
        return None
    return toast if toast.tag.rsplit('}', 1)[-1] == 'toast' else None


def read_evidence(database, earliest, marker, origin, feedback_id):
    # Open the real per-user database, including its live WAL, in read-only mode.
    with sqlite3.connect(f'{database.as_uri()}?mode=ro', uri=True, timeout=0.2) as connection:
        rows = connection.execute('''
            SELECT n.Id, n.ArrivalTime, n.Payload, n.Tag, h.PrimaryId
            FROM Notification AS n
            JOIN NotificationHandler AS h ON h.RecordId = n.HandlerId
            WHERE n.Type = 'toast' AND n.ArrivalTime >= ?
            ORDER BY n.ArrivalTime DESC
        ''', (earliest,)).fetchall()

    origin_host = urlsplit(origin).netloc
    origin_pattern = re.compile(rf'(?<![\w.]){re.escape(origin_host)}(?![\w.])')
    feedback_pattern = re.compile(rf'(?<![0-9a-f]){re.escape(feedback_id)}(?![0-9a-f-])', re.I)
    chats = []
    feedback = []
    matching_title_count = 0
    matching_origin_count = 0
    for record_id, arrival, payload, tag, app_id in rows:
        toast = toast_xml(payload)
        if toast is None:
            continue
        text = {''.join(node.itertext()) for node in toast.iter() if node.tag.rsplit('}', 1)[-1] == 'text'}
        launch = unquote(toast.get('launch', ''))
        same_origin = bool(origin_pattern.search(launch)) or origin_host in text
        matching_title_count += bool({CHAT_TITLE, FEEDBACK_TITLE} & text)
        matching_origin_count += same_origin
        if {CHAT_TITLE, f'Synthetic Desktop push check {marker}'} <= text:
            chats.append((record_id, arrival, app_id, same_origin))
        if {FEEDBACK_TITLE, FEEDBACK_BODY} <= text:
            exact_tag = (
                tag in {feedback_id, f'footballscience-staff-feedback-{feedback_id}'}
                or bool(feedback_pattern.search(launch))
            )
            if exact_tag or same_origin:
                feedback.append((record_id, arrival, app_id, exact_tag))

    for chat_id, chat_arrival, chat_app, chat_origin in chats:
        for feedback_record, feedback_arrival, feedback_app, exact_tag in feedback:
            if chat_id == feedback_record or chat_app != feedback_app:
                continue
            if exact_tag or (chat_origin and abs(chat_arrival - feedback_arrival) <= 30 * 10_000_000):
                return {
                    'chat': True,
                    'idpFeedback': True,
                    'idpCorrelation': 'push-tag' if exact_tag else 'shared-test-origin-and-handler',
                    'source': 'Windows Notification Center database',
                }
    return {
        'chat': bool(chats), 'idpFeedback': any(row[3] for row in feedback), 'source': 'Windows Notification Center database',
        'recentToastCount': len(rows), 'matchingTitleCount': matching_title_count, 'matchingFixtureOriginCount': matching_origin_count,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('marker')
    parser.add_argument('origin')
    parser.add_argument('feedback_id', type=uuid.UUID)
    parser.add_argument('--not-before-ms', type=int)
    parser.add_argument('--snapshot', action='store_true')
    parser.add_argument('--local-title')
    args = parser.parse_args()
    origin = urlsplit(args.origin)
    if not re.fullmatch(r'[a-zA-Z0-9-]{1,64}', args.marker) or origin.scheme != 'http' or origin.hostname != '127.0.0.1' or not origin.port or origin.username or origin.path not in {'', '/'} or origin.query or origin.fragment:
        parser.error('expected a unique test marker and a loopback HTTP origin')

    database = Path(os.environ['LOCALAPPDATA']) / 'Microsoft' / 'Windows' / 'Notifications' / 'wpndatabase.db'
    earliest_seconds = args.not_before_ms / 1000 if args.not_before_ms else time.time() - 90
    earliest = int((earliest_seconds + WINDOWS_EPOCH) * 10_000_000)
    if args.local_title:
        if args.local_title != f'Staff QA local {args.marker}':
            parser.error('expected the synthetic local control title')
        found = set()
        touched = False
        deadline = time.monotonic() + 8
        while time.monotonic() < deadline and len(found) < 3:
            try:
                with sqlite3.connect(f'{database.as_uri()}?mode=ro', uri=True, timeout=0.2) as con:
                    for (payload,) in con.execute("SELECT Payload FROM Notification WHERE Type = 'toast' AND ArrivalTime >= ?", (earliest,)):
                        toast = toast_xml(payload)
                        if toast is None:
                            continue
                        text = {''.join(node.itertext()) for node in toast.iter() if node.tag.rsplit('}', 1)[-1] == 'text'}
                        for suffix in ('worker', 'document', 'staff-options'):
                            if f'{args.local_title} {suffix}' in text:
                                found.add(suffix)
                touched = True
            except sqlite3.Error:
                pass
            time.sleep(0.4)
        print(json.dumps({'workerToast': 'worker' in found, 'documentToast': 'document' in found, 'staffOptionsToast': 'staff-options' in found, 'databaseRead': touched}))
        return 0
    if args.snapshot:
        try:
            print(json.dumps(read_evidence(database, earliest, args.marker, args.origin, str(args.feedback_id))))
        except sqlite3.Error:
            print(json.dumps({'error': 'notification-database-unavailable'}))
            return 1
        return 0
    deadline = time.monotonic() + 65
    result = {'chat': False, 'idpFeedback': False, 'error': 'notification-database-unavailable'}
    while time.monotonic() < deadline:
        try:
            result = read_evidence(database, earliest, args.marker, args.origin, str(args.feedback_id))
        except sqlite3.Error:
            time.sleep(0.5)
            continue
        if result.get('idpCorrelation'):
            print(json.dumps(result))
            return 0
        time.sleep(0.5)
    print(json.dumps(result))
    return 1


if __name__ == '__main__':
    raise SystemExit(main())
