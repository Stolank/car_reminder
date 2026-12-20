import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import reminder_storage as storage


class StorageTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = os.path.join(self.directory.name, "reminders.json")

    def test_packaged_data_uses_user_directory(self):
        with patch.object(sys, "frozen", True, create=True), patch.dict(
            os.environ, {"LOCALAPPDATA": self.directory.name}
        ):
            target = Path(storage.reminder_data_path())
        self.assertEqual(target, Path(self.directory.name) / "CarReminder" / "reminders.json")
        storage.save_reminders(target, [])
        self.assertEqual(storage.load_reminders(target), [])

    def test_shortcut_reopens_packaged_data_without_changing_source_default(self):
        with patch.dict(os.environ, {"LOCALAPPDATA": self.directory.name}):
            with patch.object(sys, "frozen", True, create=True):
                target = storage.reminder_data_path()
            items = [{"kind": "ТО", "due_date": "25.02.2027", "note": ""}]
            storage.save_reminders(target, items)
            self.assertEqual(storage.load_reminders(storage.reminder_data_path(user_profile=True)), items)
            self.assertEqual(Path(storage.reminder_data_path()), Path(storage.__file__).with_name("reminders.json"))

    def test_round_trip_russian_and_missing_file(self):
        self.assertEqual(storage.load_reminders(self.path), [])
        items = [{"kind": "Техосмотр", "due_date": "22.10.2026", "note": "Документы"}]
        storage.save_reminders(self.path, items)
        self.assertEqual(storage.load_reminders(self.path), items)
        self.assertIn("Техосмотр", Path(self.path).read_text(encoding="utf-8"))

    def test_failed_replace_preserves_original_and_cleans_temp(self):
        storage.save_reminders(self.path, [])
        before = Path(self.path).read_bytes()
        with patch.object(storage.os, "replace", side_effect=PermissionError):
            with self.assertRaises(OSError):
                storage.save_reminders(self.path, [{"kind": "Changed"}])
        self.assertEqual(Path(self.path).read_bytes(), before)
        self.assertEqual(os.listdir(self.directory.name), ["reminders.json"])

    def test_invalid_file_is_not_silently_treated_as_empty(self):
        for value in (None, {}, [None], [{"kind": "Missing date"}]):
            Path(self.path).write_text(json.dumps(value), encoding="utf-8")
            with self.assertRaises(ValueError):
                storage.load_reminders(self.path)

    def test_daily_backup_preserves_first_state_and_works_after_deletion(self):
        from datetime import date
        one = [{"kind": "ТО", "due_date": "19.12.2026", "note": ""}]
        two = one + [{"kind": "Масло", "due_date": "20.12.2026", "note": ""}]
        folder = Path(storage.backup_folder(self.path))
        storage.save_reminders(self.path, one)
        storage.backup_before_change(self.path, one, date(2026, 12, 12))
        self.assertFalse(folder.exists())
        storage.backup_before_change(self.path, two, date(2026, 12, 12))
        storage.save_reminders(self.path, two)
        storage.backup_before_change(self.path, [], date(2026, 12, 12))
        storage.backup_before_change(self.path, [], date(2026, 12, 13))
        storage.save_reminders(self.path, [])
        self.assertEqual([storage.read_backup(f) for f in sorted(folder.glob("*.json"))], [one, two])

    def test_backup_format_round_trip(self):
        path = Path(self.directory.name) / "backup.json"
        items = [{"kind": "Техосмотр", "due_date": "22.10.2026", "note": "Документы"}]
        storage.write_backup(path, items)
        self.assertEqual(json.loads(path.read_text(encoding="utf-8")), {
            "format": "car-reminder-desktop", "version": 1, "reminders": items,
        })
        self.assertEqual(storage.read_backup(path), items)
