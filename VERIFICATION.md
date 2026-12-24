# Stronghold Protocol 1.0.0 verification

Local checks on 2026-12-24 in Taipei, using the supplied v0.4.2 input.
The game build was Probably Stolen 102-REV2 with Probably Multiplayer 3.0.1.
The test service used Node.js 24.24.0 and the locked ws 8.23.2 dependency.
The player download and server bundle remain local.

For the original captures and logs, open `build/checks/index.html` in the
development workspace and use the arrow keys to move between frames. This
local gallery is separate from the source, service and player downloads.

## What passed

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

## Startup behavior

The original loose-file installation hung during game startup. A test with
the whole indexed media collection inside the mod folder still took about
30 seconds for the game's synchronous fingerprint. The shipped installer
places only six files there. In repeated standalone checks with the game's
own Mono and loader, the installed folder took **1.29–1.67 seconds** to
fingerprint and **0.42–0.59 seconds** to scan. These times exclude game
startup, Steam initialization and opening the command center.

The local Windows installer is the tested delivery path. The inner client ZIP
also contains every pack. A direct Workshop layout needs a separate cold-start
check before release.

The in-game menu check preceded the final results-screen layout correction.
The updated installer, loader scan, Mono connection and full Steam browser
match were checked again on the final build. Some Chinese lettering is part
of the original artwork and remains visible in the English UI.

## Still to check in hosted play

1. Confirm that the registered mode appears in the bilingual catalog with its artwork.
2. Verify Ready and authenticated admission to the hosted game.
3. Join with independent game clients. Check modal focus, a real PM sticker
   and avatar, play through settlement, return individually to the same
   room and launch again.
4. Disconnect one client mid-round and confirm that the other can continue.
   Check a normal shutdown and a failed admission on the configured host.

The local runs do not establish live route availability, production capacity,
Workshop installation performance, visual correctness of every animation or
completion of every stage and boss. No hosted registration or Workshop listing was made.
