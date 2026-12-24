"""Pair the signed-off client ZIP with its local Windows installation script."""
import hashlib
import shutil
import zipfile
from prepare import BUILD

def digest(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def windows(version='1.0.0'):
    client=BUILD/('Stronghold-'+version+'.zip')
    installer=BUILD/'Install-Stronghold.ps1'
    if digest(client).upper() not in installer.read_text(encoding='utf-8-sig'):
        raise ValueError('Installer hash differs from client')
    hint="""Stronghold Protocol / 卫戍协议

Close Probably Stolen and extract this outer ZIP. Keep the inner ZIP intact
beside Install-Stronghold.ps1. In Windows PowerShell, from that folder, run

    .\\Install-Stronghold.ps1

If the Steam library isn't found, use -GameDir with the folder containing
Probably Stolen.exe. The installer verifies the ZIP and installs the media
into your own Stronghold mod data folder. Manual placement of the whole inner
ZIP's contents in Mods can add about 30 seconds to the game's startup checks.

Enable Probably Multiplayer and Stronghold Protocol from Mods. Restart the
game. F6 opens loadouts and records at the main menu. For a match use PM
Parties on a server offering Stronghold. No asset configuration is needed.

请先关闭游戏，解压外层压缩包。保留内层 ZIP，在同一目录的 Windows
PowerShell 运行 .\\Install-Stronghold.ps1。脚本会校验压缩包并将素材安装至
当前用户的模组数据目录。在模组列表启用深空串门和卫戍协议，重启游戏。
主菜单按 F6 调配干员、查看战绩。联机请从已开放卫戍协议的 PM 派对进入。

Unofficial, noncommercial fan adaptation. See PORT-NOTICE.md, NOTICE.md,
THIRD-PARTY-NOTICES.md and LICENSE inside the client ZIP.
"""
    root='Stronghold-Windows-'+version
    path=BUILD/(root+'.zip')
    with zipfile.ZipFile(path,'w') as package:
        for leaf in ['README.txt',installer.name,client.name]:
            entry=zipfile.ZipInfo(root+'/'+leaf,date_time=(2026,1,1,0,0,0))
            entry.create_system=3  # The external attributes use Unix file modes.
            entry.external_attr=0o100644<<16
            with package.open(entry,'w') as dst:
                if leaf=='README.txt':dst.write(hint.encode('utf-8-sig'))
                else:
                    with (BUILD/leaf).open('rb') as src:shutil.copyfileobj(src,dst,1024*1024)
    with zipfile.ZipFile(path) as package:
        if package.testzip() is not None:raise ValueError('Installer ZIP verification failed')
    print(path,digest(path))

if __name__=='__main__':windows()
