"""Build and verify the PM dev bundle. The large client ZIP travels separately."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
from prepare import ROOT, BUILD, SOURCE, NOTICES

def public_catalog():
    """Allow only the public mode card in source and service archives."""
    def unique(pairs):
        fields=dict(pairs)
        if len(fields)!=len(pairs):
            raise ValueError('Duplicate catalog field')
        return fields
    path=ROOT/'pm/catalog.json'
    if path.is_symlink() or path.resolve()!=path:
        raise ValueError('Expected a local catalog file')
    manifest=path.read_bytes()
    card=json.loads(manifest,object_pairs_hook=unique)
    expected={'id':'stronghold','provider':'lemocuber_stronghold','protocol':2,
              'min':1,'max':4,'requiresClosedShop':False}
    if (not isinstance(card,dict) or set(card)!=set(expected)|{'image','name','description'}
            or any(type(card[k]) is not type(v) or card[k]!=v for k,v in expected.items())):
        raise ValueError('Expected only public Stronghold catalog fields')
    for label in (card['name'],card['description']):
        if (not isinstance(label,dict) or set(label)!={'en','zh'} or
                not all(isinstance(v,str) and v.strip() and '://' not in v for v in label.values())):
            raise ValueError('Expected bilingual catalog text')
    if not isinstance(card['image'],str) or not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*\.png',card['image']):
        raise ValueError('Expected a PNG filename')
    image=ROOT/'art'/card['image']
    if image.resolve()!=image:
        raise ValueError('Expected a local catalog image')
    cover=image.read_bytes()
    if not cover.startswith(b'\x89PNG\r\n\x1a\n') or len(cover)>=4_000_000:
        raise ValueError('Expected a catalog PNG under 4 MB')
    return manifest,card['image'],cover

def archive(files):
    out=io.BytesIO()
    with tarfile.open(fileobj=out,mode='w',format=tarfile.USTAR_FORMAT) as tar:
        for name,content in sorted(files.items()):
            item=tarfile.TarInfo(name)
            item.size=len(content)
            item.mode=0o644
            tar.addfile(item,io.BytesIO(content))
    # Python 3.12 gzip.compress with mtime=0 leaks the build platform into
    # the header. GzipFile writes the portable OS marker on both platforms.
    result=io.BytesIO()
    with gzip.GzipFile(filename='',fileobj=result,mode='wb',compresslevel=6,mtime=0) as compressed:
        compressed.write(out.getbuffer())
    return result.getvalue()

def service_source():
    sources=['control.mjs','content.mjs','game.mjs','party.mjs','peer.mjs','smoke.mjs',
             'package.json','package-lock.json','test/party.test.mjs']
    files={'server/'+name:(ROOT/'server'/name).read_bytes() for name in sources}
    for folder in ['data','shared','server']:
        for p in (SOURCE/folder).rglob('*'):
            if not p.is_file(): continue
            if p.is_symlink() or (p.suffix not in ['.json','.js','.mjs','.md'] and p.name!='release-without-llm'):
                raise ValueError(f'Unexpected upstream file {p}')
            files['server/upstream/'+p.relative_to(SOURCE).as_posix()]=p.read_bytes()
    # No upstream executable entry point, dependency hooks or package scripts are run.
    files['server/upstream/package.json']=b'{"name":"stronghold-protocol","version":"0.4.2","private":true,"type":"module","license":"GPL-3.0-or-later"}\n'
    for name in NOTICES|{'PORT-NOTICE.md'}:files['server/'+name]=(ROOT/name).read_bytes()
    size=sum(map(len,files.values()))
    if not len(files)<=2048 or size>64*1024*1024:raise ValueError('PM service archive exceeds the upload limit')
    print('Service payload',len(files),'files,',size,'bytes',flush=True)
    return files

def bundle():
    manifest,image,cover=public_catalog()
    version=json.loads((ROOT/'server/package.json').read_bytes())['version']
    files={f'stronghold-server-{version}.tar.gz':archive(service_source()),'catalog.json':manifest,image:cover}
    files['SHA256SUMS']=''.join(hashlib.sha256(data).hexdigest()+'  '+name+'\n' for name,data in sorted(files.items())).encode()
    release='stronghold-'+version
    out=BUILD/(release+'.tar.gz')
    out.write_bytes(archive({release+'/'+name:data for name,data in files.items()}))
    print(out,hashlib.sha256(out.read_bytes()).hexdigest())

if __name__=='__main__':bundle()
