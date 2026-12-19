#!/usr/bin/env python3
"""Explicit future-operation APIs; imports do nothing and never grant runtime authority.

Only independently pinned, canonical codec bytes can be realized at their original
v2 path. Linux renameat2 NOREPLACE is mandatory for producer preservation. Unknown
outcomes consume the fixed external marker forever; neither API retries or repairs.
Every absolute ancestor must be owned and non-writable by other users. An unsafe
workspace prefix fails closed. Historical disposable tests explicitly simulate
that secure-prefix precondition; a separate real directory-only regression uses
the closed secure project anchor without mocking. Neither qualifies runtime.
"""
import ctypes
import errno
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import stat
import sys
import tarfile
import time

_SPEC = importlib.util.spec_from_file_location('team_package_seal', Path(__file__).with_name('team-package-seal.py'))
codec = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(codec)
ANCHORS = ('/workspace/scratch', '/root/veroxa-runtime')
MAX_ENTRIES = 4096
MAX_TREE_BYTES = 64 * 1024 * 1024
MAX_NAME_BYTES = 1024 * 1024
MAX_DEPTH = 64
ALTERNATIVE = ('Atomic Linux renameat2(RENAME_NOREPLACE) is unavailable or unproved; '
               'HOLD. Separately review a producer staging-path / target-generation '
               'contract before preparation; do not rebind v2 or use overwriting rename.')


class RealizationError(ValueError):
    pass


def require(value, message):
    if not value:
        raise RealizationError(message)


def normalized(value):
    require(type(value) is str and any(value.startswith(anchor + '/') for anchor in ANCHORS)
            and os.path.normpath(value) == value and '//' not in value
            and not value.endswith('/') and not any(ord(c) < 32 or ord(c) == 127 for c in value),
            'Normalized path below trusted anchor required')
    return value


def disjoint(a, b):
    require(a != b and not a.startswith(b + '/') and not b.startswith(a + '/'),
            'Overlapping source/destination identities')


def _safe_ancestor(info, path):
    require(info.st_uid == os.geteuid() and not info.st_mode & 0o022,
            'Unsafe ancestor ownership/mode: ' + path)


def safe_directory(path):
    """Pin every absolute ancestor; no insecure prefix exemption."""
    normalized(path)
    fd = os.open('/', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        _safe_ancestor(os.fstat(fd), '/')
        current = ''
        for part in Path(path).parts[1:]:
            nxt = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = nxt
            current += '/' + part
            _safe_ancestor(os.fstat(fd), current)
        return fd
    except BaseException:
        os.close(fd)
        raise


def object_id(fd):
    s = os.fstat(fd)
    return [s.st_dev, s.st_ino]


def recheck(path, fd):
    check = safe_directory(path)
    try:
        require(object_id(check) == object_id(fd), 'Directory alias/replacement detected')
    finally:
        os.close(check)


def write_new(parent, name, data, mode=0o444):
    require('/' not in name and name not in ('', '.', '..') and type(data) is bytes
            and len(data) <= codec.MAX_BYTES, 'Invalid exclusive write')
    fd = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=parent)
    try:
        initial = os.fstat(fd)
        view = memoryview(data)
        while view:
            count = os.write(fd, view)
            require(type(count) is int and 0 < count <= len(view), 'Partial/invalid write')
            view = view[count:]
        require(os.fstat(fd).st_nlink == 1, 'Output gained hardlink')
        os.fsync(fd)
        os.fchmod(fd, mode)  # Exclusively created descriptor only.
        os.fsync(fd)
        final = os.fstat(fd)
        require((initial.st_dev, initial.st_ino) == (final.st_dev, final.st_ino)
                and codec.identity(final) == codec.identity(os.stat(name, dir_fd=parent, follow_symlinks=False)),
                'Output identity changed')
    finally:
        os.close(fd)
    saved, _ = codec.read_pinned(parent, name, mode)
    require(saved == data, 'Written bytes changed')


def json_bytes(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def record(parent, name, value):
    write_new(parent, name, json_bytes(value))
    os.fsync(parent)


def read_record(parent, name):
    data, _ = codec.read_pinned(parent, name, limit=1024 * 1024)
    return codec.load_json(data)


def _atomic_noreplace(source_parent, source_name, dest_parent, dest_name):
    """Exactly one kernel operation. No check-then-rename and no fallback."""
    require(sys.platform == 'linux', ALTERNATIVE)
    libc = ctypes.CDLL(None, use_errno=True)
    rename = getattr(libc, 'renameat2', None)
    require(rename is not None, ALTERNATIVE)
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    rename.restype = ctypes.c_int
    result = rename(source_parent, os.fsencode(source_name), dest_parent, os.fsencode(dest_name), 1)
    if result:
        code = ctypes.get_errno()
        if code in (errno.ENOSYS, errno.EINVAL, errno.EOPNOTSUPP, errno.EXDEV):
            raise RealizationError(ALTERNATIVE + ' errno=' + str(code))
        raise OSError(code, os.strerror(code))


def _prove_noreplace(parent):
    """Disposable, exclusively named sentinel directories in the attempt journal.

    This is not a producer move. All sentinels are retained; a collision must leave
    both inodes unchanged and an absent destination must receive the source inode.
    """
    for name in ('probe-source', 'probe-occupied', 'probe-empty-source'):
        os.mkdir(name, 0o700, dir_fd=parent)
    def ino(name):
        s = os.stat(name, dir_fd=parent, follow_symlinks=False)
        return s.st_dev, s.st_ino
    before = ino('probe-source'), ino('probe-occupied')
    try:
        _atomic_noreplace(parent, 'probe-source', parent, 'probe-occupied')
    except OSError as exc:
        require(exc.errno == errno.EEXIST, ALTERNATIVE)
    else:
        raise RealizationError(ALTERNATIVE)
    require(before == (ino('probe-source'), ino('probe-occupied')), ALTERNATIVE)
    source = ino('probe-empty-source')
    _atomic_noreplace(parent, 'probe-empty-source', parent, 'probe-absent')
    require(ino('probe-absent') == source, ALTERNATIVE)
    try:
        os.stat('probe-empty-source', dir_fd=parent, follow_symlinks=False)
    except FileNotFoundError:
        return
    raise RealizationError(ALTERNATIVE)


def bounded_names(fd, budget=None):
    """Consume at most the shared cap; fail closed at cap without another next()."""
    budget = {'entries': 0, 'names': 0} if budget is None else budget
    names = []
    with os.scandir(fd) as iterator:
        while budget['entries'] < MAX_ENTRIES:
            try:
                entry = next(iterator)
            except StopIteration:
                return sorted(names)
            budget['entries'] += 1
            name = entry.name
            require(type(name) is str and '/' not in name and name not in ('', '.', '..'),
                    'Unsafe producer member')
            budget['names'] += len(os.fsencode(name))
            require(budget['names'] <= MAX_NAME_BYTES, 'Producer name budget exceeded')
            names.append(name)
    raise RealizationError('Producer entry budget exhausted')


def snapshot(fd):
    """Bounded typed tree record; entries/names/bytes/depth share finite caps."""
    output, total = {}, 0
    budget = {'entries': 0, 'names': 0}
    def walk(parent, prefix, depth):
        nonlocal total
        require(depth < MAX_DEPTH, 'Producer depth budget exceeded')
        for name in bounded_names(parent, budget):
            key = prefix + name
            require(len(key) <= 4096, 'Producer path bound exceeded')
            before = os.stat(name, dir_fd=parent, follow_symlinks=False)
            require(before.st_uid == os.geteuid(), 'Foreign producer object')
            if stat.S_ISDIR(before.st_mode):
                require(not before.st_mode & 0o022, 'Unsafe producer directory')
                child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
                try:
                    require(codec.identity(before) == codec.identity(os.fstat(child)), 'Producer directory race')
                    output[key] = ['directory', stat.S_IMODE(before.st_mode), before.st_dev, before.st_ino]
                    walk(child, key + '/', depth + 1)
                    require(codec.identity(before) == codec.identity(os.fstat(child))
                            == codec.identity(os.stat(name, dir_fd=parent, follow_symlinks=False)), 'Producer changed')
                finally:
                    os.close(child)
            else:
                require(stat.S_ISREG(before.st_mode) and before.st_nlink == 1, 'Producer link/special file')
                require(not before.st_mode & 0o022, 'Unsafe producer file mode')
                data, identity = codec.read_pinned(parent, name, stat.S_IMODE(before.st_mode),
                                                   min(codec.MAX_BYTES, MAX_TREE_BYTES - total))
                total += len(data)
                require(total <= MAX_TREE_BYTES, 'Producer byte bound exceeded')
                output[key] = ['file', stat.S_IMODE(before.st_mode), identity[0], identity[1], codec.sha(data)]
    before = codec.identity(os.fstat(fd))
    walk(fd, '', 0)
    require(before == codec.identity(os.fstat(fd)), 'Producer root changed')
    return output


def fixed_files(root):
    """Reuse codec descriptor/byte validation with bounded module enumeration."""
    before = os.stat('modules', dir_fd=root, follow_symlinks=False)
    module = os.open('modules', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=root)
    try:
        require(codec.identity(before) == codec.identity(os.fstat(module))
                and stat.S_IMODE(before.st_mode) == 0o555
                and bounded_names(module) == ['fixture.mjs'], 'Module identity/mode/member mismatch')
        content, identities = {}, {}
        for name in codec.FILES:
            parent, leaf = (module, 'fixture.mjs') if name.startswith('modules/') else (root, name)
            content[name], identities[name] = codec.read_pinned(parent, leaf,
                limit=codec.MAX_BYTES - 20480 - sum(map(len, content.values())))
        require(codec.identity(before) == codec.identity(os.fstat(module))
                == codec.identity(os.stat('modules', dir_fd=root, follow_symlinks=False)), 'Module changed')
        for name in codec.FILES:
            parent, leaf = (module, 'fixture.mjs') if name.startswith('modules/') else (root, name)
            require(identities[name] == codec.identity(os.stat(leaf, dir_fd=parent, follow_symlinks=False)),
                    'Fixed file changed')
        return content
    finally:
        os.close(module)


def fresh(pins, admitted_now):
    """Trusted wall clock resampled at effect/acceptance boundaries, never frozen."""
    current = int(time.time())
    require(current >= admitted_now, 'Clock moved before caller inspection time')
    codec.validate_pins(pins, current)
    return current


def created_directory(parent, name, mode=0o700):
    os.mkdir(name, mode, dir_fd=parent)
    captured = os.stat(name, dir_fd=parent, follow_symlinks=False)
    require(stat.S_ISDIR(captured.st_mode) and captured.st_uid == os.geteuid()
            and not captured.st_mode & 0o022, 'Unsafe new directory')
    fd = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
    try:
        require(codec.identity(captured) == codec.identity(os.fstat(fd)), 'New directory substituted before open')
        return fd
    except BaseException:
        os.close(fd)
        raise


def linked_directory(parent, name, fd):
    info = os.stat(name, dir_fd=parent, follow_symlinks=False)
    require(stat.S_ISDIR(info.st_mode) and [info.st_dev, info.st_ino] == object_id(fd),
            'New directory replaced')


def _task_root(pins, now):
    codec.validate_pins(pins, now)
    return normalized(pins['scope']['taskRoot'])


def preserve_producer(source, destination, pins, now):
    """FUTURE separately admitted operation. No automatic call from realization."""
    task = _task_root(pins, now)
    source, destination = normalized(source), normalized(destination)
    require(source == task + '/prepared', 'Preserve only exact pinned producer path')
    disjoint(source, destination)
    dest_parent_path, dest_name = os.path.split(destination)
    disjoint(source, dest_parent_path)
    require(dest_name not in ('', '.', '..'), 'Invalid preservation destination')
    parent, dest_parent = safe_directory(task), safe_directory(dest_parent_path)
    producer = journal = None
    intent = {'schema': 'veroxa.preserve-intent/v1', 'source': source, 'destination': destination,
              'owner': pins['scope']['taskId'], 'manifest_sha256': pins['manifest_sha256'],
              'source_parent': object_id(parent), 'destination_parent': object_id(dest_parent)}
    try:
        require(object_id(parent) != object_id(dest_parent), 'Aliased evidence parent')
        producer = os.open('prepared', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        require(os.fstat(producer).st_uid == os.geteuid() and not os.fstat(producer).st_mode & 0o022, 'Unsafe producer root')
        original = snapshot(producer)
        files = fixed_files(producer)
        codec.validate_files(files, pins, fresh(pins, now))
        require(object_id(dest_parent) != object_id(producer)
                and object_id(dest_parent) not in [v[2:4] for v in original.values() if v[0] == 'directory'],
                'Aliased producer/evidence directory')
        # Fixed journal lives outside the moved directory. Its existence consumes
        # this source's one shot even if any later write or move is uncertain.
        fresh(pins, now)
        journal = created_directory(parent, 'preserve.attempt')
        record(journal, 'intent.json', intent)
        record(dest_parent, '.veroxa-producer-ownership.json', intent)
        _prove_noreplace(journal)
        require(original == snapshot(producer), 'Producer changed before move')
        recheck(task, parent)
        recheck(dest_parent_path, dest_parent)
        require(object_id(producer) == [os.stat('prepared', dir_fd=parent, follow_symlinks=False).st_dev,
                                      os.stat('prepared', dir_fd=parent, follow_symlinks=False).st_ino], 'Producer root race')
        fresh(pins, now)
        linked_directory(parent, 'preserve.attempt', journal)
        _atomic_noreplace(parent, 'prepared', dest_parent, dest_name)
        os.fsync(parent)
        os.fsync(dest_parent)
        moved = os.open(dest_name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dest_parent)
        try:
            require(object_id(moved) == object_id(producer) and original == snapshot(moved), 'Uncertain move identity')
        finally:
            os.close(moved)
        try:
            os.stat('prepared', dir_fd=parent, follow_symlinks=False)
        except FileNotFoundError:
            pass
        else:
            raise RealizationError('Source reappeared after move; uncertain outcome')
        recheck(task, parent)
        recheck(dest_parent_path, dest_parent)
        result = {**intent, 'status': 'preserved', 'producer_identity': object_id(producer),
                  'snapshot_sha256': codec.sha(json_bytes(original)), 'runtime_eligible': False}
        fresh(pins, now)
        record(journal, 'result.json', result)
        fresh(pins, now)
        linked_directory(parent, 'preserve.attempt', journal)
        return result
    except BaseException as exc:
        if journal is not None:
            try:
                record(journal, 'failure.json', {'status': 'failed-or-uncertain', 'error': type(exc).__name__,
                                               'runtime_eligible': False, 'retry_permitted': False})
            except BaseException:
                pass  # Intent/partial result and original uncertainty remain; never repair.
        raise
    finally:
        for fd in (journal, producer, dest_parent, parent):
            if fd is not None:
                os.close(fd)


def _records(value):
    require(type(value) is list and 0 < len(value) <= MAX_ENTRIES, 'Invalid independent file records')
    seen = set()
    for item in value:
        require(type(item) is dict and set(item) == {'path', 'sha256'}, 'Invalid independent record')
        path = item['path']
        require(type(path) is str and path and len(path) <= 4096 and not path.startswith('/')
                and '\\' not in path and os.path.normpath(path) == path and path not in ('.', '..')
                and not path.startswith('../') and path not in seen, 'Unsafe/duplicate independent source path')
        require(type(item['sha256']) is str and re.fullmatch('[0-9a-f]{64}', item['sha256']), 'Invalid source digest')
        seen.add(path)


def validate_review(files, review):
    """Independent review pins supplement the unchanged codec's closed v2 pins.

    These are externally supplied reviewed identities, not a claim that current
    source is clean or that verifyPrepared/runtime admission has run.
    """
    require(type(review) is dict and set(review) == {'sourceFiles', 'compiler_inputs', 'metafile_sha256',
                                                   'migrations', 'limits'}, 'Closed external source/compiler pins required')
    manifest = codec.load_json(files['prepared.json'])
    for key in ('sourceFiles', 'compiler_inputs', 'migrations'):
        _records(review[key])
        require(json_bytes(manifest.get(key)) == json_bytes(review[key]), 'Independent manifest source/input drift: ' + key)
    require(type(review['limits']) is dict and review['limits'] and json_bytes(manifest.get('limits')) == json_bytes(review['limits']),
            'Independent limits drift')
    require(type(review['metafile_sha256']) is str and re.fullmatch('[0-9a-f]{64}', review['metafile_sha256'])
            and codec.sha(files['compile.metafile.json']) == review['metafile_sha256'], 'Compiler metafile drift')
    metafile = codec.load_json(files['compile.metafile.json'])
    require(type(metafile) is dict and type(metafile.get('inputs')) is dict
            and set(metafile['inputs']) == {r['path'] for r in review['compiler_inputs']}, 'Compiler input set drift')
    return manifest


def realize(archive, expected_archive_sha256, pins, review, now):
    """FUTURE separately admitted realization only; never prepare/seal/run/repair.

    All archive and external pins are validated before target/marker/tmp effects.
    A successful preserved producer must still be retained at its bound identity.
    """
    task = _task_root(pins, now)
    archive = normalized(archive)
    target = task + '/prepared'
    disjoint(target, archive)
    archive_parent = safe_directory(os.path.dirname(archive))
    try:
        data, _ = codec.read_pinned(archive_parent, os.path.basename(archive))
        inspected = codec.inspect_bytes(data, expected_archive_sha256, pins, fresh(pins, now))
        # Inspection proved closed names/types/framing first. Never extractall or
        # import payload; reuse the same immutable inspected in-memory bytes.
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as stream:
            files = {name: stream.extractfile(name).read(codec.MAX_BYTES + 1) for name in codec.FILES}
        validate_review(files, review)
        recheck(os.path.dirname(archive), archive_parent)
    finally:
        os.close(archive_parent)
    parent = safe_directory(task)
    journal = root = module = None
    try:
        preserved_journal = os.open('preserve.attempt', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
        try:
            require(set(bounded_names(preserved_journal)) == {'intent.json', 'result.json', 'probe-source',
                    'probe-occupied', 'probe-absent'}, 'Preservation journal incomplete or failed')
            preserved = read_record(preserved_journal, 'result.json')
            intent = read_record(preserved_journal, 'intent.json')
        finally:
            os.close(preserved_journal)
        require(type(preserved) is dict and preserved.get('status') == 'preserved'
                and preserved.get('runtime_eligible') is False and preserved.get('source') == target
                and preserved.get('manifest_sha256') == pins['manifest_sha256']
                and preserved.get('owner') == pins['scope']['taskId']
                and preserved.get('source_parent') == object_id(parent)
                and all(preserved.get(k) == v for k, v in intent.items()), 'Preservation result binding mismatch')
        destination = normalized(preserved['destination'])
        disjoint(target, destination)
        evidence_parent = safe_directory(os.path.dirname(destination))
        try:
            require(object_id(evidence_parent) == preserved['destination_parent']
                    and read_record(evidence_parent, '.veroxa-producer-ownership.json') == intent,
                    'Evidence ownership marker changed')
        finally:
            os.close(evidence_parent)
        evidence = safe_directory(destination)
        try:
            require(object_id(evidence) == preserved['producer_identity']
                    and codec.sha(json_bytes(snapshot(evidence))) == preserved['snapshot_sha256'],
                    'Preserved producer changed')
        finally:
            os.close(evidence)
        fresh(pins, now)
        journal = created_directory(parent, 'realize.attempt')
        record(journal, 'intent.json', {'archive_sha256': expected_archive_sha256, 'manifest_sha256': pins['manifest_sha256'],
                                       'target': target, 'owner': pins['scope']['taskId'], 'parent': object_id(parent),
                                       'runtime_eligible': False})
        recheck(task, parent)
        # mkdir is exclusive even under a racing destination creation. No cleanup
        # or repair on collision/partial writes; the one-shot journal stays.
        fresh(pins, now)
        linked_directory(parent, 'realize.attempt', journal)
        root = created_directory(parent, 'prepared')
        module = created_directory(root, 'modules')
        for name in codec.FILES:
            fd, leaf = (module, 'fixture.mjs') if name.startswith('modules/') else (root, name)
            write_new(fd, leaf, files[name])
        linked_directory(root, 'modules', module)
        linked_directory(parent, 'prepared', root)
        os.fchmod(module, 0o555)  # New object created by this invocation only.
        os.fsync(module)
        os.mkdir('tmp', 0o700, dir_fd=root)
        record(root, 'prepare.started', {'origin': 'sealed-realization', 'archive_sha256': expected_archive_sha256,
                                        'runtime_eligible': False})
        require(set(bounded_names(root)) == {'modules', 'schema.sql', 'wrangler.json', 'compile.metafile.json',
                                          'prepared.json', 'tmp', 'prepare.started'}, 'Unexpected realized member')
        require(bounded_names(module) == ['fixture.mjs'], 'Unexpected module member')
        require(object_id(root) == [os.stat('prepared', dir_fd=parent, follow_symlinks=False).st_dev,
                                  os.stat('prepared', dir_fd=parent, follow_symlinks=False).st_ino], 'Realized root changed')
        reread = fixed_files(root)
        require(reread == files, 'Realized bytes mismatch')
        codec.validate_files(reread, pins, fresh(pins, now))
        validate_review(reread, review)
        recheck(task, parent)
        os.fsync(root)
        os.fsync(parent)
        result = {**inspected, 'realized': True, 'target': target, 'runtime_eligible': False,
                  'preparation_invoked': False, 'compiler_invoked': False, 'runtime_invoked': False}
        fresh(pins, now)
        linked_directory(parent, 'prepared', root)
        linked_directory(root, 'modules', module)
        linked_directory(parent, 'realize.attempt', journal)
        record(journal, 'result.json', result)
        fresh(pins, now)
        return result
    except BaseException as exc:
        if journal is not None:
            try:
                record(journal, 'failure.json', {'status': 'failed-or-uncertain', 'error': type(exc).__name__,
                                               'runtime_eligible': False, 'retry_permitted': False})
            except BaseException:
                pass
        raise
    finally:
        for fd in (module, root, journal, parent):
            if fd is not None:
                os.close(fd)
