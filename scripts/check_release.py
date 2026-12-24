"""Exercise the exact PM upload in a disposable Linux installation."""
from pathlib import Path
import argparse
import hashlib
import hmac
import os
import secrets
import socket
import subprocess
import tarfile
import tempfile
import time
from prepare import BUILD

def unpack(path,folder):
    with tarfile.open(path,'r:gz') as archive:
        members=archive.getmembers()
        if len(members)>2048 or sum(s.size for s in members)>64*1024*1024:
            raise ValueError('Oversized PM archive')
        if any(not m.isfile() for m in members) or len(set(m.name for m in members))!=len(members):
            raise ValueError('Expected regular files with distinct names')
        archive.extractall(folder,filter='data')

def check(path,offline):
    with tempfile.TemporaryDirectory(prefix='stronghold-release-') as tmp:
        root=Path(tmp)
        unpack(path,root)
        outer,=root.iterdir()
        sums=(outer/'SHA256SUMS').read_text().splitlines()
        if sorted(p.name for p in outer.iterdir())!=sorted(['SHA256SUMS']+[s[66:] for s in sums]):
            raise ValueError('Incomplete outer manifest')
        for line in sums:
            leaf=line[66:]
            if Path(leaf).name!=leaf or line[64:66]!='  ' or not hmac.compare_digest(hashlib.sha256((outer/leaf).read_bytes()).hexdigest(),line[:64]):
                raise ValueError('Release checksum failed')
        inner,=outer.glob('stronghold-server-*.tar.gz')
        unpack(inner,root)
        server=root/'server'
        subprocess.run(['npm','ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund']+(['--offline'] if offline else []),cwd=server,check=True)
        subprocess.run(['npm','test'],cwd=server,check=True,timeout=160)
        token=root/'control.token'
        with open(os.open(token,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),'w') as stream:
            stream.write(secrets.token_hex(32)+'\n')
        with socket.socket() as sock:
            sock.bind(('127.0.0.1',0))
            port=sock.getsockname()[1]
        env=dict(os.environ,PARTY_BIND='127.0.0.1',PARTY_PORT=str(port),PARTY_TOKEN_FILE=str(token))
        for field in ['PARTY_CONTROL_URL','PARTY_PLAY_URL','PARTY_SPKI_SHA256']:env.pop(field,None)
        process=subprocess.Popen(['node','party.mjs'],cwd=server,env=env)
        try:
            for _ in range(180):
                if process.poll() is not None: raise RuntimeError('Service exited before listening')
                try:
                    with socket.create_connection(('127.0.0.1',port),.15):break
                except OSError: time.sleep(.1)
            else:raise TimeoutError('Service did not start')
            base=f'ws://127.0.0.1:{port}'
            env.update(PARTY_PLAY_URL=base+'/play',PARTY_CONTROL_URL=base+'/operate')
            subprocess.run(['node','smoke.mjs'],cwd=server,env=env,check=True,timeout=45)
        finally:
            process.terminate()
            try: process.wait(timeout=12)
            except subprocess.TimeoutExpired: process.kill();process.wait();raise
        if process.returncode:raise RuntimeError('Unclean server shutdown')
    print('PASS archives, installation, server, smoke and clean shutdown')

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('archive',nargs='?',type=Path,default=BUILD/'stronghold-1.0.0.tar.gz')
    p.add_argument('--offline',action='store_true')
    args=p.parse_args()
    check(args.archive,args.offline)
