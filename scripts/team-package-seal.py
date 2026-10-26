#!/usr/bin/env python3
"""Seal/inspect fixed prepared-input bytes. Never extracts or starts a runtime.

Pins are supplied separately by a reviewer; data inside an archive is not authority.
This codec does not replace verifyPrepared, source/build review or runtime admission.
Only the five immutable input files are carried; mutable preparation logs/state are
not archive members. All filesystem operations are local and bounded.
"""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import stat
import tarfile
from datetime import datetime, timezone

FILES = ('schema.sql', 'wrangler.json', 'modules/fixture.mjs',
         'compile.metafile.json', 'prepared.json')
ARTIFACTS = FILES[:-1]
ORDER = ('modules',) + FILES
MAX_BYTES = 32 * 1024 * 1024
RESERVE_SECONDS = 540


class SealError(ValueError):
    """A seal input, independent pin or immutable boundary did not match."""


def require(condition, message):
    if not condition:
        raise SealError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, 'Duplicate JSON key')
        result[key] = value
    return result


def load_json(data):
    try:
        return json.loads(data, object_pairs_hook=unique,
                          parse_constant=lambda _: (_ for _ in ()).throw(SealError('Nonfinite JSON')))
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise SealError('Invalid JSON') from exc


def utc(value):
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value),
            'Invalid UTC time')
    try:
        return int(datetime.strptime(value, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc).timestamp())
    except ValueError as exc:
        raise SealError('Invalid calendar time') from exc


def validate_pins(pins, now):
    require(type(pins) is dict and set(pins) == {'manifest_sha256', 'head', 'tree', 'scope', 'expiry'},
            'Explicit closed review pins required')
    for key, length in [('manifest_sha256', 64), ('head', 40), ('tree', 40)]:
        require(isinstance(pins[key], str) and re.fullmatch('[0-9a-f]{%d}' % length, pins[key]),
                'Invalid review pin: ' + key)
    scope = pins['scope']
    require(type(scope) is dict and set(scope) == {'taskId', 'taskRoot', 'admittedAt', 'expiresAt'},
            'Invalid preparation scope')
    task = scope['taskId']
    require(isinstance(task, str) and re.fullmatch(r'[a-z0-9][a-z0-9-]{7,95}', task), 'Invalid task ID')
    root = scope['taskRoot']
    require(isinstance(root, str) and re.fullmatch(r'(?:/workspace/scratch|/root/veroxa-runtime)/[A-Za-z0-9_-]+/' + re.escape(task), root),
            'Invalid task root')
    begin, end = utc(scope['admittedAt']), utc(scope['expiresAt'])
    require(RESERVE_SECONDS < end - begin <= 7200, 'Invalid scope lifetime')
    require(type(now) is int and now >= begin, 'Invalid/not-yet-effective inspection time')
    expiry = pins['expiry']
    require(type(expiry) is int and expiry <= end and expiry - now > RESERVE_SECONDS,
            'Expired or insufficient remaining runtime reserve')


def validate_files(files, pins, now):
    validate_pins(pins, now)
    require(type(files) is dict and set(files) == set(FILES), 'Wrong prepared file set')
    require(all(type(b) is bytes and len(b) <= MAX_BYTES for b in files.values()), 'Invalid/oversized input')
    require(sum(map(len, files.values())) <= MAX_BYTES - 20480, 'Total prepared bytes exceed limit')
    require(sha(files['prepared.json']) == pins['manifest_sha256'], 'Prepared manifest pin mismatch')
    manifest = load_json(files['prepared.json'])
    require(type(manifest) is dict and manifest.get('schema') == 'veroxa.team-package-local-preparation/v2',
            'Invalid prepared manifest schema')
    for key in ['head', 'tree', 'expiry']:
        require(manifest.get(key) == pins[key] and type(manifest.get(key)) is type(pins[key]),
                'Prepared pin mismatch: ' + key)
    scope = pins['scope']
    require(manifest.get('preparation_scope') == scope, 'Prepared scope mismatch')
    output = scope['taskRoot'] + '/prepared'
    require(manifest.get('output') == output and manifest.get('module_root') == output + '/modules',
            'Prepared output binding mismatch')
    require(type(manifest.get('compile_count')) is int and manifest.get('compile_count') == 1
            and manifest.get('runtime_started') is False
            and manifest.get('migrations_applied') is False, 'Prepared action state mismatch')
    records = manifest.get('artifacts')
    require(type(records) is dict and set(records) == set(ARTIFACTS), 'Wrong artifact set')
    for name in ARTIFACTS:
        record = records[name]
        require(type(record) is dict and set(record) == {'sha256', 'bytes'}, 'Malformed artifact record')
        require(type(record['bytes']) is int and record['bytes'] == len(files[name])
                and record['sha256'] == sha(files[name]), 'Artifact content mismatch: ' + name)
    return manifest


def identity(info):
    return tuple(getattr(info, key) for key in
                 ['st_dev', 'st_ino', 'st_mode', 'st_nlink', 'st_uid', 'st_gid',
                  'st_size', 'st_mtime_ns', 'st_ctime_ns'])


def open_directory(path):
    """Pin every ancestor through directory descriptors; never follow symlinks."""
    path = os.fspath(path)
    require(isinstance(path, str) and os.path.isabs(path) and os.path.normpath(path) == path,
            'Normalized absolute directory required')
    fd = os.open('/', os.O_RDONLY | os.O_DIRECTORY)
    try:
        for part in Path(path).parts[1:]:
            nxt = os.open(part, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = nxt
        return fd
    except BaseException:
        os.close(fd)
        raise


def read_pinned(parent, name, mode=0o444, limit=MAX_BYTES):
    require('/' not in name and name not in ('', '.', '..'), 'Invalid pinned filename')
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    try:
        before = os.fstat(fd)
        require(stat.S_ISREG(before.st_mode) and stat.S_IMODE(before.st_mode) == mode
                and before.st_nlink == 1 and before.st_size <= limit, 'Input type/mode/link/size mismatch')
        require(identity(before) == identity(os.stat(name, dir_fd=parent, follow_symlinks=False)),
                'Input identity mismatch')
        chunks, total = [], 0
        while True:
            chunk = os.read(fd, min(1024 * 1024, limit + 1 - total))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
            require(total <= limit, 'Input grew beyond limit')
        require(total == before.st_size and identity(before) == identity(os.fstat(fd))
                == identity(os.stat(name, dir_fd=parent, follow_symlinks=False)), 'Input changed during read')
        return b''.join(chunks), identity(before)
    finally:
        os.close(fd)


def read_prepared(root):
    fd = open_directory(root)
    try:
        root_identity = identity(os.fstat(fd))
        module = os.open('modules', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
        try:
            directory = os.fstat(module)
            require(stat.S_IMODE(directory.st_mode) == 0o555 and os.listdir(module) == ['fixture.mjs'],
                    'Module directory mode/member mismatch')
            content, identities = {}, {}
            for name in FILES:
                parent, leaf = (module, 'fixture.mjs') if name.startswith('modules/') else (fd, name)
                content[name], identities[name] = read_pinned(parent, leaf,
                    limit=MAX_BYTES - 20480 - sum(map(len, content.values())))
            require(identity(directory) == identity(os.fstat(module))
                    == identity(os.stat('modules', dir_fd=fd, follow_symlinks=False)), 'Module directory changed')
            for name in FILES:
                parent, leaf = (module, 'fixture.mjs') if name.startswith('modules/') else (fd, name)
                require(identities[name] == identity(os.stat(leaf, dir_fd=parent, follow_symlinks=False)),
                        'Prepared input changed after read')
            check = open_directory(root)
            try:
                require(root_identity == identity(os.fstat(check)), 'Prepared root changed')
            finally:
                os.close(check)
            return content, {'root': root_identity, 'modules': identity(directory), **identities}
        finally:
            os.close(module)
    finally:
        os.close(fd)


def encode(files):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode='w', format=tarfile.USTAR_FORMAT) as archive:
        for name in ORDER:
            item = tarfile.TarInfo(name)
            item.type = tarfile.DIRTYPE if name == 'modules' else tarfile.REGTYPE
            item.mode = 0o555 if name == 'modules' else 0o444
            item.size = 0 if name == 'modules' else len(files[name])
            archive.addfile(item, None if name == 'modules' else io.BytesIO(files[name]))
    result = output.getvalue()
    require(len(result) <= MAX_BYTES, 'Archive exceeds limit')
    return result


def inspect_bytes(data, expected_archive_sha256, pins, now):
    require(type(data) is bytes and 0 < len(data) <= MAX_BYTES, 'Invalid archive size/type')
    require(isinstance(expected_archive_sha256, str)
            and re.fullmatch(r'[0-9a-f]{64}', expected_archive_sha256), 'Explicit reviewed archive digest required')
    require(sha(data) == expected_archive_sha256, 'Archive pin mismatch')
    files, names = {}, []
    try:
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as archive:
            for item in archive:
                require(len(names) < len(ORDER), 'Extra archive member')
                require(item.name == ORDER[len(names)], 'Wrong/duplicate/unsafe archive path or order')
                names.append(item.name)
                directory = item.name == 'modules'
                require(item.type == (tarfile.DIRTYPE if directory else tarfile.REGTYPE)
                        and item.mode == (0o555 if directory else 0o444), 'Archive type/mode mismatch')
                require(item.uid == item.gid == item.mtime == 0 and item.uname == item.gname == ''
                        and item.linkname == '' and not item.pax_headers, 'Archive metadata prohibited')
                require(0 <= item.size <= MAX_BYTES and (not directory or item.size == 0), 'Invalid member size')
                if not directory:
                    stream = archive.extractfile(item)
                    require(stream is not None, 'Missing member bytes')
                    files[item.name] = stream.read(item.size + 1)
                    require(len(files[item.name]) == item.size, 'Truncated member')
    except (tarfile.TarError, OSError, EOFError) as exc:
        raise SealError('Invalid TAR framing') from exc
    require(tuple(names) == ORDER, 'Missing archive members')
    manifest = validate_files(files, pins, now)
    require(encode(files) == data, 'Noncanonical USTAR framing/extension/trailing bytes')
    return {'archive_sha256': sha(data), 'archive_bytes': len(data),
            'manifest_sha256': pins['manifest_sha256'], 'head': pins['head'], 'tree': pins['tree'],
            'expiry': manifest['expiry'], 'files': len(files), 'extracted': False, 'runtime_eligible': False}


def inspect_archive(archive, expected_archive_sha256, pins, now):
    path = Path(archive)
    parent = open_directory(path.parent)
    try:
        data, _ = read_pinned(parent, path.name)
        return inspect_bytes(data, expected_archive_sha256, pins, now)
    finally:
        os.close(parent)


def seal_prepared(root, output, pins, now):
    """Create one new outer0444 seal; no overwrite, restoration or source repair."""
    root, output = Path(root), Path(output)
    require(output.is_absolute() and root.is_absolute() and root not in output.parents,
            'Seal must be outside prepared inputs')
    validate_pins(pins, now)
    require(str(root) == pins['scope']['taskRoot'] + '/prepared', 'Prepared root binding mismatch')
    files, before = read_prepared(root)
    validate_files(files, pins, now)
    data = encode(files)
    digest = sha(data)
    result = inspect_bytes(data, digest, pins, now)
    again, after = read_prepared(root)
    require(before == after and files == again, 'Prepared inputs changed before sealing')
    parent = open_directory(output.parent)
    try:
        fd = os.open(output.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=parent)
        try:
            view = memoryview(data)
            while view:
                count = os.write(fd, view)
                require(count > 0, 'Short seal write')
                view = view[count:]
            os.fsync(fd)
            os.fchmod(fd, 0o444)  # This descriptor was exclusively created above.
            os.fsync(fd)
            require(identity(os.fstat(fd)) == identity(os.stat(output.name, dir_fd=parent, follow_symlinks=False)),
                    'Seal output identity changed')
        finally:
            os.close(fd)
        saved, _ = read_pinned(parent, output.name)
        require(saved == data, 'Saved seal changed')
        check = open_directory(output.parent)
        try:
            require(identity(os.fstat(check)) == identity(os.fstat(parent)), 'Seal parent path changed')
        finally:
            os.close(check)
        return result
    finally:
        os.close(parent)
