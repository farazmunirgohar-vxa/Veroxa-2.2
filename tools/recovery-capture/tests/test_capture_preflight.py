"""Synthetic, no-runner regressions for the real legacy capture entry point."""
import importlib
import inspect
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import worker_invocation_capture as capture


def binding(root):
    return {
        'candidate_binding': str(root / 'candidate.json'),
        'candidate_binding_sha256': 'a' * 64,
        'cwd': str(root),
        'execution_dispatch': str(root / 'dispatch.json'),
        'execution_dispatch_sha256': 'b' * 64,
        'python': '/usr/bin/python3',
        'runner': str(root / 'never_run.py'),
        'timeout_seconds': 2100,
    }


class PreflightTests(unittest.TestCase):
    def test_valid_legacy_binding_stops_before_every_callback(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            callbacks = {name: Mock(side_effect=AssertionError('must not run'))
                         for name in ('popen_factory', 'monotonic_ns',
                                      'wall_clock', 'rusage_reader')}
            with self.assertRaises(capture.UnsupportedContainmentError):
                capture.capture_no_shell(binding(root), **callbacks)
            for callback in callbacks.values():
                callback.assert_not_called()
            self.assertEqual(list(root.iterdir()), [])

    def test_does_not_create_or_rewrite_existing_marker_or_budget(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            sentinel = root / 'budget.json'
            sentinel.write_bytes(b'{"used":1,"remaining":0}')
            with self.assertRaises(capture.UnsupportedContainmentError):
                capture.capture_no_shell(binding(root))
            self.assertEqual(sentinel.read_bytes(), b'{"used":1,"remaining":0}')
            self.assertEqual({p.name for p in root.iterdir()}, {'budget.json'})

    def test_invalid_binding_still_rejected(self):
        with patch.object(capture, 'require_aggregate_containment') as gate:
            with self.assertRaises(ValueError):
                capture.capture_no_shell({})
            gate.assert_not_called()

    def test_legacy_signature_retained(self):
        params = inspect.signature(capture.capture_no_shell).parameters
        self.assertEqual(list(params), ['binding', 'popen_factory', 'monotonic_ns',
                                        'wall_clock', 'rusage_reader'])
        for name in list(params)[1:]:
            self.assertEqual(params[name].kind, inspect.Parameter.KEYWORD_ONLY)

    def test_no_fallback_if_gate_is_accidentally_replaced(self):
        process = Mock(side_effect=AssertionError('must not run'))
        with patch.object(capture, 'require_aggregate_containment', return_value=None):
            with self.assertRaises(capture.UnsupportedContainmentError):
                capture.capture_no_shell(binding(Path('/synthetic')), popen_factory=process)
        process.assert_not_called()

    def test_import_is_inert(self):
        with patch('subprocess.Popen') as process:
            importlib.reload(capture)
            process.assert_not_called()
        importlib.reload(capture)

    def test_no_resource_module_fails_closed(self):
        with patch.dict(sys.modules, {'resource': None}):
            importlib.reload(capture)
            with self.assertRaises(capture.UnsupportedContainmentError):
                capture.capture_no_shell(binding(Path('/synthetic')))
        importlib.reload(capture)

    def test_unknown_override_cannot_enable_execution(self):
        with self.assertRaises(TypeError):
            capture.capture_no_shell(binding(Path('/synthetic')), allow_uncontained=True)


if __name__ == '__main__':
    unittest.main()
