# Egyptian War Implementation Notes

These notes describe how the package implements the behavior in
[the game design](design.md). Shared GameHub procedures are documented in the
collection's `GameHub/docs/game-plugin-architecture.md`.

## Source map

This document describes the current checkout, including unpublished changes.
The installed npm release can lag behind it. The game design and feature
checklist are maintained in [design.md](design.md).

| Responsibility | Source |
| --- | --- |
| Card types, game identity, rules, settings, bindings, themes, scoreboard columns, plugin manifest | [src/definition.ts](../src/definition.ts) |
| Deck creation, dealing, legal actions, challenges, penalties, removal, winner detection, public-state projection | [src/engine.ts](../src/engine.ts) |
| Slap candidate comparison and weighted selection | [src/slapArbitration.ts](../src/slapArbitration.ts) |
| Authoritative timers, arbitration collection, pause/reconnect handling, offline autoplay, animation locks, game completion | [src/session.ts](../src/session.ts) |
| Package exports and server plugin registration | [src/index.ts](../src/index.ts) |
| Board markup and responsive presentation | [public/template.html](../public/template.html), [public/style.css](../public/style.css) |
| Rendering, actions, animations, panel state, host-control updates | [public/client.js](../public/client.js) |
| Browser registration and game audio registration | [public/register.js](../public/register.js) |

## State and information boundaries

The server keeps player deck contents and order, the complete pile, deferred
cards, face-down penalty counts, challenge state, cooldowns, and winner state.
The browser receives public card counts, connection/elimination/turn indicators,
the top card and up to five recent face-up cards, challenge details, pile version,
action availability, pause/animation status, and turn time remaining. Session
snapshots also include server time and offline-player deadlines.

Spectators receive the same limited game-state projection. They cannot play or
slap, and no viewer receives hidden decks. The client submits action intent;
it cannot declare a slap valid, choose a winner, report its own score, or set
authoritative time. Public state never includes a live slappable flag. A matched
slap rule is explained only after the action resolves; when several rules match,
the server reports the first matching rule from its validation order.

The game has two engine states, `playing` and `finished`. Challenges, pending
pile awards, pause state, animation locks, and slap collection govern what may
happen within those states. Finishing notifies GameHub, which records the win
and returns the room to its lobby after the victory presentation.

## Runtime integration

Reconnecting players can receive a new socket ID. The session remaps that ID
while preserving the hand, challenge roles, pending pile winner, and applicable
turn grace. Server time and offline deadlines are included in state so clients
can render local countdowns.

The game declares `wins`, `slaps`, and `false-slaps` columns. Its session reports
resolved successful/false slaps through the optional `recordStat` service;
GameHub awards wins on completion. Losing contenders in a valid slap race and
ignored or rejected attempts do not count as false slaps. Rows sort by wins,
then successful slaps, then fewer false slaps, then player name.

GameHub resets the scoreboard at each new match start and broadcasts live
statistic changes. Reconnects preserve the current match's totals. There is no
manual reset service or button. Asynchronous play, slap, pause, kick and chat
handlers ignore replies after their mount context is destroyed or replaced.
A successful chat reply clears only an unchanged draft.

## Timing and verification reference

Slap collection lasts 300 ms. With the fixed server-controlled 25 ms uncertainty
per contender, candidates within 50 ms of the earliest receipt compete using
exponential weights favoring earlier receipt. Collection time is not a 300 ms
winning tie window, and display ping is not used to adjust results. A stale slap
can be forgiven within 350 ms only when it refers to the previous pile version
and that previous pile was slappable.

Session animation locks currently use 650 ms for card play, 1,050 ms for false
slaps, 2,400 ms for pile transfers, 3,600 ms for a final win, and 450 ms for the
remaining quick action path. A failed challenge ending on a slappable card uses
a four-second final slap window. Reduced motion changes presentation, not the
authoritative decision rules.

Engine, arbitration, and session tests live beside their TypeScript sources;
`test/` covers browser animation, panel/layout preferences, styles, and audio
registration. The package supports `npm run check`, `npm test`, and `npm run build`.
The [GitHub Actions workflow](../.github/workflows/verify.yml) runs on branch
pushes and pull requests using Node.js 24. It installs locked dependencies with
`npm ci`, runs type checks and tests, and checks the package with
`npm pack --dry-run` (which builds through `prepack`). It does not publish or
deploy the game.
Development checks need a Node version supported by the locked jsdom dependency:
22.22.2+ in Node 22, 24.15.0+ in Node 24, or Node 26+. The workflow uses Node 24.
This test-tool requirement does not change the game's declared Node >=20 runtime.

The development lockfile resolves jsdom's undici dependency to 8.12.3 to avoid
known advisories affecting earlier versions. This test-only update changes no
gameplay runtime files or published dependency declarations.
GameHub separately tests plugin loading, room permissions, reconnection, presets,
and score transport. Automated checks do not replace multiplayer/device testing.

## Player capacity and seating

The definition and engine accept 2-8 players. All cards are dealt round-robin,
so hand sizes differ by at most one card when the deck does not divide evenly.

The browser keeps equal-angle coordinates for the oval and separate rectangle
coordinates, selected by the board's aspect-ratio container query. Rectangle
slots run clockwise from the centered top seat, down the right edge, through
the centered bottom seat, and up the left edge. At eight players, each long
edge has three seats. Side slots avoid rounded corners. Long names truncate
visually while retaining their text and a title; dense oval seating uses smaller
seat surfaces to prevent overlap without changing its angles. Both coordinate
sets are available during resizing without waiting for another server snapshot.


## Responsive content and accepted limits

`fitEgyptianWarTableContent` measures seats and their disconnect controls to
bound the center content. Elimination badges overlay avatars, so becoming Out
does not change seat geometry. A stable grid separates the pile label, card
stack, and scrollable activity. New activity or challenge text resets scrolling;
identical snapshots preserve the reader's position, including timer updates.
Delayed slap-result messages use the same text-update helper.

For oval boards no taller than 220 CSS pixels, the center is narrower and uses
columns for the card and activity. Landscape viewports no taller than 500 pixels
also reduce the title's top margin gradually and share the turn row with offline
status. Rules initially collapse in short landscape, while saved preferences
remain authoritative. Side-panel width includes clearance for its external tools
when the panel and action buttons share the bottom row.

Several disconnect controls can still leave too little readable center space on
very short screens. For example, eight players with the top and bottom seats
disconnected at 740 by 360 pixels still produce a very small pile. This is an
accepted layout limit rather than a guarantee covered by the normal-size checks.

Recent verification includes browser checks of two through eight seats, live
aspect-ratio changes, stable activity/card placement, panel-tool clearance, and
late action replies after unmount. The host also verifies that a fresh production
install applies the package patch and matches the current runtime files. These
browser checks use desktop emulation, not physical mobile-device testing.

Rejected player removals preserve the running turn deadline. The session suspends
its timer only after the engine accepts a departure; invalid or already-departed
player IDs cannot stall the remaining players' turns.

A departure that awards the pile starts a full new turn even if its winner was
already the current player. The session detects the changed pile version as well
as a changed current player; unrelated departures retain the existing countdown.
Regression coverage includes a challenger leaving with one second remaining.

Disconnect recovery messages follow the actual pause state. If the host resumes
while multiple players are offline, a reconnect or an individual autoplay deadline
must not announce that the running game is paused. Running snapshots have no
pause message; manually paused games retain their waiting/resume guidance.

A live installed-package Edge match completed in 95 moves using a laptop keyboard
and phone-sized button controls. Settled snapshots conserved all 54 cards, and
the winner/game-ended path completed without browser script errors. This is one
emulated match rather than physical-device or comprehensive audio coverage.

Unmounting discards the transient chat input draft. Reusing the same page for a
new room must not expose an unsent message addressed to the previous room. Live
server history and browser-local display/rule preferences use separate storage
and are unaffected by clearing this input.

The polite, atomic turn live region changes its text only when the announcement
changes. Timer-only snapshots no longer replace the same text node and generate
redundant live-region mutations. MutationObserver regression coverage preserves
real turn/pause/winner updates; physical screen-reader output is not tested.


The verification workflow commands also pass in a clean Linux Node 24 container:
fresh registry installation, type checks, all 95 tests, and the package dry-run.
The source mount is read-only; generated files remain inside the disposable
container. This is local Linux verification, not a GitHub-hosted Actions result.


Expanded slap rules now keep their top-left position and scroll within the space
above horizontally overlapping seats. The existing table-layout pass computes
the list height from seat bounds; Show/Hide also refits it immediately. Saved
expansion choices and table/button positions are unchanged. Geometry regression
coverage checks refitting, and Edge measurements cover default/all rules with
eight players at 1920x1080, 1366x768, 1280x800, 1024x768, 390x844, and 360x640.


The turn timer keeps its fill at full layout width and animates the remaining
fraction with a left-origin scale transform. One linear browser animation spans
the server-provided remaining time, replacing repeated width/transform
transitions. Pause, resolution, and unmount cancel it; resume uses the remaining
time and a new turn resets it. The same code handles custom turn lengths and
the server's four-second final-card slap window without a separate client
constant. Browsers without element.animate retain the periodic transform fill.
Seconds text and accessible progress values update only when
they change. Server deadlines, pause/resume behavior, and resolution animations
are unchanged. This targets a suspected source of phone frame drops; improvement
on the reporting physical device still needs confirmation.

GameHub owns the browser-local Background blur preference under Settings >
Graphics > General Graphics. Blur defaults off for the main menu, lobby, and
games; the game's stylesheet does not override this choice. Existing personal
card and table choices are under Game-Specific Graphics. Game rules are
unaffected.


Egyptian War exposes three optional personal performance dropdowns through the
existing display-options schema: Shadows and glows (Full/Reduced), Flying hands
and cards (On/Off), and Table detail (Textured/Simple). Defaults retain the
original visuals. Changes apply immediately through the existing display
subscription and are saved by GameHub alongside personal card/table choices.
Reduced shadows remove seat/card shadows and winner glow animation while
retaining current-player and winner borders. Turning flying effects off hides
transient hands/transfer cards and stops card-dealing animation; the central
card, messages, sounds, and resolution timing remain unchanged. Simple felt
removes layered gradients and speckle texture, retaining the selected table
color, rounded shape, and frame. These are rendering options, not game rules;
physical-phone comparison is required to measure their benefit.

The felt includes one broad, softly feathered cross-hatched shading field,
using low-contrast 1px strokes at 9px spacing without blur. It follows oval
and rectangular tables beneath seats, cards, labels, and the inset frame.
Simple table detail disables the hatching along with the speckle texture.

Background music is stored as `public/assets/audio/music/background-music.mp3`. The scene identifier remains the game ID; the filename can be shared across games because each package has its own asset directory.

The general Scoreboard shortcut defaults to Tab and opens the game-owned scoreboard. Press it again to close the scoreboard. Shift+Tab navigates scoreboard controls and Escape closes it; other dialogs, typing fields and menus keep normal Tab navigation. The former inline ping indicator is removed; ping appears in the scoreboard only, using server-measured round-trip time; absent players show Offline or Left instead of stale numbers.

Egyptian War opens its scoreboard in a native modal overlay. The communication panel retains only Chat and Spectators as tab pages; Scoreboard is a plain button that opens the same modal as the general shortcut, without expanding or resizing the panel. Close/Escape restore focus; unmount closes the dialog.
