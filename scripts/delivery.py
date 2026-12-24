"""Validate the media release against the port's embedded plan and source inventory."""
import argparse
import hashlib
import json
from pathlib import Path
import zlib

from prepare import BUILD, resources, safe_path

# Change the tag in MediaSource.cs when changing any byte in this delivery plan.
PLAN='6b4ae7bd61a53c36f3057c116156d5e8b2ffa3c63abd03c95716932a2a099ba0'

def sha(data):
    return hashlib.sha256(data).hexdigest()

def verify(directory, restore=False, loose=False):
    manifest=(BUILD/'packed.tsv').read_bytes()
    if sha(manifest)!=PLAN:raise ValueError('Wrong release plan')
    original=json.loads((BUILD/'media.json').read_bytes())
    names=set()
    groups=[]
    for row in manifest.decode().splitlines():
        if row.startswith('@'):
            file,count,digest,part,wire,encoded=row[1:].split('\t')
            groups.append((file,int(count),digest.lower(),int(part),int(wire),encoded.lower(),{}))
        else:
            name,count,digest=row.split('\t')
            safe_path(name)
            if not name.startswith(('assets/','fonts/')) or original.pop(name,None)!=[int(count),digest]:
                raise ValueError('Unexpected media '+name)
            if name.startswith('assets/audio/voice/') and name.split('/')[3] not in ('cn','en'):
                raise ValueError('Unexpected dub')
            groups[-1][-1][name]=(int(count),digest)
    cache=BUILD/'cache/Content'
    if restore:cache.mkdir(parents=True,exist_ok=True)
    sums=[]
    part=0
    body=b''
    offset=0
    for file,count,digest,n,wire,encoded,items in groups:
        if n!=part:
            if n!=part+1 or offset!=len(body):raise ValueError('Invalid part boundary')
            part=n
            leaf=f'Stronghold-Media-{part:02d}.bin'
            body=(directory/leaf).read_bytes()
            sums.append(f'{sha(body)}  {leaf}\n')
            offset=0
        data=body[offset:offset+wire]
        offset+=wire
        if len(data)!=wire or sha(data)!=encoded:raise ValueError('Damaged transfer '+file)
        raw=zlib.decompress(data,-15) if count!=wire else data
        if len(raw)!=count or sha(raw)!=digest:raise ValueError('Damaged resource '+file)
        for name,blob in resources(raw):
            if items.pop(name,None)!=(len(blob),sha(blob)):raise ValueError('Unexpected content '+name)
            names.add(name)
            if loose:
                out=BUILD/'media'/safe_path(name)
                out.parent.mkdir(parents=True,exist_ok=True)
                out.write_bytes(blob)
        if items:raise ValueError('Missing media in '+file)
        if restore:(cache/file).write_bytes(raw)
    if offset!=len(body) or len(names)!=31626 or len(groups)!=351 or part!=25:
        raise ValueError('Incomplete release')
    (BUILD/'MEDIA-SHA256SUMS').write_bytes(''.join(sums).encode())
    print(f'Verified {len(names)} original media files in {len(groups)} packs and {part} release parts')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory',type=Path,nargs='?',default=BUILD/'downloads')
    p.add_argument('--restore',action='store_true',help='Recreate build/cache for build.ps1 -ReuseMedia')
    p.add_argument('--loose',action='store_true',help='Also write ordinary media for browser tests')
    args=p.parse_args()
    verify(args.directory,args.restore,args.loose)
