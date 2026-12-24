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
code and test fixtures. This dev client needs the Party API in **Probably
Multiplayer dev 3.0.3**. PM 3.0.1 and 3.0.2 can show the mode as missing
even when the game has loaded Stronghold.

## Play

1. For a local build, close Probably Stolen and extract **Stronghold-1.0.0.zip**
   into the game's `Mods` directory. The manifest belongs at
   `Mods/Stronghold/manifest.xml`. Replace the previous mod folder as a unit
   so an old `Content` directory cannot slow down the game's startup checks.
   No separate installer is required.
2. Use matching dev builds. Enable **Probably Multiplayer** and **卫戍协议 | Stronghold Protocol**
   in Mods. Review the network and Steam capabilities and restart.
3. Press **F6** on the main menu or enter Stronghold from PM Parties. On first
   use choose **GitHub direct** or **gh-proxy.com** and start the download.
   The proxy is optional and can see your IP address and requested files.
   Press **F6** again to download in the background while the game runs.
   The main-menu button shows progress. Reopen it to see speed and time left,
   or **Pause** to switch sources. If you quit the game, resume from the
   verified packs next time.
4. **F6** opens the seasonal lobby offline. Choose a **Card Operator** at
   bottom right, prepare a loadout, browse the Protocol Database, or check
   achievements and records. The version switch changes the local preview.
   Set English or Chinese voices globally or per operator in audio settings.
5. On a PM route offering Stronghold, ready up in the Party. The preparation
   screen shows each member's progress. Returning to the Party releases your
   seat and lets an active download continue in the background.
   In the waiting room, choose **Change Portrait** on your card to update
   the operator everyone sees. The small avatar below uses your PM skin
   when available. Your name, short ID and skin stay under PM's control.
   Anyone can suggest a revision or difficulty. Changes require unanimous
   approval and reset confirmations. A single player can switch between solo
   and co-op rules. In a group, play begins when everyone is ready.
6. Play the original briefing, strategy draft and defense. Use the sticker button
   for PM reactions. In the shop, click an operator and confirm the purchase.
   Drag a unit from the bench to deploy it. Space toggles Ready. The exit icon
   opens the return confirmation during play. Leaving releases the seat permanently.

Both halves of Seasons 1, 2 and 3 are included. Season 3 Part 2 is the default.
The command center follows the game language. PM supplies the language on launch.
English and Chinese are the only operator dubs. The mod has no separate accounts,
bot seats, AI takeover, spectating, reconnects or plugin installation.

## Files and updates

The mod has six files. The embedded browser, simulation code, rules and media
inventory stay in the DLL. The client downloads only missing game files from
[the pinned media release](https://github.com/Lemocuber/PM-Stronghold/releases/tag/media-v0.4.2-1).
No remote code, account, registry URL or separate extraction step is needed.

The **789.9 MB** download includes English and Chinese voices for everyone.
Allow **1.3 GB** in private storage. Voice playback initially follows the
interface language. You can change it at any time without another download.
Chinese lines cover missing English recordings.

The private folder on Windows is

```text
%USERPROFILE%\AppData\LocalLow\Questing Goose Studio\Probably Stolen\ModData\lemocuber_stronghold
```

- Settings, card operator, loadouts and match records live in `profile-v1.json` on this device.
  Updating the mod leaves that file in place. Back it up while the game is closed.
- Exports create timestamped files in `export/`. To import, put a JSON export
  in `import/` as `loadout.json`, `ownership.json`, `diy.json` or `records.json`
  and use the matching import control. The page only has access to these fixed slots.
- Game files live under `Media/media-v0.4.2-1/Content`. Press **Shift+F6** on
  the main menu for a full verification. Missing or damaged packs can be
  downloaded again. A normal start checks the inventory and verifies each
  pack when read. The browser keeps up to 64 MiB of recently used packs.
- Old development installs with `Media/0.4.2` use a different inventory.
  After the new client works, that old folder may be removed with the game
  closed. The mod leaves old installs and backups untouched.
- To uninstall a local copy, disable the mod and exit the game. Remove
  `Mods/Stronghold` and its private `Media` folder. Keep `profile-v1.json`
  to preserve settings and records.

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
3 requires provider `lemocuber_stronghold` and ID `stronghold`. The service needs
no database, asset host or writable runtime files. SIGINT and SIGTERM end active
rounds and close workers. A restart loses in-memory matches. No scores are sent to PM.

Hosted play requires registration in the PM Party catalog. The game log
prints `Stronghold Party registration confirmed.` only after PM verifies
the provider. If the mode appears to be missing, check the PM build and
that log entry before troubleshooting the media cache. F6 opens the
seasonal lobby independently.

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

The corresponding source ZIP includes the original browser and game code,
media inventory and pinned transfer plan. You can build the client from that
ZIP with `-ReuseMedia` without staging any media. To run the optional media
checks and browser preview, place the matching 25 release files together and
run `python3 scripts/delivery.py PATH_TO_PARTS --restore --loose`.

For a Git checkout, place the supplied full v0.4.2 release at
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

The build verifies names, lengths, digests and resource round trips,
embeds the site and transfer plan, compiles against the game, checks
ModScanner capabilities and verifies every client ZIP entry. `-CheckOnly`
skips packaging. `-ReuseMedia` uses the staged inventory. For development
only, `-Install` updates the local mod with the game closed and backs up the
previous mod. It never writes to the player's media or profile.

A fresh build writes 25 versioned release parts under `build/downloads`.
Run the following commands to verify those parts, prepare the matching source
ZIP and write checksums. Source packaging uses the original archive and the
working copies of Git-tracked files. An extracted release uses its bundled
`SOURCE-FILES.txt` inventory. Keep private integration and deployment settings
outside those inputs.

```sh
python3 scripts/delivery.py
python3 scripts/source.py
python3 scripts/checksums.py
```

Keep published parts immutable. A changed media inventory needs a fresh tag,
a matching plan digest and a new client. Upload the parts with
`MEDIA-SHA256SUMS` and the notices. Check all remote digests before publication.

## Checks

- `node tests/preview.mjs 0 zh` opens a local lobby preview URL.
  Use `1` to `4` for a local Party with synthetic PM tickets, and `en` for
  English. Run the server dependency install above first. Stop with Ctrl+C.
- With Playwright Core and its Chromium available to Node,
  `node tests/inspect.cjs 0 en tests/lobby.cjs` checks the seasonal hub, tools
  and saved portrait. Use `1` for all six revisions, both formats and the timer.
  `node tests/inspect.cjs 4 zh tests/lobby.cjs` checks portraits, sticker pages,
  native image positions, votes, co-op and an individual return.
  `PM_TEST_LOW=1 node tests/inspect.cjs 1 en tests/round.cjs`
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
  Mono process. It also tests the client registration code against a synthetic
  Party API, including rejected proof, launch, stop, rematch and shutdown.
  Supply `-Python` for a Windows Python executable and `-Folder`
  for the candidate mod directory. `-ContentRoot` tests the compiled media reader.
  Use `-Party` on the small installed mod directory for a loopback match in Mono.
- Add `-Downloads` to `tests/loader.ps1` to verify all local release parts,
  background transfers, rate estimates, corruption, retry, resume, cache reuse
  and repair in Mono. The separate
  `tests/download.ps1` checks an actual scene pack through both public HTTPS
  routes using the built DLL and Windows .NET.
- `node tests/download.cjs` checks both languages, the Party wait screen,
  speed, ETA, reopening, source selection, pause and retry in muted Chromium with simulated loader
  messages and a local Party service.
- `tests/installed.ps1` compares all six client files with a local install.
  `tests/installer.ps1` exercises the optional developer helper with temporary
  text fixtures. `tests/tls.ps1` checks the Party TLS callback with a
  temporary in-memory certificate on loopback. Tests that launch a server
  on Windows accept `-Node` for a Windows Node.js executable.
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
