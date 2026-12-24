# Stronghold Protocol 1.0.0 for Probably Multiplayer

## Install and update

The client ZIP holds a manifest, one DLL and four notices. The game
fingerprints this folder normally. No media packs or nested archives enter
the mod directory. The embedded browser only talks to a loopback origin.
The source selector, progress screen and localizations work before any game
media is present.

C# downloads from the tagged GitHub release, optionally via gh-proxy.com.
GitHub direct is the initial selection. Only the selected route is used.
The client accepts no host, URL, filename or digest from browser or Party data.
Each release part contains consecutive individually compressed resource packs.
The DLL pins their boundaries, encoded and decoded sizes and SHA-256 digests.
The worker verifies the incoming bytes before bounded decompression, checks
the resource, writes through ModHelper, then verifies the saved bytes.
It keeps completed packs across cancellation. A retry asks for the missing byte
range and accepts an intact full response if the host ignores Range.

The enabled mod owns one download. Closing F6 or leaving a Party keeps
it running. Reopening the view attaches to the active transfer. Pause,
disabling the mod or quitting the game stops it. The percentage includes
previously verified packs. The main-menu button shows it during a download.
The view estimates time left from up to eight seconds of progress, including
verification and storage time. Speed and time left stay on this device.

The client requires all 351 packs across 25 release parts, including English
and Chinese voices. The 31,626 media paths exclude other operator dubs and
121 PNG copies where the local asset manifest selects an existing WebP.
The interface language sets the default voice language. Global and per-operator
voice settings control playback only. Chinese covers missing English lines.

The cache lives in private mod data under `Media/media-v0.4.2-1`. A clean
launch checks the completion record and filenames. Incomplete installations
resume after a background integrity check. Shift+F6 forces that check
when no download or check is active.
The loader handles at most one pack operation per frame. An individual
pack is checked again when read into the 64 MiB per-view cache. Failed reads
invalidate the completion record for the next launch.

## Play

### Party registration

On the first main-thread update, Stronghold subscribes to PM's wake
notifications and registers its provider, mode and gameplay protocol with
the PM 3.0.3 dev client. Stronghold sends only PM's challenge on its
loader-verified proof channel. It checks whether PM accepted the proof
before using the private handle.

Stronghold claims pending commands on registration and when PM sends
a wake for this provider. The broadcast carries only the provider ID.
Launch data, the one-use ticket, certificate validator and callbacks stay
on the private call. Stop closes the active Party view. Disabling the mod
removes the listener and releases the handle. The client still declares
network and Steam for its gameplay connection and Steam HTML Surface.

### Lobby and matches

- **Seasonal lobby** opens through the main-menu button or F6. Choose a
  revision and operator portrait, prepare a loadout, view the guide, review
  records or edit settings. The lobby works offline. The Party owns joining
  and starting a room.
- **Player cards** show a chosen Stronghold operator and a separate PM
  nameplate. The portrait preference lives on this device and syncs as
  `room.card` when joining and after edits. Default portraits follow the
  seat. Choices from other seasons do not change the playable roster.
  The nameplate shows the PM nickname, short ID and skin sprite, falling
  back to an initial. The draft uses the PM sprite until a strategy icon
  takes its place. PM banners and speech bubbles stay out of the cards.
- **PM Parties** supplies the room and one to four authenticated human
  players. Each seat has a single-use ticket. All seats must connect within
  30 seconds or the round fails for the room. The server sends `admitted`
  when the last ticket is claimed.
- **Preparation** starts after admission. The service relays each seat's
  checking, source selection, downloading, error or ready state. Only the
  percentage and status are shared. The server accepts no gameplay during
  preparation. A player may return or disconnect individually. Once every
  remaining seat is ready, the service opens setup. A 90-minute limit
  bounds this phase separately from admission and setup.
- **Stronghold setup** defaults to Season 3 Part 2. Both halves of all three
  seasons are selectable. Solo players may
  choose one-person co-op. Any player can propose a revision or difficulty.
  A shared change needs unanimous agreement within 30 seconds. A rejection
  or timeout leaves the settings unchanged. An accepted change clears prior
  confirmations. Each player can ready or cancel until the last confirmation
  starts play. The vote stays accessible while editing a loadout.
- **Play and settlement** use the upstream briefing, draft, shop, placement,
  client combat and server fallback. The Party service manages rules, timing,
  economy and results. PM stickers replace game emotes. The client saves
  results locally. Returning to PM grants no server-side progression.
- **Leaving** releases a seat permanently. A player can leave before or
  during play or return after settlement. The other players continue in
  their current match. Losing the PM control socket ends the round. PM
  handles the return to the existing room.

The setup limit is ten minutes. The server expires an inactive match after
45 minutes and the result screen after three minutes. There are no account
prompts, bot seats, AI substitutes, spectator joins, reconnects or plugins.

## Integration boundary

The `stronghold` Party requires provider `lemocuber_stronghold`, gameplay
protocol 3 and control v2. PM assigns the live catalog entry and the Party
routes. Opening F6 tests the local UI. A hosted match additionally requires
provisioning and a live Ready check.
