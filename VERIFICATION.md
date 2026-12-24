# Stronghold Protocol 1.0.0 verification

## Unified Party registration

On 2026-12-25 the installed client ran with Probably Multiplayer dev 3.0.3
on Probably Stolen 102-REV2. Both clients kept their original permissions.
The earlier integration could log registration before PM tried to retrieve
the launch service. The loader then rejected the lookup because the
embedded browser requires Steam access. This client waits for PM to confirm
the provider and claims commands privately.

| Check | Observed result |
| --- | --- |
| Installed client | All six files matched the ZIP. Mono took 1.27 seconds to fingerprint and 0.43 seconds to scan. It reported only network and Steam. |
| Registration | Synthetic tests covered a rejected proof, a pending launch, unrelated notifications, stop, rematch, offline menu preservation and listener cleanup. The actual client DLLs also passed a separate loader check for registration and command delivery. |
| Transport | The installed client rejected the test certificate, joined over WSS with the expected certificate, entered the briefing and returned. Both hosted dev routes passed synthetic two-seat checks. |
| In-game solo | The Party picker recognized Stronghold. Ready launched the waiting room, which showed the PM skin and both sticker pages. A sticker appeared on the player card. Returning cleared Ready. A second launch in the same room reached strategy selection and returned to PM. |

This native run used an existing media cache and one player. A full first
download, animation timing, multiplayer across independent game clients
and a full hosted match through settlement remain to be verified.

## Seasonal lobby and Party room

Local tests on 2026-12-25 used synthetic players and temporary profiles.

| Area | Observed result |
| --- | --- |
| Offline lobby | English and Chinese previews saved a portrait across reload, opened the database, S.W.E.E.P., themes and statistics, switched seasons and exited. Ownership export, import and reload passed. |
| Setup | Switched through six revisions, both solo and one-person co-op, the Season 3 difficulty ladder, classic difficulties and the timer option in timed revisions. |
| Shared room | Two and four seats synchronized portraits, toggled readiness, declined and accepted changes, voted during loadout editing, started a match and handled one exit. With three seats, departure during a vote canceled it and the remaining players voted again with their original avatar positions. |
| Stickers | Checked an empty inventory, three pages of synthetic stickers, room reactions and the positions sent to the native image layer. A solo browser match sent an in-game sticker, completed client combat, saved a record and returned from settlement. |
| Steam HTML Surface | A muted standalone run opened the Chinese lobby and loadout. A local English Party entered the briefing and draft, bought operators, submitted a client combat result and reached round two. |
| Mono | The staged client took 1.29 seconds to fingerprint and 0.49 seconds to scan. The reader rejected missing and damaged packs. The transport entered a local briefing and returned. |

The browser fixtures show initials and sticker IDs. The native check above
also verified the placement of PM artwork.

## Media delivery build

Local checks on 2026-12-25 in Taipei used the supplied v0.4.2 input,
the game's Windows Mono runtime, Node.js 24 and muted Chromium.

| Area | Observed result |
| --- | --- |
| Client | Six files in an 11.6 MB ZIP. No Content folder or nested ZIP. The game accepted only network and Steam capabilities. |
| Loader | The staged folder took 1.30 seconds to fingerprint and 0.43 seconds to scan in a standalone Mono process. The earlier bundled folder took 29.18 seconds to fingerprint. These are isolated measurements, excluding game startup. |
| Transfer | 31,626 original paths in 351 packs and 25 release parts. Verified encoded, decoded and original digests. The full transfer with both voice languages is 789,890,627 bytes. |
| Mono worker | Exercised all local parts with simulated private storage. Detected corruption in the second pack, retried, switched source, resumed from the first verified pack, reused the complete cache and repaired one missing English voice pack. Read sample browser and game resources from the staged cache. |
| Background download | Ran the mod's frame pump in Mono with simulated private storage and no browser. Paused, resumed and reattached during a two-pack transfer. Verified one request, both writes on the main thread, and rate sampling across stalls and retries. |
| Browser | Simulated progress in a two-seat English Party and the Chinese command center. Tested speed, ETA, a stall, closing and reopening the local view, source switching, errors, retry, waiting for the last seat, and switching voices without another download. Neither view requested media before preparation. Tested voice overrides and Chinese fallback. |
| Local matches | Selected all six revisions. Four Chinese clients voted, entered the briefing and handled an individual exit. The compiled transport entered and left a local match. A Windows TLS fixture tested certificate acceptance and rejection. |
| Service | The packaged server passed 13 tests, a two-seat smoke match and clean shutdown. Covered preparation timeout, control loss, progress and departure while waiting. Separate integration checks passed for one and four seats. |
| Packaging | Verified the public catalog and source file selection. A temporary development installation with text fixtures tested clean setup, update and backup. |

These checks ran outside the game. The standalone Mono runner
does not initialize Unity's TLS provider. Use `tests/download.ps1` for a live
HTTPS check on Windows .NET. Verify the actual first download, F6 close and
reopen, cancellation, cached launch and interactive performance in the game
before Workshop release.
Neither a local nor a desktop HTTPS test establishes mainland carrier performance.

## Earlier bundled prototype

The following results were recorded on 2026-12-24 before the client moved
media out of the mod and introduced gameplay protocol 3. They document
gameplay coverage and the reason for the change. The installed prototype
used Probably Stolen 102-REV2 and Probably Multiplayer 3.0.1.

For the original captures and logs, open `build/checks/index.html` in the
development workspace and use the arrow keys to move between frames. This
local gallery is separate from the source, service and player downloads.

### Earlier checks

| Area | Result |
| --- | --- |
| Windows download | Verified the installer against the inner client ZIP, then compared all 453 client ZIP entries against the installed files by SHA-256. Windows PowerShell found the Steam library and rejected a mismatched input before writing. |
| Updates and repair | In a temporary directory, Windows PowerShell 5.1 and PowerShell 7 passed installation, reuse, same-length damage, missing pack, backup and profile preservation tests. The UI update reused existing media and the installed profile remained byte-identical. |
| Rebuild | Recovered all media from the client ZIP and reconstructed the browser and service from source. The clean build and the development build produced identical DLLs, media catalogs, inner ZIPs, Windows downloads and Linux server archives. |
| Game loader | The normal scanner accepted 181 methods with only network and Steam capabilities. The game registered the Party with PM on startup. |
| Main menu | In the actual game, F6 opened and closed the command center. The menu button reopened it with the selected revision preserved. Changed back to Season 3 Part 2, opened the roster and records, returned to the menu and exited normally. |
| Local profile | Changed operator ownership, exported the selection to a temporary JSON slot, reverted it, imported the same selection and confirmed it survived a reload in the browser preview. This test kept the installed profile untouched. |
| Content | Checked all 39,429 original media names, lengths and hashes. Round-tripped all of them through 446 resource packs. The installed Mono reader handled CSS, script, markup, images, music and battlefield geometry. It rejected a missing pack and a byte change in memory. |
| Compiled transport | Under the game's Mono runtime, the installed DLL joined an authenticated local round, confirmed, entered the briefing, returned and shut down. In a separate Windows .NET test, rejecting an ephemeral TLS certificate left the synthetic ticket unused. The accepted WSS connection then entered and returned successfully. |
| Steam HTML Surface | Drove the final DLL with Steam and a local Party service. The UI loaded the lobby, briefing, draft and shop and bought two operators. All four rounds submitted client results without takeover. The client produced a local record update, displayed both results screens and completed a voluntary return. This test ran separately from the game with synthetic PM credentials and a temporary profile. |
| Browser play | Switched across all six revisions and exercised the latest difficulty list, settings and records. Tested ownership and a sticker reaction. In solo and two-browser co-op, bought a unit, dragged it from the bench, chose its facing, observed server placement and reached round two. The test reads projected tile positions to drive mouse input. |
| Full result | Solo browser matches played through defeat, personal and team results, a local record and voluntary return with normal timers. Separate English and Chinese layout tests cover the results footer at 1920 × 1080 and 960 × 540. |
| Four seats | Four local browsers voted for a revision, confirmed and entered the briefing in Chinese. One left while another remained in play. Separate server tests cover staggered departures and disconnects. |
| Party contract | Checked the Stronghold catalog and ran local one- and four-seat launches with synthetic tickets. Each round reached the briefing, released its seats and ended successfully. |
| Server archive | Both archive layers and all manifest hashes passed. The inner payload has 758 files and 61,835,208 uncompressed bytes. A clean temporary install passed 11 tests, the two-seat authenticated smoke round and SIGTERM shutdown. |
| Capacity | See [BACKEND.md](BACKEND.md) for the separate accelerated load tests and limits of those measurements. |

### Earlier startup behavior

The original loose-file installation hung during game startup. A test with
the whole indexed media collection inside the mod folder still took about
30 seconds for the game's synchronous fingerprint. The prototype installer
places only six files there. In repeated standalone checks with the game's
own Mono and loader, the installed folder took **1.29–1.67 seconds** to
fingerprint and **0.42–0.59 seconds** to scan. These times exclude game
startup, Steam initialization and opening the command center.

The earlier Windows installer separated the packs locally. The current client
ZIP contains only the six mod files.

The in-game menu check preceded the final results-screen layout correction.
The updated installer, loader scan, Mono connection and full Steam browser
match were checked again on the final build. Some Chinese lettering is part
of the original artwork and remains visible in the English UI.

## Remaining multiplayer checks

With independent game clients, check portrait sync, sticker animation,
individual return, a player disconnect while the other stays in play,
settlement and a rematch. Also exercise a failed admission on the dev host.
The dev checks do not establish production capacity, Workshop installation
performance or completion of every stage and boss.
