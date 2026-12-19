"""Pure synthetic codec regressions; no prepared runtime, migration or extraction."""
import copy
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[2] / 'scripts/team-package-seal.py'
SPEC = importlib.util.spec_from_file_location('team_package_seal', SOURCE)
seal = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(seal)


class SealTests(unittest.TestCase):
    def setUp(self):
        # Test data only. No runner prepare/compile/schema/listener is invoked.
        self.temp = tempfile.TemporaryDirectory(prefix='codec-tests-', dir='/workspace/scratch')
        self.base = Path(self.temp.name)
        self.task = self.base / 'synthetic-codec-test'
        self.root = self.task / 'prepared'
        self.root.mkdir(parents=True)
        (self.root / 'modules').mkdir()
        self.now = 1893456000
        scope = {'taskId': self.task.name, 'taskRoot': str(self.task),
                 'admittedAt': '2030-01-01T00:00:00Z', 'expiresAt': '2030-01-01T02:00:00Z'}
        self.files = {name: ('synthetic ' + name).encode() for name in seal.ARTIFACTS}
        self.manifest = {'schema': 'veroxa.team-package-local-preparation/v2',
            'head': 'a' * 40, 'tree': 'b' * 40, 'expiry': self.now + 7200,
            'preparation_scope': scope, 'output': str(self.root), 'module_root': str(self.root / 'modules'),
            'compile_count': 1, 'runtime_started': False, 'migrations_applied': False,
            'artifacts': {name: {'sha256': seal.sha(data), 'bytes': len(data)}
                          for name, data in self.files.items()}}
        self.files['prepared.json'] = json.dumps(self.manifest).encode()
        self.pins = {'manifest_sha256': seal.sha(self.files['prepared.json']),
                     'head': 'a' * 40, 'tree': 'b' * 40, 'scope': scope, 'expiry': self.now + 7200}
        for name, data in self.files.items():
            (self.root / name).write_bytes(data)
            (self.root / name).chmod(0o444)
        (self.root / 'modules').chmod(0o555)
        self.archive = seal.encode(self.files)
        self.digest = seal.sha(self.archive)

    def tearDown(self):
        # Only this test's disposable synthetic directory; never old evidence.
        self.temp.cleanup()

    def inspect(self, archive=None, pins=None, now=None):
        archive = self.archive if archive is None else archive
        return seal.inspect_bytes(archive, seal.sha(archive), self.pins if pins is None else pins,
                                  self.now if now is None else now)

    def test_valid_canonical_archive_is_nonexecuting(self):
        r = self.inspect()
        self.assertEqual(r['files'], 5)
        self.assertFalse(r['extracted'])
        self.assertFalse(r['runtime_eligible'])
        self.assertFalse((self.task / 'execute.started').exists())

    def test_secure_root_grammar_keeps_exact_scope_and_immutable_bindings(self):
        pins = copy.deepcopy(self.pins)
        root = '/root/veroxa-runtime/synthetic-tests/' + self.task.name
        pins['scope']['taskRoot'] = root
        seal.validate_pins(pins, self.now)
        for bad in ['/root/' + self.task.name, '/root/veroxa-runtime-evil/synthetic-tests/' + self.task.name,
                    '/root/veroxa-runtime/synthetic.tests/' + self.task.name,
                    root + '/', root + '/../' + self.task.name,
                    '/root/veroxa-runtime/synthetic-tests/different-test-task']:
            invalid = copy.deepcopy(pins)
            invalid['scope']['taskRoot'] = bad
            with self.subTest(root=bad), self.assertRaises(seal.SealError):
                seal.validate_pins(invalid, self.now)
        # New lexical eligibility cannot rebind the bytes of an old manifest.
        with self.assertRaisesRegex(seal.SealError, 'scope mismatch'):
            seal.validate_files(self.files, pins, self.now)

    def test_seal_exclusive_outer_mode_and_readback(self):
        output = self.base / 'seal.tar'
        result = seal.seal_prepared(self.root, output, self.pins, self.now)
        self.assertEqual(output.stat().st_mode & 0o7777, 0o444)
        self.assertEqual(result, seal.inspect_archive(output, result['archive_sha256'], self.pins, self.now))
        before = output.stat()
        with self.assertRaises(FileExistsError):
            seal.seal_prepared(self.root, output, self.pins, self.now)
        self.assertEqual(output.stat(), before)

    def test_wrong_reviewed_archive_digest(self):
        with self.assertRaises(seal.SealError):
            seal.inspect_bytes(self.archive, '0' * 64, self.pins, self.now)

    def test_wrong_external_manifest_head_tree_and_expiry_pins(self):
        for key, value in [('manifest_sha256', '0' * 64), ('head', 'c' * 40),
                           ('tree', 'c' * 40), ('expiry', self.now + 7100)]:
            pins = copy.deepcopy(self.pins)
            pins[key] = value
            with self.subTest(key=key), self.assertRaises(seal.SealError):
                self.inspect(pins=pins)

    def test_scope_drift_and_expired_window(self):
        pins = copy.deepcopy(self.pins)
        pins['scope']['taskId'] = 'different-test-task'
        pins['scope']['taskRoot'] = str(self.base / 'different-test-task')
        with self.assertRaises(seal.SealError):
            self.inspect(pins=pins)
        for now in [self.now - 1, self.now + 6660, self.now + 7200]:
            with self.subTest(now=now), self.assertRaises(seal.SealError):
                self.inspect(now=now)

    def test_wrong_schema_state_output_and_artifact_hash(self):
        for key, value in [('schema', 'old/v1'), ('runtime_started', True),
                           ('migrations_applied', True), ('output', '/tmp/other'),
                           ('compile_count', 2), ('compile_count', True)]:
            files = self.files.copy()
            m = copy.deepcopy(self.manifest)
            m[key] = value
            files['prepared.json'] = json.dumps(m).encode()
            pins = copy.deepcopy(self.pins)
            pins['manifest_sha256'] = seal.sha(files['prepared.json'])
            with self.subTest(key=key), self.assertRaises(seal.SealError):
                self.inspect(archive=seal.encode(files), pins=pins)
        files = self.files.copy()
        files['schema.sql'] = b'changed'
        with self.assertRaises(seal.SealError):
            self.inspect(archive=seal.encode(files))

    def tar(self, mutate, fmt=tarfile.USTAR_FORMAT):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode='w', format=fmt) as archive:
            for index, name in enumerate(seal.ORDER):
                item = tarfile.TarInfo(name)
                item.type = tarfile.DIRTYPE if name == 'modules' else tarfile.REGTYPE
                item.mode = 0o555 if name == 'modules' else 0o444
                data = b'' if name == 'modules' else self.files[name]
                item.size = len(data)
                mutate(index, item)
                archive.addfile(item, io.BytesIO(data) if item.isreg() else None)
        return stream.getvalue()

    def test_unsafe_paths_duplicates_links_and_modes(self):
        cases = [('name', '../schema.sql'), ('name', '/schema.sql'),
                 ('name', 'bad\\path'), ('name', 'modules'), ('type', tarfile.SYMTYPE),
                 ('type', tarfile.LNKTYPE), ('type', tarfile.FIFOTYPE), ('mode', 0o644),
                 ('uid', 1), ('mtime', 1), ('uname', 'other')]
        for key, value in cases:
            def mutate(index, item):
                if index == 1:
                    setattr(item, key, value)
            with self.subTest(key=key, value=value), self.assertRaises(seal.SealError):
                self.inspect(archive=self.tar(mutate))

    def test_extensions_and_trailing_bytes(self):
        def mutate(index, item):
            if index == 1:
                item.pax_headers = {'comment': 'hidden extension'}
        with self.assertRaises(seal.SealError):
            self.inspect(archive=self.tar(mutate, tarfile.PAX_FORMAT))
        for suffix in [b'payload', b'\0' * 10240, self.archive]:
            with self.subTest(suffix=len(suffix)), self.assertRaises(seal.SealError):
                self.inspect(archive=self.archive + suffix)
        with self.assertRaises(seal.SealError):
            self.inspect(archive=self.archive[:-1])

    def test_wrong_input_permissions_and_hardlinks(self):
        file = self.root / 'schema.sql'
        file.chmod(0o644)
        with self.assertRaises(seal.SealError):
            seal.seal_prepared(self.root, self.base / 'bad.tar', self.pins, self.now)
        file.chmod(0o444)
        os.link(file, self.base / 'hardlink')
        with self.assertRaises(seal.SealError):
            seal.seal_prepared(self.root, self.base / 'bad.tar', self.pins, self.now)

    def test_symlink_ancestors_inputs_and_output(self):
        alias = self.base / 'alias'
        alias.symlink_to(self.task, target_is_directory=True)
        with self.assertRaises(OSError):
            seal.read_prepared(alias / 'prepared')
        output = self.base / 'output.tar'
        output.symlink_to(self.base / 'missing')
        with self.assertRaises(FileExistsError):
            seal.seal_prepared(self.root, output, self.pins, self.now)
        file = self.root / 'schema.sql'
        file.unlink()  # Only this test's newly created dummy file.
        file.symlink_to(self.root / 'wrangler.json')
        with self.assertRaises(OSError):
            seal.read_prepared(self.root)

    def test_module_directory_mode_and_extra_members(self):
        directory = self.root / 'modules'
        directory.chmod(0o755)
        with self.assertRaises(seal.SealError):
            seal.read_prepared(self.root)
        (directory / 'extra.mjs').write_bytes(b'not admitted')
        directory.chmod(0o555)
        with self.assertRaises(seal.SealError):
            seal.read_prepared(self.root)

    def test_seal_cannot_target_inputs_or_wrong_root(self):
        for output in [self.root / 'seal.tar', self.root / 'modules' / 'seal.tar']:
            with self.assertRaises(seal.SealError):
                seal.seal_prepared(self.root, output, self.pins, self.now)
        pins = copy.deepcopy(self.pins)
        pins['scope']['taskRoot'] = str(self.base / 'different-test-task')
        pins['scope']['taskId'] = 'different-test-task'
        with self.assertRaises(seal.SealError):
            seal.seal_prepared(self.root, self.base / 'other.tar', pins, self.now)

    def test_archive_outer_permission_and_hardlink_checks(self):
        file = self.base / 'input.tar'
        file.write_bytes(self.archive)
        with self.assertRaises(seal.SealError):
            seal.inspect_archive(file, self.digest, self.pins, self.now)
        file.chmod(0o444)
        os.link(file, self.base / 'input-link.tar')
        with self.assertRaises(seal.SealError):
            seal.inspect_archive(file, self.digest, self.pins, self.now)

    def test_size_limits_before_read_and_parse(self):
        file = self.root / 'schema.sql'
        file.chmod(0o644)
        with file.open('wb') as stream:
            stream.truncate(seal.MAX_BYTES + 1)
        file.chmod(0o444)
        with self.assertRaises(seal.SealError):
            seal.read_prepared(self.root)
        with patch.object(seal, 'MAX_BYTES', len(self.archive) - 1), self.assertRaises(seal.SealError):
            self.inspect()

    def test_descriptor_detects_read_drift(self):
        original = seal.os.read
        changed = False
        def drift(fd, count):
            nonlocal changed
            data = original(fd, count)
            if data and not changed:
                changed = True
                file = self.root / 'schema.sql'
                file.chmod(0o644)
                file.write_bytes(b'changed')
                file.chmod(0o444)
            return data
        with patch.object(seal.os, 'read', side_effect=drift), self.assertRaises(seal.SealError):
            seal.read_prepared(self.root)

    def test_duplicate_manifest_keys_and_missing_members(self):
        files = self.files.copy()
        files['prepared.json'] = b'{"schema":"a","schema":"b"}'
        pins = copy.deepcopy(self.pins)
        pins['manifest_sha256'] = seal.sha(files['prepared.json'])
        with self.assertRaises(seal.SealError):
            self.inspect(archive=seal.encode(files), pins=pins)
        with self.assertRaises(seal.SealError):
            seal.validate_files({k:v for k,v in self.files.items() if k != 'wrangler.json'}, self.pins, self.now)


if __name__ == '__main__':
    unittest.main()
