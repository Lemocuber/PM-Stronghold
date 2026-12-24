"""Stage the supplied, pinned release. Never execute setup hooks or fetch content."""
import argparse
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile
import struct
import shutil

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / 'build'
SOURCE = ROOT / 'server/upstream'
CLIENT = BUILD / 'client/Stronghold'
ARCHIVE = ROOT / '.local/asset-resource/Stronghold-Protocol-v0.4.2.zip'
MANIFEST = '90e65bb9101dd2ecbfec16324b34f4aac575f56e48b5b22a3caa6ed4a083a84e'
PREFIX = 'Stronghold-Protocol/'
DIGEST = '05266fd656c7b1fe8f43faddf60480293d34e170576b3deb87faf447a4f4def3'
NOTICES = {'LICENSE', 'NOTICE.md', 'THIRD-PARTY-NOTICES.md'}

def safe_path(filename):
    path = PurePosixPath(filename)
    if path.is_absolute() or '..' in path.parts or '\\' in filename or ':' in filename or path.as_posix()!=filename:
        raise ValueError(f'Unsafe path {filename!r}')
    return path

def stage(archive, media, loose=False):
    with open(archive,'rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    print('Source SHA-256', digest, flush=True)
    if digest != DIGEST:
        raise ValueError('Expected the pinned full release. The selected archive differs.')
    with zipfile.ZipFile(archive) as z:
        doc = z.read(PREFIX + 'MANIFEST.json')
        if hashlib.sha256(doc).hexdigest() != MANIFEST:
            raise ValueError('Unexpected upstream manifest')
        index = json.loads(doc)['files']
        seen = set()
        dest=BUILD/'media'
        if media and loose:
            if dest.exists(): shutil.rmtree(dest)
            dest.mkdir(parents=True)
        if not media:
            for d in (SOURCE, BUILD/'stock'):
                if d.exists(): shutil.rmtree(d)
                d.mkdir(parents=True)
        out = {}
        for i in z.infolist():
            if i.is_dir(): continue
            if not i.filename.startswith(PREFIX): raise ValueError('Unknown directory')
            name = i.filename[len(PREFIX):]
            rel = safe_path(name)
            if name.casefold() in seen: raise ValueError('Duplicate ZIP entry')
            seen.add(name.casefold())
            is_media = name.startswith(('public/assets/', 'public/fonts/'))
            if media != is_media: continue
            if media:
                target = dest/rel.relative_to('public')
            elif name.startswith(('server/', 'shared/', 'data/')) or name in NOTICES or name=='package.json':
                target = SOURCE/rel
            elif name.startswith('public/') and not name.startswith('public/studio/'):
                target = BUILD/'stock'/rel.relative_to('public')
            else:
                continue
            buf = z.read(i)
            sha = hashlib.sha256(buf).hexdigest()
            if name in index and index[name] != {'size':len(buf),'sha256':sha}:
                raise ValueError('Invalid file '+name)
            if not media or loose:
                target.parent.mkdir(exist_ok=True,parents=True)
                target.write_bytes(buf)
            if media:
                out[rel.relative_to('public').as_posix()] = [len(buf),sha]
                if len(out)%10000==0: print(len(out),'media files',flush=True)
            elif name in NOTICES:
                CLIENT.mkdir(exist_ok=True,parents=True)
                (CLIENT/name).write_bytes(buf)
        if media:
            if len(out)!=39429: raise ValueError('Incomplete archive')
            (BUILD/'media.json').write_text(json.dumps(out,separators=(',',':')),encoding='utf-8')
            print('Staged',len(out),'media files', flush=True)
        else:
            print('Staged server, game data, licenses and base browser source', flush=True)

def resources(raw):
    """Read only the byte arrays in our standard .NET resource-v2 container."""
    def u32(i):return struct.unpack_from('<I',raw,i)[0]
    if u32(0)!=0xbeefcace or u32(4)!=1:raise ValueError('Resource signature')
    header=12+u32(8)
    if u32(header)!=2 or u32(header+8)!=0:raise ValueError('Expected built-in resource types')
    count=u32(header+4)
    if not 1<=count<=192:raise ValueError('Resource count')
    offsets=((header+12+7)//8)*8+count*4
    names=offsets+count*4+4
    data=u32(names-4)
    for index in range(count):
        p=names+u32(offsets+index*4)
        length=0
        for shift in range(0,35,7):
            b=raw[p]
            p+=1
            length|=(b&0x7f)<<shift
            if not b&0x80:break
        if length>4096:raise ValueError('Resource name')
        name=raw[p:p+length].decode('utf-16le')
        start=data+u32(p+length)
        if raw[start]!=32:raise ValueError('Expected a binary media file')
        end=start+5+u32(start+1)
        if end>len(raw):raise ValueError('Truncated resource')
        yield name,raw[start+5:end]

def from_client(archive):
    # This mode accompanies the source ZIP. Never load a compiled client.
    if not (SOURCE/'server').is_dir() or not (BUILD/'stock').is_dir():
        raise ValueError('Extract the source package first')
    index=json.loads((BUILD/'media.json').read_bytes())
    if len(index)!=39429:raise ValueError('Incomplete media inventory')
    with zipfile.ZipFile(archive) as z:
        for entry in z.infolist():
            if not entry.filename.startswith('Stronghold/Content/') or not entry.filename.endswith('.resources'):continue
            if entry.file_size>64_000_000:raise ValueError('Unexpected resource size')
            for name,blob in resources(z.read(entry)):
                rel=safe_path(name)
                if index.pop(name,None)!=[len(blob),hashlib.sha256(blob).hexdigest()]:
                    raise ValueError('Unexpected packaged content '+name)
                out=BUILD/'media'/rel
                out.parent.mkdir(parents=True,exist_ok=True)
                out.write_bytes(blob)
    if index:raise ValueError('Incomplete client archive')
    CLIENT.mkdir(parents=True,exist_ok=True)
    for name in NOTICES|{'PORT-NOTICE.md'}:shutil.copyfile(ROOT/name,CLIENT/name)
    print('Recovered and verified 39429 media files from client')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--archive',type=Path,default=ARCHIVE)
    p.add_argument('--client',type=Path,help='With the source release, restore only the matching media from a built client')
    p.add_argument('--loose',action='store_true',help='Also write media under build/media for the browser preview')
    p.add_argument('--only',choices=['source','media'])
    args=p.parse_args()
    if args.client:
        from_client(args.client)
        raise SystemExit(0)
    if args.only!='media':
        stage(args.archive,False)
        shutil.copyfile(ROOT/'PORT-NOTICE.md',CLIENT/'PORT-NOTICE.md')
    if args.only!='source': stage(args.archive,True,args.loose)
