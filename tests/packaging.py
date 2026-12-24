"""Release checks that need no game installation or live services."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import bundle
import source


class PublicInputs(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.enterContext(patch.object(bundle, 'ROOT', self.root))
        self.enterContext(patch.object(source, 'ROOT', self.root))

    def test_catalog_is_display_data_only(self):
        path = self.root / 'pm/catalog.json'
        path.parent.mkdir()
        card = json.loads((ROOT / 'pm/catalog.json').read_bytes())
        image = self.root / 'art' / card['image']
        image.parent.mkdir()
        image.write_bytes(b'\x89PNG\r\n\x1a\n')
        path.write_text(json.dumps(card))
        self.assertEqual(bundle.public_catalog()[1], card['image'])
        for changes in [{'token': 'example'}, {'endpoints': {}}, {'image': '../test.png'},
                        {'name': {**card['name'], 'extra': 'example'}},
                        {'description': {**card['description'], 'en': 'https://example.org'}}]:
            with self.subTest(fields=list(changes)):
                path.write_text(json.dumps({**card, **changes}))
                with self.assertRaises(ValueError):
                    bundle.public_catalog()
        path.write_text('{"id":"other",' + json.dumps(card)[1:])
        with self.assertRaises(ValueError):
            bundle.public_catalog()

    def test_only_listed_files_enter_source(self):
        public = ['src/Entry.cs', 'web/party.js', 'scripts/source.py', 'server/party.mjs']
        for name in [*public, 'tests/local.mjs', 'server/local.mjs', 'pm/notes.json']:
            path = self.root / name
            path.parent.mkdir(exist_ok=True)
            path.write_text('sample')
        subprocess.run(['git', 'init', '-q', '-b', 'dev'], cwd=self.root, check=True)
        subprocess.run(['git', 'add', '--', *public, 'pm/notes.json'], cwd=self.root, check=True)
        files = source.project_files()
        self.assertEqual(set(files), {*public, 'SOURCE-FILES.txt'})
        (self.root / '.git').rename(self.root / 'fixture-git')
        inventory = self.root / 'SOURCE-FILES.txt'
        inventory.write_bytes(files[inventory.name])
        self.assertEqual(source.project_files(), files)
        with inventory.open('a') as data:
            data.write('pm/notes.json\n')
        with self.assertRaises(ValueError):
            source.project_files()


if __name__ == '__main__':
    unittest.main()
