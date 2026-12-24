"""Write the SHA-256 manifest for a complete, locally verified release."""
import hashlib
from prepare import BUILD

def checksums(version='1.0.0'):
    names=[
        f'Stronghold-Windows-{version}.zip',
        f'Stronghold-{version}.zip',
        'Install-Stronghold.ps1',
        f'Stronghold-{version}-source.zip',
        f'stronghold-{version}.tar.gz',
    ]
    lines=[]
    for leaf in names:
        with (BUILD/leaf).open('rb') as source:
            digest=hashlib.file_digest(source,'sha256').hexdigest()
        lines.append(f'{digest}  {leaf}\n')
    temp=BUILD/'SHA256SUMS.partial'
    temp.write_text(''.join(lines),encoding='ascii',newline='\n')
    temp.replace(BUILD/'SHA256SUMS')
    print('SHA256SUMS covers',len(lines),'files')

if __name__=='__main__':checksums()
