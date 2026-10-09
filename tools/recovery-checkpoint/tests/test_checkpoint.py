import importlib.util
import json
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import unittest
import warnings
import zipfile

SCRIPT = Path(__file__).resolve().parents[1] / 'tools/checkpoint.py'
spec = importlib.util.spec_from_file_location('checkpoint', SCRIPT)
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)


class CheckpointTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.source = self.root / 'source'
        (self.source / 'nested').mkdir(parents=True)
        (self.source / 'one.txt').write_bytes(b'first\n')
        (self.source / 'nested/two.bin').write_bytes(bytes(range(256)))
        self.names = ['one.txt', 'nested/two.bin']
        self.archive = self.root / 'checkpoint.zip'
        c.snapshot(self.source, self.names, self.archive)

    def write_archive(self, entries):
        target = self.root / 'modified.zip'
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            with zipfile.ZipFile(target, 'w') as archive:
                for name, data in entries:
                    entry = zipfile.ZipInfo(name)
                    entry.external_attr = (stat.S_IFREG | 0o644) << 16
                    archive.writestr(entry, data)
        return target

    def test_exact_deterministic_snapshot_and_clean_restore(self):
        second = self.root / 'same.zip'
        c.snapshot(self.source, list(reversed(self.names)), second)
        self.assertEqual(self.archive.read_bytes(), second.read_bytes())
        destination = self.root / 'restored'
        c.restore(self.archive, destination)
        c.verify_directory(destination)
        for name in self.names:
            self.assertEqual((self.source / name).read_bytes(), (destination / name).read_bytes())

    def test_changed_missing_extra_files_fail(self):
        for mutation in ('changed', 'missing', 'extra'):
            with self.subTest(mutation=mutation):
                destination = self.root / mutation
                c.restore(self.archive, destination)
                if mutation == 'changed':
                    (destination / 'one.txt').write_bytes(b'changed')
                elif mutation == 'missing':
                    (destination / 'one.txt').unlink()
                else:
                    (destination / 'extra').write_bytes(b'extra')
                with self.assertRaises(ValueError):
                    c.verify_directory(destination)

    def test_never_overwrites_existing_checkpoint_or_destination(self):
        original = self.archive.read_bytes()
        with self.assertRaises(FileExistsError):
            c.snapshot(self.source, self.names, self.archive)
        with self.assertRaises(ValueError):
            c.restore(self.archive, self.source)
        self.assertEqual(original, self.archive.read_bytes())

    def test_invalid_paths_fail_before_restore_directory_is_created(self):
        for name in ('../outside', '/absolute', 'a/../outside', 'a\\outside', './file', 'a//b'):
            with self.subTest(path=name):
                bad = self.write_archive([(name, b'invalid')])
                destination = self.root / 'not-created'
                with self.assertRaises(ValueError):
                    c.restore(bad, destination)
                self.assertFalse(destination.exists())

    def test_symlink_input_and_restored_symlink_are_rejected(self):
        (self.source / 'link').symlink_to(self.source / 'one.txt')
        with self.assertRaises(ValueError):
            c.snapshot(self.source, ['link'], self.root / 'link.zip')
        destination = self.root / 'restored'
        c.restore(self.archive, destination)
        (destination / 'one.txt').unlink()
        (destination / 'one.txt').symlink_to(self.source / 'one.txt')
        with self.assertRaises(ValueError):
            c.verify_directory(destination)

    def test_modified_missing_extra_duplicate_archive_members_fail(self):
        original = c.verify_archive(self.archive)
        for mutation in ('changed', 'missing', 'extra', 'duplicate', 'manifest'):
            with self.subTest(mutation=mutation):
                entries = list(original.items())
                if mutation == 'changed':
                    entries = [(k, b'changed' if k == 'one.txt' else v) for k, v in entries]
                elif mutation == 'missing':
                    entries = [(k, v) for k, v in entries if k != 'one.txt']
                elif mutation == 'extra':
                    entries.append(('extra', b'extra'))
                elif mutation == 'duplicate':
                    entries.append(('one.txt', original['one.txt']))
                else:
                    entries = [(k, b'{}' if k == c.MANIFEST else v) for k, v in entries]
                with self.assertRaises(ValueError):
                    c.verify_archive(self.write_archive(entries))

    def test_explicit_nonempty_unique_source_files_required(self):
        for names in ([], ['one.txt', 'one.txt'], ['missing'], [c.MANIFEST], ['../outside']):
            with self.subTest(names=names):
                with self.assertRaises(ValueError):
                    c.snapshot(self.source, names, self.root / 'invalid.zip')
        self.assertFalse((self.root / 'invalid.zip').exists())

    def test_status_cannot_promote_local_bytes_to_publication(self):
        status = c.status(self.archive)
        self.assertEqual(status['publication_state'], 'UNPUBLISHED')
        self.assertEqual(status['remote_authenticity'], 'NOT_ESTABLISHED')
        self.assertFalse(status['dependent_work_allowed'])
        result = subprocess.run([sys.executable, '-B', str(SCRIPT), 'status', str(self.archive)],
                                check=True, capture_output=True, text=True)
        self.assertEqual(json.loads(result.stdout), status)
        denied = subprocess.run([sys.executable, '-B', str(SCRIPT), 'status', str(self.archive),
                                 '--published', 'true'], capture_output=True)
        self.assertNotEqual(denied.returncode, 0)


if __name__ == '__main__':
    unittest.main()
