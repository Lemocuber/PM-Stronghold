"""Package the complete port, pinned upstream code and the Spine runtime sources."""
import hashlib
import json
import posixpath
import subprocess
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from bundle import public_catalog
from prepare import ARCHIVE,BUILD,DIGEST,NOTICES,PREFIX,ROOT,safe_path

def project_files():
    # Never walk the working directory for source files. An extracted release
    # carries the original list so it can be repackaged without a Git checkout.
    if (ROOT/'.git').exists():
        paths=subprocess.check_output(['git','ls-files','-z','--','src','web','scripts',
            'localization','tests','server/test',':(top,glob)server/*.mjs'],cwd=ROOT)
        names=paths.decode('utf-8').rstrip('\0').split('\0')
    else:
        names=(ROOT/'SOURCE-FILES.txt').read_text(encoding='utf-8').splitlines()
    files={}
    for rel in names:
        path=safe_path(rel)
        p=ROOT/path
        if (not rel.startswith(('src/','web/','scripts/','localization/','tests/','server/test/'))
                and not (path.parent.as_posix()=='server' and path.suffix=='.mjs')):
            raise ValueError('Unexpected source location '+rel)
        if (p.resolve()!=p or any(part.startswith('.') for part in path.parts) or
                path.suffix not in {'.cs','.js','.mjs','.cjs','.py','.css','.csv','.ps1','.json'}):
            raise ValueError('Unexpected source '+rel)
        files[rel]=p.read_bytes()
    if not {'src/Entry.cs','web/party.js','scripts/source.py','server/party.mjs'}<=files.keys():
        raise ValueError('Incomplete project source inventory')
    files['SOURCE-FILES.txt']=''.join(rel+'\n' for rel in sorted(files)).encode()
    return files

def write_source():
    name='Stronghold-1.0.0-source'
    manifest,image,cover=public_catalog()
    files=project_files()
    files['pm/catalog.json']=manifest
    files['art/'+image]=cover
    for leaf in ['build.ps1','manifest.xml','README.md','SPEC.md','BACKEND.md','VERIFICATION.md','PORT-NOTICE.md',
                 'server/package.json','server/package-lock.json','build/media.json','build/packed.tsv',*NOTICES]:
        files[leaf]=(ROOT/leaf).read_bytes()
    with ARCHIVE.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=DIGEST:raise ValueError('Unrecognized upstream input')
    with ZipFile(ARCHIVE) as original:
        for info in original.infolist():
            if info.is_dir():continue
            rel=info.filename.removeprefix(PREFIX)
            safe_path(rel)
            if rel.startswith(('server/','shared/','data/')) or rel in NOTICES|{'package.json'}:
                path='server/upstream/'+rel
            elif rel.startswith('public/') and not rel.startswith(('public/assets/','public/fonts/','public/studio/')):
                path='build/stock/'+rel[7:]
            elif rel in {'package-lock.json','README.md','MANIFEST.json'}:path='reference/'+rel
            elif rel.startswith('node_modules/'):
                # Preserve the shipped libraries and licenses outside runtime locations.
                path='reference/vendor/'+rel[13:]
                if rel.startswith('node_modules/@pixi-spine/') and rel.endswith('.mjs.map'):
                    mapping=json.loads(original.read(info))
                    for source,content in zip(mapping['sources'],mapping['sourcesContent'],strict=True):
                        expanded=posixpath.normpath(posixpath.join(posixpath.dirname(path),source))
                        if not expanded.startswith('reference/vendor/@pixi-spine/') or not content:
                            raise ValueError('Invalid source map '+expanded)
                        files[expanded]=content.encode()
            else:continue
            if path in files:raise ValueError('Duplicate path '+path)
            data=original.read(info)
            if path.startswith(('build/stock/','server/upstream/')) and (ROOT/path).read_bytes()!=data:
                raise ValueError('Unexpected upstream edit '+path)
            files[path]=data
    runtime=[s for s in files if s.startswith('reference/vendor/@pixi-spine/') and s.endswith('.ts') and not s.endswith('.d.ts')]
    if len(runtime)<100:raise ValueError('Incomplete Spine sources')
    files['SOURCE.md']=('''# Rebuilding Stronghold 1.0.0

This archive contains the port, the original browser and service source, the
generated game data and the third-party libraries supplied in the upstream
release. The original Spine runtime TypeScript is restored from source maps
under `reference/vendor/@pixi-spine`. Third-party files in `reference` are
for inspection. No install or setup script in that directory is needed.

The matching media plan is included. Run the index and browser commands
in README.md and use build.ps1 -ReuseMedia to reproduce the client without
any downloads. If you have the release parts, run
python3 scripts/delivery.py PATH_TO_PARTS --restore --loose
to verify them and enable the reader tests and local preview.
The original v0.4.2 archive can also be used as described in README.md.
''').encode()
    archive=BUILD/(name+'.zip')
    with ZipFile(archive,'w') as z:
        for rel,blob in sorted(files.items()):
            safe_path(rel)
            entry=ZipInfo(name+'/'+rel,date_time=(2026,1,1,0,0,0))
            entry.create_system=3
            entry.external_attr=0o100644<<16
            z.writestr(entry,blob,compress_type=ZIP_DEFLATED,compresslevel=6)
    with ZipFile(archive) as z:
        if z.testzip() is not None:raise ValueError('Source verification failed')
    print('Source package',len(files),'files including',len(runtime),'Spine source modules',flush=True)
    print(archive,hashlib.sha256(archive.read_bytes()).hexdigest())

if __name__=='__main__':write_source()
