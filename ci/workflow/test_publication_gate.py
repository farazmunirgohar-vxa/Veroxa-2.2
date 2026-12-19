import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import unittest

MODULE = Path(__file__).resolve().parents[2] / 'scripts/verify-publication.py'
spec = importlib.util.spec_from_file_location('publication_gate', MODULE)
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


class PublicationGateTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        self.root = self.base / 'source'
        self.root.mkdir()
        (self.root / '.gitignore').write_text('/dist/\n')
        (self.root / 'source.js').write_text('export const value = 1;\n')
        self.git('init', '-q')
        self.git('add', '.')
        self.git('-c', 'user.name=Gate fixture', '-c', 'user.email=gate@local.invalid', 'commit', '-qm', 'Fixture')
        (self.root / 'dist').mkdir()
        (self.root / 'dist/app.js').write_text('fixture built bytes\n')
        (self.root / 'dist/asset').mkdir()
        (self.root / 'dist/asset/data.json').write_text('{}\n')
        self.manifest = self.base / 'receipt.json'
        self.manifest.write_text(json.dumps(gate.capture(self.root)))
        self.archive = self.base / 'release.tar.gz'
        self.make_archive()

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True, capture_output=True)

    def make_archive(self, omit=None, extra=None):
        with tarfile.open(self.archive, 'w:gz') as tar:
            for p in sorted((self.root / 'dist').rglob('*')):
                if p.is_file() and str(p.relative_to(self.root)) != omit:
                    tar.add(p, arcname=str(p.relative_to(self.root)), recursive=False)
            if extra:
                name, data, kind, mode = extra
                info = tarfile.TarInfo(name)
                info.type = kind
                info.mode = mode
                info.size = len(data) if kind == tarfile.REGTYPE else 0
                info.linkname = 'dist/app.js' if kind in (tarfile.SYMTYPE, tarfile.LNKTYPE) else ''
                tar.addfile(info, io.BytesIO(data) if kind == tarfile.REGTYPE else None)

    def verify(self):
        return gate.main(['verify', '--root', str(self.root), '--manifest', str(self.manifest), '--archive', str(self.archive)])

    def test_valid_frozen_source_build_and_archive(self):
        self.assertEqual(self.verify(), 0)

    def test_dirty_source_is_blocked(self):
        (self.root / 'source.js').write_text('changed')
        with self.assertRaises(gate.GateError): self.verify()

    def test_assume_unchanged_cannot_hide_uncommitted_source(self):
        self.git('update-index', '--assume-unchanged', 'source.js')
        (self.root / 'source.js').write_text('hidden change')
        with self.assertRaises(gate.GateError): gate.capture(self.root)

    def test_disabled_filemode_check_cannot_hide_changed_mode(self):
        self.git('config', 'core.filemode', 'false')
        (self.root / 'source.js').chmod(0o755)
        with self.assertRaises(gate.GateError): gate.capture(self.root)

    def test_untracked_source_is_blocked(self):
        (self.root / 'new.js').write_text('new')
        with self.assertRaises(gate.GateError): self.verify()

    def test_new_commit_invalidates_old_receipt(self):
        (self.root / 'source.js').write_text('new')
        self.git('add', '.')
        self.git('-c', 'user.name=Gate fixture', '-c', 'user.email=gate@local.invalid', 'commit', '-qm', 'New')
        with self.assertRaises(gate.GateError): self.verify()

    def test_build_changes_missing_and_extra_files_block(self):
        for action in ['change', 'missing', 'extra']:
            with self.subTest(action=action):
                p = self.root / 'dist/app.js'
                original = p.read_bytes()
                if action == 'change': p.write_text('different bytes')
                elif action == 'missing': p.unlink()
                else: (self.root / 'dist/extra.js').write_text('extra')
                with self.assertRaises(gate.GateError): self.verify()
                p.write_bytes(original)
                (self.root / 'dist/extra.js').unlink(missing_ok=True)

    def test_empty_build_blocks_snapshot(self):
        shutil.rmtree(self.root / 'dist')
        (self.root / 'dist').mkdir()
        with self.assertRaises(gate.GateError): gate.capture(self.root)

    def test_archive_missing_file_blocks(self):
        self.make_archive(omit='dist/app.js')
        with self.assertRaises(gate.GateError): self.verify()

    def test_archive_extra_duplicate_unsafe_links_and_special_files_block(self):
        for name, kind in [('dist/extra.js', tarfile.REGTYPE), ('dist/app.js', tarfile.REGTYPE),
                           ('../outside', tarfile.REGTYPE), ('/absolute', tarfile.REGTYPE),
                           ('dist/link', tarfile.SYMTYPE), ('dist/link', tarfile.LNKTYPE),
                           ('dist/fifo', tarfile.FIFOTYPE), ('dist//bad', tarfile.REGTYPE)]:
            with self.subTest(name=name, kind=kind):
                self.make_archive(extra=(name, b'data', kind, 0o644))
                with self.assertRaises(gate.GateError): self.verify()

    def test_archive_changed_content_or_mode_blocks(self):
        for data, mode in [(b'x' * len(b'fixture built bytes\n'), 0o644),
                           (b'fixture built bytes\n', 0o755), (b'fixture built bytes\n', 0o4644)]:
            with self.subTest(data=data, mode=mode):
                self.make_archive(omit='dist/app.js', extra=('dist/app.js', data, tarfile.REGTYPE, mode))
                with self.assertRaises(gate.GateError): self.verify()

    def test_empty_archive_blocks(self):
        with tarfile.open(self.archive, 'w:gz'): pass
        with self.assertRaises(gate.GateError): self.verify()

    def test_symlink_source_and_build_block(self):
        (self.root / 'dist/link').symlink_to(self.root / 'source.js')
        with self.assertRaises(gate.GateError): gate.capture(self.root)
        (self.root / 'dist/link').unlink()
        (self.root / 'linked.js').symlink_to('source.js')
        self.git('add', '.')
        self.git('-c', 'user.name=Gate fixture', '-c', 'user.email=gate@local.invalid', 'commit', '-qm', 'Link fixture')
        with self.assertRaises(gate.GateError): gate.capture(self.root)

    def test_source_executable_mode_change_blocks(self):
        (self.root / 'source.js').chmod(0o755)
        with self.assertRaises(gate.GateError): self.verify()

    def test_manifest_empty_duplicate_or_bad_schema_blocks(self):
        original = self.manifest.read_text()
        for data in ['{}', '[]', '{"schema":"one","schema":"two"}', original.replace(gate.SCHEMA, 'wrong')]:
            with self.subTest(data=data[:40]):
                self.manifest.write_text(data)
                with self.assertRaises(gate.GateError): self.verify()

    def test_manifest_missing_or_duplicate_path_blocks(self):
        original = json.loads(self.manifest.read_text())
        for group in ['source', 'build']:
            for mutation in ['missing', 'duplicate']:
                data = json.loads(json.dumps(original))
                if mutation == 'missing': data[group].pop()
                else: data[group].append(data[group][0])
                self.manifest.write_text(json.dumps(data))
                with self.assertRaises(gate.GateError): self.verify()

    def test_snapshot_refuses_overwrite_and_receipt_in_source(self):
        with self.assertRaises(FileExistsError):
            gate.main(['snapshot', '--root', str(self.root), '--manifest', str(self.manifest)])
        with self.assertRaises(gate.GateError):
            gate.main(['snapshot', '--root', str(self.root), '--manifest', str(self.root / 'receipt.json')])

    def test_cli_failure_is_nonzero_and_never_says_verified(self):
        self.make_archive(omit='dist/app.js')
        result = subprocess.run(['python3', '-B', str(MODULE), 'verify', '--root', str(self.root),
                                 '--manifest', str(self.manifest), '--archive', str(self.archive)],
                                capture_output=True, text=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn('VERIFIED', result.stdout)
        self.assertIn('BLOCKED', result.stderr)

    def test_nested_site_root_is_bound_separately(self):
        nested = self.root / 'sites/demo'
        nested.mkdir(parents=True)
        (nested / 'entry.js').write_text('entry')
        (nested / '.gitignore').write_text('/dist/\n')
        self.git('add', '.')
        self.git('-c', 'user.name=Gate fixture', '-c', 'user.email=gate@local.invalid', 'commit', '-qm', 'Nested fixture')
        (nested / 'dist').mkdir()
        (nested / 'dist/index.js').write_text('build')
        receipt = gate.capture(nested)
        self.assertEqual(receipt['source_root'], 'sites/demo')
        self.assertEqual([row['path'] for row in receipt['source']], ['.gitignore', 'entry.js'])


if __name__ == '__main__':
    unittest.main()
