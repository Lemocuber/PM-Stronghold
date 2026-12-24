# Stronghold Protocol Party service sizing

## What runs on the server

The PM Party service runs on Linux with Node.js 24, `node:http` and
`ws` 8.23.2. PM sends the room roster, appearance data, sticker ownership and
one-use tickets over private control v2 at `/operate`. Each player connects
directly to `/play`. One server instance can host multiple rooms. All state
is in memory. Gameplay protocol 3 separates ticket admission from media
preparation. The client retrieves the selected release directly or through
gh-proxy.com. The service relays only preparation state and percentage to
the other seats. The host needs no asset storage, asset bandwidth or GPU.

The upstream simulation runs at 30 ticks per game second. The browser
usually simulates its own field and sends progress and a compact result.
The server handles the shop, rules, clocks, shared health, settlement and
plausibility checks. It can re-simulate a field if a result is missing or
rejected. Leaving permanently releases the player's seat. A failed service
or control connection ends the affected match. This mode awards no external
progression and stores no accounts or persistent scores on the host.

Season 2 Part 2 runs in the parent process. Other revisions, including the
lobby default Season 3 Part 2, share one worker process per active revision.
Unused workers expire after two minutes. With all six revisions active the
host must accommodate the parent and five children.

## Local measurements

Recorded 2026-12-24 on Node.js 24.24.0 in WSL on a Ryzen 9 7945HX. Each run
used a fresh local service, a synthetic authenticated PM control connection
per room and four separate WebSocket seats per room. All rooms used Season 3
Part 2. The load driver ran separately and used the original client simulator.
Seats left the boards empty and played to defeat. Turn timers were scaled to
1% and the combat speed setting was 200. The service used the actual rules
and validation code. These tests compress minutes of traffic into seconds.

| Scenario | Rooms | Seats at results | Client reports | Server takeovers | Time (s) | CPU (core-s) | Peak RSS (MiB) | Outbound game data (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Client simulation | 1 | 4 | 18 | 0 | 10.48 | 2.25 | 434 | 0.56 |
| Client simulation | 10 | 40 | 184 | 0 | 12.07 | 5.86 | 538 | 6.35 |
| Client simulation | 25 | 100 | 460 | 0 | 13.00 | 10.79 | 569 | 16.38 |
| Starts spaced by 120 ms | 25 | 100 | 461 | 0 | 13.23 | 10.61 | 551 | 15.94 |
| Every report triggers fallback | 1 | 4 | 17 | 17 | 10.48 | 2.64 | 454 | 0.61 |
| Every report triggers fallback | 10 | 40 | 175 | 175 | 13.06 | 6.95 | 578 | 6.18 |
| Every report triggers fallback | 25 | 100 | 467 | 467 | 18.91 | 15.50 | 617 | 18.94 |
| One disconnect per room | 25 | 75 | 335 | 0 | 12.52 | 10.56 | 546 | 12.39 |

The service used about 212 MiB before rooms joined. With 25 simultaneous
starts, the last briefing arrived about 1.12 seconds after admission and
the parent event loop had a 99th percentile delay of 11.8 ms. Forcing every
field onto the server raised this to 14.6 ms. The largest single parent
delay in these runs was about 269 ms. Worker startup and loading a revision
are included. Client-side simulation CPU, TLS, PM infrastructure and
initial service boot are excluded. RSS is summed across service processes
at 50 ms intervals, so shared pages can be counted more than once.
Data counts the JSON game frames received through settlement, excluding
control traffic, transport headers and media. Random matches vary.

## Provisioning

For dev with all six revisions, start with **2 vCPUs and 2 GiB for the Party
service**, plus separate headroom for PM and the host. Leave child processes
enabled. The measurements cover early rounds. Populated boards, pair fights,
boss waves, backgrounded browsers, network delay, simultaneous fallback and
other services can change the peaks. Confirm the budget on the target host
before setting a room cap. Keep port, bind address and token path external.

Run the same checks in a Linux filesystem with the service dependencies
installed. Each command starts a local listener and shuts it down at the end.

```sh
node tests/capacity.mjs 1 client
node tests/capacity.mjs 10 client
node tests/capacity.mjs 25 client
node tests/capacity.mjs 25 client 120
node tests/capacity.mjs 25 fallback
node tests/capacity.mjs 25 disconnect
node tests/capacity.mjs 6 mixed
```

The mixed test rotates rooms across all six revisions by unanimous vote.
It supplies the same accelerated turn and combat options to the built-in
Season 2 Part 2 engine and all five worker processes, in the test process
only. With one room per revision, all 24 seats reached settlement with
110 reports, no takeovers and a combined peak RSS of **1,108 MiB**.
Running `node tests/capacity.mjs 24 mixed` put four rooms on each revision.
All 96 seats finished with 446 reports and no takeovers. The service used
17.70 core-seconds over 14.40 seconds, with **1,341 MiB** peak RSS, 13.61 MiB
of game frames and a 2.29-second slowest briefing after admission.

## Upstream reference estimate

The [upstream four-human benchmark](https://github.com/sganggs/Stronghold-Protocol/blob/v0.4.2/docs/design/network.md#L351-L363) used Hard difficulty. Values below cover **one combat round per room**, summed across its players. The bandwidth column uses the published message volumes without assuming further savings from compression.

| Mode | Server CPU per combat round | Outbound data per round | Average CPU at 25 rooms | Average outbound at 25 rooms |
| --- | ---: | ---: | ---: | ---: |
| Browser simulation, standard checks | ~1 ms | ~0.25 MB | ~0.04% of one core | ~0.83 Mbit/s |
| Server simulation and streaming | 170–360 ms | 2–3.3 MB | 7–15% of one core | 6.7–11 Mbit/s |

Assume each room starts one combat per 60 seconds. Multiply room count by CPU milliseconds per combat and divide by 60,000 for the fraction of a core. Multiply room count by MB per combat, then by 8 and divide by 60 for Mbit/s. Halving the interval doubles both averages. Budget separately for preparation, PM control, sockets, TLS, compression and garbage collection.

The upstream sample is useful for understanding combat cost. It uses
different rules, workloads and time windows from the measurements above.
[Upstream's result handling](https://github.com/sganggs/Stronghold-Protocol/blob/v0.4.2/server/match/match/reports.js)
also distinguishes ordinary results from shared boss fights. The port retains
the default checks and fallback. A competitive leaderboard or persistent
rewards would need a separate assessment of result integrity and server load.
