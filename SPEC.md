# Stronghold Protocol 1.0.0 for Probably Multiplayer

## Install and update

One Windows download contains the installer and the complete Stronghold mod
ZIP. With the game closed, the installer checks the client SHA-256 and stages
the mod and private media separately. On updates, it reuses existing media
when all 447 private files match their ZIP entries. It backs up directories
it replaces, swaps the staged directories into place and rolls back if a move
fails. It preserves local preferences, loadouts and records.

The native game loader sees a manifest, one DLL and four notices in
`Mods/Stronghold`. The installer places 39,429 media files in 446 indexed
resource packs under the current player's mod data. The web UI, rules and
match data are embedded in the DLL. Each Steam HTML Surface session loads
only the media it requests. Unity reads at most one private pack per frame.
A background worker checks the digest, locates the bytes and serves the
browser locally. It keeps up to 64 MiB of recent packs per view. The browser
and Unity textures use additional memory.

The client ZIP also contains a self-contained mod tree for PM staging. The
game fingerprints the entire tree when installed that way. See the timings
in [the verification report](VERIFICATION.md) before choosing an installation
method for a hosted release.

A failed local media read displays an installation error and closes the view.
The client has no source registry, content host, repair queue, resource
readiness list or download prompt.

## Play

- **Command center** opens through the main-menu button or F6. Choose
  a revision, prepare a loadout, view the guide, review records or edit
  settings. The screen can open without joining a Party.
- **PM Parties** supplies the room and one to four authenticated human
  players. Each seat has a single-use ticket. All seats must connect within
  30 seconds or the round fails for the room. The server sends `admitted`
  when the last ticket is claimed.
- **Stronghold setup** opens directly after admission. Season 3 Part 2 is the
  default. Both halves of all three seasons are selectable. Solo players may
  choose one-person co-op. Any player can propose a revision or difficulty.
  A shared change needs unanimous agreement within 30 seconds. A rejection
  or timeout leaves the settings unchanged. An accepted change clears prior
  confirmations. Each player confirms their own selection.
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
protocol 2 and control v2. PM assigns the live catalog entry and the Party
routes. Opening F6 tests the local UI. A hosted match additionally requires
provisioning and a live Ready check.
