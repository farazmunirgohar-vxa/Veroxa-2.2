"""Disposable fictional bytes with explicit fixed-host-prefix simulation.

Positive toy filesystem tests simulate only /, /workspace and /workspace/scratch.
The exclusive toy base and descendants retain real ownership/mode, no-follow,
identity and kernel NOREPLACE checks. Unpatched policy cases and read-only host
traversal independently check rejection or acceptance; no runtime is qualified.
The unchanged production module header may retain historical host wording.
"""
import copy
import errno
import importlib.util
import io
import json
import os
from pathlib import Path
import socket
import stat
import subprocess
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[2] / 'scripts/team-package-realize.py'
SPEC = importlib.util.spec_from_file_location('team_package_realize', SOURCE)
r = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(r)
ORIGINAL_SAFE_ANCESTOR = r._safe_ancestor
SIMULATED_HOST_ANCESTORS = frozenset(('/', '/workspace', '/workspace/scratch'))


class RealizeTests(unittest.TestCase):
    def setUp(self):
        # Explicit preservation on unexpected unittest failure: no unconditional
        # TemporaryDirectory destructor and no access to any historical fixture.
        self.base = Path(tempfile.mkdtemp(prefix='realize-toy-', dir='/workspace/scratch'))
        self.task = self.base / 'fictional-realization-test'
        self.task.mkdir(mode=0o700)
        self.root = self.task / 'prepared'
        self.root.mkdir(mode=0o700)
        (self.root / 'modules').mkdir(mode=0o700)
        (self.root / 'tmp').mkdir(mode=0o700)
        (self.root / 'prepare.started').write_bytes(b'fictional producer marker')
        self.evidence = self.base / 'producer-evidence'
        self.evidence.mkdir(mode=0o700)
        self.destination = self.evidence / 'producer'
        self.now = 1893456000
        self.clock = self.now
        self.clock_patch = patch.object(r.time, 'time', side_effect=lambda: self.clock)
        self.clock_patch.start()
        self.addCleanup(self.clock_patch.stop)
        scope = {'taskId': self.task.name, 'taskRoot': str(self.task),
                 'admittedAt': '2030-01-01T00:00:00Z', 'expiresAt': '2030-01-01T02:00:00Z'}
        rows = [{'path': 'fictional/input.txt', 'sha256': 'd' * 64}]
        self.review = {'sourceFiles': rows, 'compiler_inputs': rows,
                       'metafile_sha256': '', 'migrations': rows, 'limits': {'runtime_ms': 480000}}
        self.files = {name: ('fictional only ' + name).encode() for name in r.codec.ARTIFACTS}
        self.files['compile.metafile.json'] = json.dumps({'inputs': {'fictional/input.txt': {'bytes': 1}}}).encode()
        self.review['metafile_sha256'] = r.codec.sha(self.files['compile.metafile.json'])
        self.manifest = {'schema': 'veroxa.team-package-local-preparation/v2', 'head': 'a' * 40, 'tree': 'b' * 40,
                         'expiry': self.now + 7200, 'preparation_scope': scope,
                         'output': str(self.root), 'module_root': str(self.root / 'modules'),
                         'compile_count': 1, 'runtime_started': False, 'migrations_applied': False,
                         'sourceFiles': rows, 'compiler_inputs': rows, 'migrations': rows,
                         'limits': self.review['limits'],
                         'artifacts': {name: {'sha256': r.codec.sha(data), 'bytes': len(data)}
                                       for name, data in self.files.items()}}
        self.files['prepared.json'] = json.dumps(self.manifest).encode()
        self.pins = {'manifest_sha256': r.codec.sha(self.files['prepared.json']),
                     'head': 'a' * 40, 'tree': 'b' * 40, 'scope': scope, 'expiry': self.now + 7200}
        for name, data in self.files.items():
            p = self.root / name
            p.write_bytes(data)
            p.chmod(0o444)
        (self.root / 'modules').chmod(0o555)
        self.archive_bytes = r.codec.encode(self.files)  # Fictional in-memory codec encoding only.
        self.archive = self.base / 'fictional.tar'
        self.archive.write_bytes(self.archive_bytes)
        self.archive.chmod(0o444)
        self.digest = r.codec.sha(self.archive_bytes)
        self.assertEqual({str(parent) for parent in self.base.parents},
                         SIMULATED_HOST_ANCESTORS)
        self.assertNotIn(str(self.base), SIMULATED_HOST_ANCESTORS)
        def simulate_secure_prefix(info, path):
            if path in SIMULATED_HOST_ANCESTORS:
                return  # Exact strict host ancestors only, never the toy base.
            return ORIGINAL_SAFE_ANCESTOR(info, path)
        self.prefix = patch.object(r, '_safe_ancestor', side_effect=simulate_secure_prefix)
        self.prefix.start()
        self.addCleanup(self.prefix.stop)

    def tearDown(self):
        # Keep even successful fixtures: exact toy bytes and journals are evidence.
        print('FICTIONAL_EVIDENCE', self.base)

    def preserve(self, destination=None):
        return r.preserve_producer(str(self.root), str(destination or self.destination), self.pins, self.now)

    def realize(self, **changes):
        args = {'archive': str(self.archive), 'expected_archive_sha256': self.digest,
                'pins': self.pins, 'review': self.review, 'now': self.now}
        args.update(changes)
        return r.realize(**args)

    def assert_no_realization_effects(self):
        self.assertFalse((self.task / 'realize.attempt').exists())
        self.assertFalse(self.root.exists())

    def rewrite_archive(self, data):
        # Modify only this newly created toy input for adversarial cases.
        self.archive.chmod(0o600)
        self.archive.write_bytes(data)
        self.archive.chmod(0o444)
        return r.codec.sha(data)

    def test_unpatched_actual_host_traversal_matches_all_ancestor_policy(self):
        self.prefix.stop()
        try:
            ancestors = [*reversed(self.task.parents), self.task]
            infos = [parent.lstat() for parent in ancestors]
            self.assertTrue(all(stat.S_ISDIR(info.st_mode) for info in infos))
            unsafe = any(info.st_uid != os.geteuid() or info.st_mode & 0o022
                         for info in infos)
            if unsafe:
                with self.assertRaisesRegex(r.RealizationError, 'Unsafe ancestor'):
                    r.safe_directory(str(self.task))
            else:
                fd = r.safe_directory(str(self.task))
                try:
                    self.assertEqual(r.object_id(fd), [infos[-1].st_dev, infos[-1].st_ino])
                finally:
                    os.close(fd)
            self.assertTrue(self.root.exists())
            self.assertFalse((self.task / 'preserve.attempt').exists())
        finally:
            self.prefix.start()

    def test_original_ancestor_policy_owner_and_write_bits(self):
        uid = os.geteuid()
        safe = SimpleNamespace(st_uid=uid, st_mode=stat.S_IFDIR | 0o700)
        self.assertIsNone(ORIGINAL_SAFE_ANCESTOR(safe, '/fictional-policy-case'))
        for owner, mode in [(uid + 1, 0o700), (uid, 0o720), (uid, 0o702)]:
            with self.subTest(owner=owner, mode=mode):
                info = SimpleNamespace(st_uid=owner, st_mode=stat.S_IFDIR | mode)
                with self.assertRaisesRegex(r.RealizationError, 'Unsafe ancestor'):
                    ORIGINAL_SAFE_ANCESTOR(info, '/fictional-policy-case')

    def test_closed_general_anchors_reject_traversal_and_lookalike_prefixes(self):
        for value in ['/root/veroxa-runtime/context/archive.tar',
                      '/root/veroxa-runtime/context/evidence/producer',
                      '/workspace/scratch/context/evidence/producer']:
            self.assertEqual(r.normalized(value), value)
        for value in ['/root/elsewhere/file', '/root/veroxa-runtime-evil/file',
                      '/root/veroxa-runtime', '/root/veroxa-runtime/context/../file',
                      '/root/veroxa-runtime//context/file', '/root/veroxa-runtime/context/file/',
                      '/workspace/scratch-evil/context/file']:
            with self.subTest(path=value), self.assertRaises(r.RealizationError):
                r.normalized(value)

    def test_fixed_prefix_simulation_keeps_toy_traversal_and_child_rejection_real(self):
        # Only strict host ancestors are simulated; this exclusive base is real.
        task = self.base / 'fictional-secure-source-test'
        task.mkdir(mode=0o700)
        fd = r.safe_directory(str(task))
        try:
            self.assertEqual(r.object_id(fd), [task.stat().st_dev, task.stat().st_ino])
        finally:
            os.close(fd)
        link = self.base / 'symlink-child'
        link.symlink_to(task, target_is_directory=True)
        with self.assertRaises(OSError):
            r.safe_directory(str(link))
        unsafe = self.base / 'unsafe-child'
        unsafe.mkdir(mode=0o700)
        unsafe.chmod(0o777)  # Own exclusively created toy inode only.
        with self.assertRaisesRegex(r.RealizationError, 'Unsafe ancestor'):
            r.safe_directory(str(unsafe))

    def test_exact_preserve_realize_manifest_bytes_and_fresh_mutable_state(self):
        original_stat = self.root.stat()
        original = self.files['prepared.json']
        kept = self.preserve()
        self.assertFalse(kept['runtime_eligible'])
        self.assertEqual(self.destination.stat().st_ino, original_stat.st_ino)
        self.assertFalse(self.root.exists())
        result = self.realize()
        self.assertFalse(result['runtime_eligible'])
        self.assertEqual((self.root / 'prepared.json').read_bytes(), original)
        self.assertEqual((self.destination / 'prepared.json').read_bytes(), original)
        for name, data in self.files.items():
            self.assertEqual((self.root / name).read_bytes(), data)
            self.assertEqual(stat.S_IMODE((self.root / name).stat().st_mode), 0o444)
        self.assertEqual(stat.S_IMODE((self.root / 'modules').stat().st_mode), 0o555)
        self.assertEqual(list((self.root / 'tmp').iterdir()), [])
        self.assertNotEqual((self.root / 'prepare.started').read_bytes(), (self.destination / 'prepare.started').read_bytes())
        self.assertFalse((self.root / 'execute.started').exists())
        self.assertFalse((self.root / 'runtime.log').exists())

    def test_kernel_noreplace_occupied_destination_never_overwrites(self):
        self.destination.mkdir()
        (self.destination / 'sentinel').write_bytes(b'keep')
        before = self.destination.stat().st_ino
        with self.assertRaises(FileExistsError):
            self.preserve()
        self.assertEqual(self.destination.stat().st_ino, before)
        self.assertEqual((self.destination / 'sentinel').read_bytes(), b'keep')
        self.assertTrue(self.root.exists())
        self.assertTrue((self.task / 'preserve.attempt/failure.json').exists())
        with self.assertRaises(FileExistsError):
            self.preserve()

    def test_existing_file_destination_is_never_overwritten(self):
        self.destination.write_bytes(b'fictional existing evidence')
        before = self.destination.stat().st_ino
        with self.assertRaises(OSError):
            self.preserve()
        self.assertEqual(self.destination.stat().st_ino, before)
        self.assertEqual(self.destination.read_bytes(), b'fictional existing evidence')
        self.assertTrue(self.root.exists())

    def test_competing_destination_created_at_atomic_boundary(self):
        actual = r._atomic_noreplace
        def race(sp, sn, dp, dn):
            if sn == 'prepared':
                os.mkdir(dn, 0o700, dir_fd=dp)
            return actual(sp, sn, dp, dn)
        with patch.object(r, '_atomic_noreplace', side_effect=race), self.assertRaises(FileExistsError):
            self.preserve()
        self.assertTrue(self.root.exists())
        self.assertTrue(self.destination.exists())

    def test_overlapping_and_unnormalized_paths_rejected(self):
        for dest in (self.root, self.root / 'child', self.task, Path(str(self.base) + '/../escape')):
            with self.subTest(dest=dest), self.assertRaises((r.RealizationError, OSError)):
                self.preserve(dest)
        with self.assertRaises(r.RealizationError):
            r.preserve_producer(str(self.root) + '/.', str(self.destination), self.pins, self.now)
        self.assertFalse((self.task / 'preserve.attempt').exists())

    def test_symlink_ancestor_alias_and_unsafe_local_ancestor(self):
        alias = self.base / 'evidence-alias'
        alias.symlink_to(self.evidence, target_is_directory=True)
        with self.assertRaises(OSError):
            self.preserve(alias / 'producer')
        self.evidence.chmod(0o777)
        with self.assertRaisesRegex(r.RealizationError, 'Unsafe ancestor'):
            self.preserve()
        self.assertFalse((self.task / 'preserve.attempt').exists())

    def test_hardlink_symlink_special_producer_rejected(self):
        bad = self.root / 'bad'
        os.link(self.root / 'schema.sql', bad)
        with self.assertRaises((r.RealizationError, r.codec.SealError)):
            self.preserve()
        bad.unlink()  # Only the newly created adversarial fictional link.
        bad.symlink_to('schema.sql')
        with self.assertRaises((r.RealizationError, r.codec.SealError)):
            self.preserve()
        bad.unlink()
        os.mkfifo(bad)
        with self.assertRaises(r.RealizationError):
            self.preserve()
        self.assertFalse((self.task / 'preserve.attempt').exists())

    def test_unsupported_atomic_primitive_fails_without_producer_move(self):
        with patch.object(r.sys, 'platform', 'unsupported'), self.assertRaisesRegex(r.RealizationError, 'staging-path'):
            self.preserve()
        self.assertTrue(self.root.exists())
        self.assertFalse(self.destination.exists())
        self.assertTrue((self.task / 'preserve.attempt/failure.json').exists())

    def test_false_atomic_semantics_detected_by_probe(self):
        with patch.object(r, '_atomic_noreplace', side_effect=lambda sp, sn, dp, dn: os.rename(sn, dn, src_dir_fd=sp, dst_dir_fd=dp)), self.assertRaisesRegex(r.RealizationError, 'unproved'):
            self.preserve()
        self.assertTrue(self.root.exists())
        self.assertFalse(self.destination.exists())

    def test_uncertain_move_is_preserved_and_never_retried(self):
        actual = r._atomic_noreplace
        def uncertain(sp, sn, dp, dn):
            actual(sp, sn, dp, dn)
            if sn == 'prepared':
                raise OSError(errno.EIO, 'fictional uncertain result')
        with patch.object(r, '_atomic_noreplace', side_effect=uncertain), self.assertRaises(OSError):
            self.preserve()
        self.assertTrue(self.destination.exists())
        self.assertFalse(self.root.exists())
        self.assertFalse((self.task / 'preserve.attempt/result.json').exists())
        with self.assertRaises(FileNotFoundError):
            self.preserve()
        with self.assertRaises((FileNotFoundError, r.RealizationError)):
            self.realize()
        self.assertFalse((self.task / 'realize.attempt').exists())

    def test_validation_before_effects_for_external_pins(self):
        self.preserve()
        for key, value in [('head', 'c' * 40), ('tree', 'c' * 40), ('manifest_sha256', '0' * 64), ('expiry', self.now + 7000)]:
            pins = copy.deepcopy(self.pins)
            pins[key] = value
            with self.subTest(key=key), self.assertRaises(r.codec.SealError):
                self.realize(pins=pins)
            self.assert_no_realization_effects()
        for now in (self.now - 1, self.now + 6660, self.now + 7200):
            with self.subTest(now=now), self.assertRaises(r.codec.SealError):
                self.realize(now=now)
            self.assert_no_realization_effects()
        with self.assertRaises(r.codec.SealError):
            self.realize(expected_archive_sha256='0' * 64)
        self.assert_no_realization_effects()

    def test_source_scope_compiler_and_metafile_drift_before_effects(self):
        self.preserve()
        for key in self.review:
            review = copy.deepcopy(self.review)
            review[key] = 'wrong' if key == 'metafile_sha256' else ([] if isinstance(review[key], list) else {})
            with self.subTest(key=key), self.assertRaises(r.RealizationError):
                self.realize(review=review)
            self.assert_no_realization_effects()
        pins = copy.deepcopy(self.pins)
        pins['scope']['taskId'] = 'other-fictional-task'
        pins['scope']['taskRoot'] = str(self.base / 'other-fictional-task')
        with self.assertRaises(r.codec.SealError):
            self.realize(pins=pins)
        self.assert_no_realization_effects()

    def mutated_tar(self, mutate):
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode='w', format=tarfile.USTAR_FORMAT) as tar:
            for index, name in enumerate(r.codec.ORDER):
                item = tarfile.TarInfo(name)
                item.type = tarfile.DIRTYPE if name == 'modules' else tarfile.REGTYPE
                item.mode = 0o555 if name == 'modules' else 0o444
                data = b'' if name == 'modules' else self.files[name]
                item.size = len(data)
                if mutate(index, item) is False:
                    continue
                tar.addfile(item, io.BytesIO(data) if item.isreg() else None)
        return stream.getvalue()

    def test_missing_duplicate_traversal_link_special_and_mode_members(self):
        self.preserve()
        for key, value in [('name', '../schema.sql'), ('name', 'modules'), ('type', tarfile.SYMTYPE),
                           ('type', tarfile.LNKTYPE), ('type', tarfile.FIFOTYPE), ('mode', 0o644), ('missing', True)]:
            def mutate(index, item):
                if index == 1:
                    if key == 'missing':
                        return False
                    setattr(item, key, value)
            data = self.mutated_tar(mutate)
            digest = self.rewrite_archive(data)
            with self.subTest(key=key, value=value), self.assertRaises(r.codec.SealError):
                self.realize(expected_archive_sha256=digest)
            self.assert_no_realization_effects()
        for data in (self.archive_bytes + b'extra', self.archive_bytes[:-1]):
            digest = self.rewrite_archive(data)
            with self.assertRaises(r.codec.SealError):
                self.realize(expected_archive_sha256=digest)
            self.assert_no_realization_effects()

    def test_archive_outer_hardlink_symlink_and_mode_rejected(self):
        self.preserve()
        self.archive.chmod(0o644)
        with self.assertRaises(r.codec.SealError):
            self.realize()
        self.archive.chmod(0o444)
        os.link(self.archive, self.base / 'archive-link')
        with self.assertRaises(r.codec.SealError):
            self.realize()
        with self.assertRaises(OSError):
            alias = self.base / 'archive-alias'
            alias.symlink_to(self.archive)
            self.realize(archive=str(alias))
        self.assert_no_realization_effects()

    def test_realization_collision_and_racing_target_preserved(self):
        self.preserve()
        actual = r.os.mkdir
        def race(name, mode=0o777, *, dir_fd=None):
            if name == 'prepared':
                actual(name, 0o700, dir_fd=dir_fd)
            return actual(name, mode, dir_fd=dir_fd)
        with patch.object(r.os, 'mkdir', side_effect=race), self.assertRaises(FileExistsError):
            self.realize()
        self.assertEqual(list(self.root.iterdir()), [])
        self.assertTrue((self.task / 'realize.attempt/failure.json').exists())
        with self.assertRaises(FileExistsError):
            self.realize()

    def test_partial_write_kept_one_shot_no_repair(self):
        self.preserve()
        actual = r.write_new
        def fail(parent, name, data, mode=0o444):
            if name == 'schema.sql':
                fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=parent)
                os.write(fd, data[:1])
                os.close(fd)
                raise OSError(errno.ENOSPC, 'fictional partial write')
            return actual(parent, name, data, mode)
        with patch.object(r, 'write_new', side_effect=fail), self.assertRaises(OSError):
            self.realize()
        self.assertEqual((self.root / 'schema.sql').read_bytes(), self.files['schema.sql'][:1])
        self.assertTrue((self.task / 'realize.attempt/failure.json').exists())
        with self.assertRaises(FileExistsError):
            self.realize()
        self.assertEqual((self.root / 'schema.sql').read_bytes(), self.files['schema.sql'][:1])

    def test_reuse_markers_preserved_producer_and_no_execution(self):
        with patch.object(subprocess, 'Popen', side_effect=AssertionError('No subprocess')) as popen, \
             patch.object(socket, 'socket', side_effect=AssertionError('No network/listener')) as sock, \
             patch.object(r.codec, 'seal_prepared', side_effect=AssertionError('No preparation/sealing')) as seal:
            self.preserve()
            self.realize()
            with self.assertRaises(FileExistsError):
                self.realize()
            self.assertFalse(popen.called)
            self.assertFalse(sock.called)
            self.assertFalse(seal.called)
        self.assertFalse((self.root / 'execute.started').exists())
        source = SOURCE.read_text()
        self.assertNotIn('extractall(', source)
        self.assertNotIn('subprocess', source)
        self.assertNotIn('sqlite', source)
        self.assertNotIn('http', source)

    def test_preserved_evidence_drift_blocks_before_target_effects(self):
        self.preserve()
        p = self.destination / 'schema.sql'
        p.chmod(0o600)
        p.write_bytes(b'fictional tamper')
        with self.assertRaises(r.RealizationError):
            self.realize()
        self.assert_no_realization_effects()

    def test_expiry_during_producer_read_blocks_before_first_effect(self):
        actual = r.snapshot
        def delayed(fd):
            result = actual(fd)
            self.clock = self.now + 6660
            return result
        with patch.object(r, 'snapshot', side_effect=delayed), self.assertRaises(r.codec.SealError):
            self.preserve()
        self.assertTrue(self.root.exists())
        self.assertFalse((self.task / 'preserve.attempt').exists())

    def test_expiry_after_probe_blocks_atomic_producer_move(self):
        actual = r._prove_noreplace
        def delayed(fd):
            actual(fd)
            self.clock = self.now + 6660
        with patch.object(r, '_prove_noreplace', side_effect=delayed), self.assertRaises(r.codec.SealError):
            self.preserve()
        self.assertTrue(self.root.exists())
        self.assertFalse(self.destination.exists())
        self.assertTrue((self.task / 'preserve.attempt/failure.json').exists())

    def test_expiry_during_archive_inspection_blocks_target_effects(self):
        self.preserve()
        actual = r.codec.inspect_bytes
        def delayed(*args):
            result = actual(*args)
            self.clock = self.now + 6660
            return result
        with patch.object(r.codec, 'inspect_bytes', side_effect=delayed), self.assertRaises(r.codec.SealError):
            self.realize()
        self.assert_no_realization_effects()

    def test_expiry_during_realization_preserves_partial_and_rejects_acceptance(self):
        self.preserve()
        actual = r.fixed_files
        def delayed(fd):
            result = actual(fd)
            self.clock = self.now + 6660
            return result
        with patch.object(r, 'fixed_files', side_effect=delayed), self.assertRaises(r.codec.SealError):
            self.realize()
        self.assertEqual((self.root / 'prepared.json').read_bytes(), self.files['prepared.json'])
        self.assertFalse((self.task / 'realize.attempt/result.json').exists())
        self.assertTrue((self.task / 'realize.attempt/failure.json').exists())

    def test_bounded_scandir_never_consumes_beyond_shared_entry_cap(self):
        class Sentinel:
            count = 0
            def __enter__(inner):
                return inner
            def __exit__(inner, *args):
                pass
            def __next__(inner):
                inner.count += 1
                if inner.count > 3:
                    raise AssertionError('Enumeration consumed beyond configured cap')
                return SimpleNamespace(name='fictional-' + str(inner.count))
        sentinel = Sentinel()
        with patch.object(r, 'MAX_ENTRIES', 3), patch.object(r.os, 'scandir', return_value=sentinel), \
             self.assertRaisesRegex(r.RealizationError, 'entry budget'):
            r.bounded_names(0)
        self.assertEqual(sentinel.count, 3)

    def test_module_enumeration_is_bounded_before_fixed_byte_reads(self):
        for number in range(10):
            (self.root / 'tmp' / ('extra-' + str(number))).write_bytes(b'fictional')
        with patch.object(r, 'MAX_ENTRIES', 8), patch.object(r, 'fixed_files', side_effect=AssertionError('Read before bound')) as fixed, \
             self.assertRaises(r.RealizationError):
            self.preserve()
        self.assertFalse(fixed.called)
        self.assertFalse((self.task / 'preserve.attempt').exists())

    def test_directory_substitution_between_capture_and_open_rejected(self):
        self.preserve()
        actual = r.os.open
        replaced = False
        def substitute(name, flags, mode=0o777, *, dir_fd=None):
            nonlocal replaced
            if (name == 'modules' and flags & os.O_DIRECTORY and not replaced
                    and dir_fd is not None and self.root.exists()
                    and os.path.samestat(os.fstat(dir_fd), self.root.stat(follow_symlinks=False))):
                replaced = True
                os.rename('modules', 'retained-new-directory', src_dir_fd=dir_fd, dst_dir_fd=dir_fd)
                os.mkdir('modules', 0o700, dir_fd=dir_fd)
            return actual(name, flags, mode, dir_fd=dir_fd)
        with patch.object(r.os, 'open', side_effect=substitute), \
             self.assertRaisesRegex(r.RealizationError, '^New directory substituted before open$'):
            self.realize()
        self.assertTrue(replaced)
        self.assertEqual(stat.S_IMODE((self.root / 'modules').stat().st_mode), 0o700)
        self.assertEqual(list((self.root / 'modules').iterdir()), [])
        self.assertTrue((self.root / 'retained-new-directory').exists())
        self.assertTrue((self.task / 'realize.attempt/failure.json').exists())

        self.assertFalse((self.destination / 'retained-new-directory').exists())
        self.assertEqual((self.destination / 'modules/fixture.mjs').read_bytes(), self.files['modules/fixture.mjs'])


if __name__ == '__main__':
    unittest.main()
