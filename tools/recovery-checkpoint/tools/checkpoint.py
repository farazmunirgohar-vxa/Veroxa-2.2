#!/usr/bin/env python3
"""Exact local snapshots. Never establishes remote publication or durability."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import stat
import zipfile

MANIFEST = 'CHECKPOINT-MANIFEST.json'
SCHEMA = 'veroxa.local-checkpoint/v1'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True) + '\n').encode()


def relative(name):
    if not isinstance(name, str) or not name or '\\' in name or '\0' in name:
        raise ValueError('Invalid relative path')
    path = PurePosixPath(name)
    if path.is_absolute() or path.as_posix() != name or not path.parts or '..' in path.parts:
        raise ValueError('Invalid relative path')
    return name


def no_symlinks(path):
    path = Path(path).absolute()
    if any(part.is_symlink() for part in (path, *path.parents)):
        raise ValueError('Symlinked paths are not supported')
    return path


def validate(payload):
    if MANIFEST not in payload:
        raise ValueError('Missing manifest')
    manifest = json.loads(payload[MANIFEST])
    if not isinstance(manifest, dict) or set(manifest) != {'schema', 'files'}:
        raise ValueError('Invalid manifest')
    if manifest['schema'] != SCHEMA or canonical(manifest) != payload[MANIFEST]:
        raise ValueError('Noncanonical or unsupported manifest')
    rows = manifest['files']
    if not isinstance(rows, list) or not rows:
        raise ValueError('Empty or invalid file set')
    names = []
    for row in rows:
        if not isinstance(row, dict) or set(row) != {'path', 'bytes', 'sha256'}:
            raise ValueError('Invalid file entry')
        name = relative(row['path'])
        names.append(name)
        data = payload.get(name)
        if name == MANIFEST or data is None or type(row['bytes']) is not int:
            raise ValueError('Missing or invalid file')
        if len(data) != row['bytes'] or digest(data) != row['sha256']:
            raise ValueError('File differs from manifest: ' + name)
    if names != sorted(set(names)) or set(payload) != set(names) | {MANIFEST}:
        raise ValueError('Duplicate, unsorted or unexpected files')
    for name in payload:
        if any(parent.as_posix() in payload for parent in PurePosixPath(name).parents if parent.parts):
            raise ValueError('Conflicting file and directory paths')
    return manifest


def snapshot(root, names, output):
    root = no_symlinks(root)
    output = no_symlinks(output)
    if not root.is_dir() or not names or len(names) != len(set(names)):
        raise ValueError('Choose an existing root and explicit unique files')
    payload = {}
    for name in sorted(names):
        relative(name)
        path = no_symlinks(root / name)
        if name == MANIFEST or not path.is_file():
            raise ValueError('Choose regular non-manifest files')
        payload[name] = path.read_bytes()
    payload[MANIFEST] = canonical({'schema': SCHEMA, 'files': [
        {'path': name, 'bytes': len(data), 'sha256': digest(data)} for name, data in payload.items()]})
    validate(payload)
    with output.open('xb') as handle:
        with zipfile.ZipFile(handle, 'w', compression=zipfile.ZIP_STORED) as archive:
            for name, data in sorted(payload.items()):
                info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
                info.external_attr = (stat.S_IFREG | 0o644) << 16
                archive.writestr(info, data)
    verify_archive(output)
    return digest(output.read_bytes())


def verify_archive(path):
    payload = {}
    with zipfile.ZipFile(no_symlinks(path)) as archive:
        for entry in archive.infolist():
            relative(entry.filename)
            mode = entry.external_attr >> 16
            if entry.filename in payload or entry.is_dir() or not stat.S_ISREG(mode):
                raise ValueError('Duplicate or unsupported archive entry')
            payload[entry.filename] = archive.read(entry)
    validate(payload)
    return payload


def verify_directory(root):
    root = no_symlinks(root)
    if not root.is_dir():
        raise ValueError('Missing directory')
    payload = {}
    for path in root.rglob('*'):
        no_symlinks(path)
        if path.is_file():
            payload[path.relative_to(root).as_posix()] = path.read_bytes()
        elif not path.is_dir():
            raise ValueError('Unsupported filesystem entry')
    return validate(payload)


def restore(archive, destination):
    payload = verify_archive(archive)
    destination = no_symlinks(destination)
    if destination.exists():
        raise ValueError('Restore destination must not exist')
    destination.mkdir()
    for name, data in payload.items():
        path = destination / name
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open('xb') as handle:
            handle.write(data)
    return verify_directory(destination)


def status(archive):
    verify_archive(archive)
    return {'publication_state': 'UNPUBLISHED', 'dependent_work_allowed': False,
            'remote_authenticity': 'NOT_ESTABLISHED', 'archive_sha256': digest(Path(archive).read_bytes())}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    create = commands.add_parser('snapshot')
    create.add_argument('--root', required=True)
    create.add_argument('--output', required=True)
    create.add_argument('files', nargs='+')
    for command in ('verify', 'status'):
        commands.add_parser(command).add_argument('archive')
    unpack = commands.add_parser('restore')
    unpack.add_argument('archive')
    unpack.add_argument('destination')
    commands.add_parser('verify-directory').add_argument('directory')
    args = parser.parse_args()
    if args.command == 'snapshot':
        result = {'local_archive_sha256': snapshot(args.root, args.files, args.output)}
    elif args.command == 'verify':
        verify_archive(args.archive)
        result = {'local_archive_verified': True}
    elif args.command == 'restore':
        restore(args.archive, args.destination)
        result = {'local_clean_restore_verified': True}
    elif args.command == 'verify-directory':
        verify_directory(args.directory)
        result = {'local_directory_verified': True}
    else:
        result = status(args.archive)
    result.update({'publication_state': 'UNPUBLISHED', 'dependent_work_allowed': False})
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    main()
