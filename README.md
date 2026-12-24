# PM-Stronghold

Port of `sganggs/Stronghold-Protocol` as a Probably Stolen Mod

## Stronghold Protocol for Probably Multiplayer

A local Windows client and a Linux Party service for one to four human players.
Version 1.0.0 adapts Stronghold Protocol v0.4.2. It uses the original browser UI,
PixiJS, Spine, Three.js and JavaScript combat engine in Steam HTML Surface.
The Party service keeps the economy, choices, timers, result checks and fallback
simulation. PM provides the room, identities, access tickets, stickers and return path.

This repository covers the open-source Stronghold port. Probably Multiplayer
is a separate closed-source mod. The build and local tests use Stronghold's own
code and test fixtures. Playing through PM requires the installed PM mod.

## Play

1. Close Probably Stolen. Extract **Stronghold-Windows-1.0.0.zip** into a temporary
   directory. Keep `Install-Stronghold.ps1` beside `Stronghold-1.0.0.zip`. Run
   the script from PowerShell in that directory. If Steam library
   detection fails, supply `-GameDir` with the folder containing Probably Stolen.exe.

   ```powershell
   .\Install-Stronghold.ps1
   ```

2. In the game's Mods menu enable **Probably Multiplayer** and **卫戍协议 |
   Stronghold Protocol**. Review the network and Steam capabilities and restart.
   The older Surface test mod is unnecessary.
3. **F6** or the **Stronghold** main-menu button opens the local command
   center. Pick a revision, edit loadouts and view records. Back or F6 closes it.
   This screen works without a Party connection.
4. When the Stronghold service is provisioned on a PM route, use **PM Parties**,
   choose **Stronghold Protocol** and ready up. The room opens directly in
   Stronghold once the seats connect. Everyone can suggest a revision or
   difficulty. Changes require unanimous approval and reset confirmations.
   Solo can also use co-op rules with one seat. Press Start or Ready up.
5. Play the original briefing, strategy draft and defense. Use the sticker button
   for PM reactions. In the shop, click an operator and confirm the purchase.
   Drag a unit from the bench to deploy it. Space toggles Ready. The exit icon
   opens the return confirmation during play. Leaving releases the seat permanently.

Both halves of Seasons 1, 2 and 3 are included. Season 3 Part 2 is the default.
PM uses the game language for the command center and supplies the language on launch.
The client has no asset source setting, downloads, repair queue, account login, bot
seats, AI takeover, spectator entry, reconnects or plugin installation.

## Files and updates

The installer verifies the pinned client ZIP and puts the six client files, including
`Stronghold.dll` and the notices, in `Mods/Stronghold`. It puts 446 indexed media
resources and a catalog in the mod's private data folder under `Media/0.4.2/Content`.
Both parts are in one download. Media is loaded on demand, with a 64 MiB resource
cache per view. The mod verifies each resource against the hashes embedded in the DLL.
The loader still scans and fingerprints the installed mod normally.

The download is 1.20 GB. Allow space for a second copy of the client ZIP
while extracting, about 1.6 GiB for the installed mod and media, and any
backups you keep. The extracted installer folder can be removed after setup.

The private folder on Windows is

```text
%USERPROFILE%\AppData\LocalLow\Questing Goose Studio\Probably Stolen\ModData\lemocuber_stronghold
```

- Settings, loadouts and match records live in `profile-v1.json` on this device.
  Updating the mod leaves that file in place. Back it up while the game is closed.
- Exports create timestamped files in `export/`. To import, put a JSON export
  in `import/` as `loadout.json`, `ownership.json`, `diy.json` or `records.json`
  and use the matching import control. The page only has access to these fixed slots.
- If the media or client is incomplete, close the game and run the matching
  installer again. It compares existing media with every entry in the release
  and reuses identical packs. It keeps the previous mod in the game's
  `ModBackups` folder. If any content needs replacing, it backs up the previous
  media under `Media/backup-*`.
- To uninstall, disable the mod and exit the game. Remove `Mods/Stronghold`
  and its private `Media` folder. Keep `profile-v1.json` for a later installation.
- The inner ZIP is also a complete mod folder for staging. Placing all media
  inside the mod folder increases the game's synchronous startup checks. Use the
  Windows installer for local play.

## Service

Use Node.js 24 on Linux. Run from the service's `server/` directory.

```sh
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
npm test
node party.mjs
```

Supply `PARTY_TOKEN_FILE` as an owner-only regular file owned by the service user,
containing 64 lowercase hexadecimal characters. Set `PARTY_BIND` and `PARTY_PORT`.
The local defaults are `127.0.0.1` and `19347`. Keep the authenticated control
endpoint `/operate` private. Expose only `/play` to players over WSS. Gameplay protocol
2 requires provider `lemocuber_stronghold` and ID `stronghold`. The service needs
no database, asset host or writable runtime files. SIGINT and SIGTERM end active
rounds and close workers. A restart loses in-memory matches. No scores are sent to PM.

Hosted play requires registration in the PM Party catalog. Installing a
local copy lets you open the command center independently.

## Branches

Use `dev` for ongoing work. Each approved release is squashed into a single
commit on `main`, with at most three releases per day.

## Build from source

Build prerequisites are Python 3.12 or newer, Node.js 24, PowerShell 7.4 or newer,
the Windows game with its Managed assemblies, and PM at runtime. Use a native Linux
filesystem for server tests with cold worker starts. Windows-mounted paths under
WSL can introduce long per-file delays. Scripts never run upstream install hooks.

For a Git checkout, start with the full upstream archive described below.
The checkout excludes extracted upstream files, media, release artifacts and
private deployment notes. To package the service, supply a catalog image under
4,000,000 bytes at `art/stronghold-1.0.0.png`, as named in `pm/catalog.json`.
The client build does not need the catalog image.

With the corresponding source ZIP, place the matching inner client ZIP one
directory above its extracted source folder. Reconstruct the media from that ZIP.

```sh
python3 scripts/prepare.py --client ../Stronghold-1.0.0.zip
```

Alternatively, place the supplied full v0.4.2 release at
`.local/asset-resource/Stronghold-Protocol-v0.4.2.zip` and run
`python3 scripts/prepare.py`. The pinned input SHA-256 is
`05266fd656c7b1fe8f43faddf60480293d34e170576b3deb87faf447a4f4def3`.
Use `--loose` to also stage ordinary media for the optional browser preview.
Keep the archive out of version control. Continue from the project root.

```sh
node scripts/index.mjs build/generated
python3 scripts/client.py
python3 scripts/bundle.py
python3 scripts/check_release.py
```

In PowerShell 7 on Windows, supply the installed game directory.

```powershell
$env:PROBABLY_STOLEN_GAME_DIR = 'D:\Apps\Steam\steamapps\common\Probably Stolen'
.\build.ps1
```

The build checks all original names, lengths, digests and resource round trips,
embeds the site, compiles against the game, checks ModScanner capabilities,
then verifies every client ZIP entry. `-CheckOnly` skips packaging and
`-ReuseMedia` reuses an existing staged catalog. `-Install` also installs the
verified build when the game is closed. The raw upstream ZIP is needed only
for creating a fresh corresponding-source archive with `scripts/source.py`.

Create the Windows download after the PowerShell build. To cut a fresh release
from the original archive, also create the matching source ZIP and checksum list.
Use a reviewed Git checkout for packaging. The source packager selects tracked
project files and reads their working copies. An extracted source release uses
its bundled `SOURCE-FILES.txt` inventory. Keep local integration scripts and
deployment settings outside these inputs.

```sh
python3 scripts/windows.py
python3 scripts/source.py
python3 scripts/checksums.py
```

## Checks

- `node tests/preview.mjs 0 zh` opens a local command-center preview URL.
  Use `1` to `4` for a local Party with synthetic PM tickets, and `en` for
  English. Run the server dependency install above first. Stop with Ctrl+C.
- With Playwright Core and its Chromium available to Node,
  `node tests/inspect.cjs 1 en tests/lobby.cjs` exercises all revisions and
  `node tests/inspect.cjs 4 zh tests/lobby.cjs` checks a vote, co-op and an
  individual return. `PM_TEST_LOW=1 node tests/inspect.cjs 1 en tests/round.cjs`
  plays through a real match to settlement and checks the local record.
  `PM_TEST_LOW=1 node tests/inspect.cjs 2 en tests/deploy.cjs` uses two browsers
  and tests purchasing, dragging, facing and combat with a deployed operator.
  `node tests/inspect.cjs 0 en tests/profile.cjs` edits the roster and checks JSON
  export, import and reopening with a temporary profile.
  `node tests/inspect.cjs 1 en tests/settle.cjs` checks the results layout at
  1920 and 960 pixels wide. Use `zh` to repeat it in Chinese.
- `node tests/pm.mjs` checks the catalog against the client and service, then
  launches one and four synthetic seats on loopback and verifies their return.
- `python3 tests/packaging.py` checks the public catalog and source package
  boundaries with temporary fixtures.
- `tests/loader.ps1` runs the public game fingerprint and scan in an isolated
  Mono process. Supply `-Python` for a Windows Python executable and `-Folder`
  for the candidate mod directory. `-ContentRoot` tests the compiled media reader.
  Use `-Party` on the small installed mod directory for a loopback match in Mono.
- `tests/installed.ps1` verifies the outer download and compares all 453 client
  entries with the installed copy. `tests/tls.ps1` exercises the DLL's TLS
  callback with a temporary in-memory certificate on loopback. Tests that
  launch a server in Windows accept `-Node` for a Windows Node.js executable.
- `tests/installer.ps1` tests the installer on a temporary directory of tiny
  text files, including code-only updates, missing packs and same-size changes.
- `tests/surface.ps1` drives the built DLL in Steam HTML Surface with the game
  closed. Pass `-Offline` for the command center or `-Finish` to continue
  through settlement and return. Steam may briefly display
  Spacewar during the muted test. No game save is opened.
- `scripts/check_release.py` verifies the service bundle in a temporary Linux
  folder, installs locked dependencies, runs tests, launches the service,
  exercises authenticated smoke and checks shutdown. `--offline` uses npm's cache.

See [SPEC.md](SPEC.md), [BACKEND.md](BACKEND.md) and [VERIFICATION.md](VERIFICATION.md)
for behavior, sizing and local verification. The original browser probe is kept
separately in the development workspace.

## Attribution

This is an unofficial, noncommercial fan adaptation. See
[PORT-NOTICE.md](PORT-NOTICE.md), [NOTICE.md](NOTICE.md), [LICENSE](LICENSE)
and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The source package includes
the port, original game service and browser code, generated data and the
corresponding Spine runtime sources.
