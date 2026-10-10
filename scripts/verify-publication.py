#!/usr/bin/env python3
"""Local fail-closed identity gate; no network, archive extraction, or publication.

Snapshot only a committed, clean source directory and its existing dist/. Keep the
receipt outside that directory, bind its hash to review, and verify immediately
before a separately authorized publication. This does not attest that tests ran.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import stat
import subprocess
import sys
import tarfile

SCHEMA = 'veroxa.publication-integrity/v1'


class GateError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise GateError(message)


def safe_path(value):
    require(isinstance(value, str) and value and '\\' not in value and '\0' not in value,
            'Invalid path')
    path = PurePosixPath(value)
    require(not path.is_absolute() and '..' not in path.parts and str(path) == value
            and value != '.', 'Unsafe or noncanonical path: ' + value)
    return path


def file_path(root, relative):
    path = safe_path(relative)
    current = root
    for part in path.parts:
        current = current / part
        require(not current.is_symlink(), 'Symlink prohibited: ' + relative)
    require(current.is_file(), 'Missing regular file: ' + relative)
    return current


def digest_stream(stream):
    result = hashlib.sha256()
    while chunk := stream.read(1024 * 1024):
        result.update(chunk)
    return result.hexdigest()


def record(root, relative):
    path = file_path(root, relative)
    info = path.stat()
    require(stat.S_ISREG(info.st_mode), 'Nonregular file: ' + relative)
    with path.open('rb') as stream:
        digest = digest_stream(stream)
    return {'path': relative, 'sha256': digest, 'bytes': info.st_size,
            'executable': bool(info.st_mode & 0o111)}


def git(root, *args):
    result = subprocess.run(['git', '-C', str(root), *args], capture_output=True, check=False)
    require(result.returncode == 0, 'Git source check failed: ' + ' '.join(args))
    return result.stdout


def capture(root):
    require(root.is_dir(), 'Source root missing')
    commit = git(root, 'rev-parse', 'HEAD').decode().strip()
    prefix = git(root, 'rev-parse', '--show-prefix').decode().strip().rstrip('/')
    git(root, 'diff', '--quiet', 'HEAD', '--', '.')
    require(not git(root, 'ls-files', '--others', '--exclude-standard', '-z', '--', '.'),
            'Untracked source exists; commit or explicitly exclude it before freezing')
    paths = sorted(git(root, 'ls-files', '-z', '--', '.').decode('utf-8').rstrip('\0').split('\0'))
    require(paths and all(paths), 'No committed source files')
    require(not any(p == 'dist' or p.startswith('dist/') for p in paths),
            'Generated dist must not be tracked source')
    source = [record(root, path) for path in paths]
    # Compare actual bytes/modes to HEAD, independent of Git stat caches,
    # assume-unchanged/skip-worktree flags, and core.filemode settings.
    tree = {}
    for entry in git(root, 'ls-tree', '-rz', 'HEAD', '--', '.').split(b'\0'):
        if not entry:
            continue
        metadata, name = entry.split(b'\t', 1)
        mode, kind, blob = metadata.decode().split(' ')
        require(kind == 'blob' and mode in ('100644', '100755'), 'Nonregular committed source')
        tree[name.decode('utf-8')] = (mode, blob)
    require(set(tree) == set(paths), 'Index differs from committed source file set')
    for row in source:
        mode, blob = tree[row['path']]
        data = git(root, 'cat-file', 'blob', blob)
        require(hashlib.sha256(data).hexdigest() == row['sha256'] and
                len(data) == row['bytes'] and (mode == '100755') == row['executable'],
                'Source differs from committed blob/mode: ' + row['path'])
    dist = root / 'dist'
    require(dist.is_dir() and not dist.is_symlink(), 'Missing regular dist directory')
    builds = []
    for directory, dirs, files in os.walk(dist, followlinks=False):
        for name in dirs + files:
            path = Path(directory) / name
            require(not path.is_symlink(), 'Build symlink prohibited: ' + str(path.relative_to(root)))
        builds.extend(str((Path(directory) / name).relative_to(root)) for name in files)
    require(builds, 'Empty build')
    return {'schema': SCHEMA, 'source_commit': commit, 'source_root': prefix,
            'source': source, 'build': [record(root, path) for path in sorted(builds)]}


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, 'Duplicate JSON key: ' + key)
        result[key] = value
    return result


def load_manifest(path):
    manifest = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_object)
    require(isinstance(manifest, dict) and set(manifest) ==
            {'schema', 'source_commit', 'source_root', 'source', 'build'}, 'Invalid receipt fields')
    require(manifest['schema'] == SCHEMA, 'Unknown receipt schema')
    require(isinstance(manifest['source_commit'], str) and
            re.fullmatch('[0-9a-f]{40}', manifest['source_commit']), 'Invalid source commit')
    require(isinstance(manifest['source_root'], str), 'Invalid source root')
    if manifest['source_root']:
        safe_path(manifest['source_root'])
    for group in ['source', 'build']:
        rows = manifest[group]
        require(isinstance(rows, list) and rows, 'Empty or invalid ' + group + ' manifest')
        paths = []
        for row in rows:
            require(isinstance(row, dict) and set(row) == {'path', 'sha256', 'bytes', 'executable'},
                    'Invalid file record')
            path = str(safe_path(row['path']))
            require((path.startswith('dist/')) == (group == 'build'), 'Invalid file group: ' + path)
            require(isinstance(row['sha256'], str) and re.fullmatch('[0-9a-f]{64}', row['sha256']),
                    'Invalid digest')
            require(type(row['bytes']) is int and row['bytes'] >= 0, 'Invalid byte count')
            require(type(row['executable']) is bool, 'Invalid executable mode')
            paths.append(path)
        require(paths == sorted(set(paths)), 'Manifest paths must be unique and sorted')
    return manifest


def verify_archive(archive_path, rows):
    expected = {row['path']: row for row in rows}
    seen = set()
    file_paths = set()
    with tarfile.open(archive_path, 'r:*') as archive:
        for member in archive:
            name = member.name.rstrip('/') if member.isdir() else member.name
            path = str(safe_path(name))
            require(path == 'dist' or path.startswith('dist/'), 'Unexpected archive path: ' + path)
            require(path not in seen, 'Duplicate archive path: ' + path)
            seen.add(path)
            require(not member.issym() and not member.islnk(), 'Archive link prohibited: ' + path)
            require(member.isfile() or member.isdir(), 'Nonregular archive member: ' + path)
            require(not member.mode & 0o7000, 'Special archive permissions prohibited: ' + path)
            if member.isdir():
                require(any(p.startswith(path + '/') for p in expected), 'Unexpected archive directory: ' + path)
                continue
            require(path in expected, 'Extra archive file: ' + path)
            row = expected[path]
            require(member.size == row['bytes'], 'Archive size mismatch: ' + path)
            require(bool(member.mode & 0o111) == row['executable'], 'Archive mode mismatch: ' + path)
            stream = archive.extractfile(member)
            require(stream is not None, 'Unreadable archive member: ' + path)
            with stream:
                require(digest_stream(stream) == row['sha256'], 'Archive hash mismatch: ' + path)
            file_paths.add(path)
    require(file_paths == set(expected), 'Archive is missing expected files')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['snapshot', 'verify'])
    parser.add_argument('--root', required=True, type=Path)
    parser.add_argument('--manifest', required=True, type=Path)
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args(argv)
    root = args.root.resolve()
    require(not args.manifest.resolve().is_relative_to(root), 'Keep the receipt outside source root')
    if args.command == 'snapshot':
        require(args.archive is None, 'Snapshot does not consume an archive')
        manifest = capture(root)
        # Exclusive creation prevents accidentally blessing changed bytes over an accepted receipt.
        with args.manifest.open('x', encoding='utf-8') as target:
            target.write(json.dumps(manifest, indent=2) + '\n')
        print('SNAPSHOT: committed source and existing build; preserve this receipt for independent review')
    else:
        require(args.archive is not None, 'Verify requires --archive')
        manifest = load_manifest(args.manifest)
        current = capture(root)
        require(current == manifest, 'Source identity or complete build differs from frozen receipt')
        verify_archive(args.archive, manifest['build'])
        print('VERIFIED: exact committed source, complete build, and archive bytes/modes. No publication performed.')
    print('receipt_sha256=' + hashlib.sha256(args.manifest.read_bytes()).hexdigest())
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (GateError, OSError, ValueError, UnicodeError, tarfile.TarError) as error:
        print('BLOCKED: ' + str(error), file=sys.stderr)
        sys.exit(1)
