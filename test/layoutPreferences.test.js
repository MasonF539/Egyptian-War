const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { JSDOM } = require("jsdom");

const gameDirectory = path.resolve(__dirname, "..");
const storageKey = "egyptian-war:layout";

function mountClient({ narrow = false, shortLandscape = false, saved, blockedStorage = false, input, display, host = false, actions = {} } = {}) {
  const dom = new JSDOM(readFileSync(path.join(gameDirectory, "public/template.html"), "utf8"), {
    url: "http://localhost", runScripts: "outside-only"
  });
  const { window } = dom;
  window.matchMedia = (query) => ({ matches: narrow || (shortLandscape && query.includes("orientation: landscape")) });
  if (saved !== undefined) window.localStorage.setItem(storageKey, saved);
  if (blockedStorage) {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("Storage disabled"); } });
  }
  let gameModule;
  window.GameHubRegisterGameClientModule = (_id, module) => { gameModule = module; };
  window.eval(readFileSync(path.join(gameDirectory, "public/client.js"), "utf8"));
  const instance = gameModule.mount({
    root: window.document.body, input, display,
    memberId: "me", get isHost() { return host; }, role: "player",
    launchData: { settings: {}, chatEnabled: true },
    audio: { setScene() {}, playEffect() {} },
    ...actions
  });
  return {
    window, instance,
    setHost(value) { host = value; },
    el: (id) => window.document.getElementById(id),
    saved: () => window.localStorage.getItem(storageKey),
    close() { instance.destroy(); window.close(); }
  };
}

test("phones start with chat minimized and slap rules collapsed", () => {
  const view = mountClient({ narrow: true });
  try {
    assert.equal(view.el("egyptian-war-side-panel").hidden, true);
    assert.equal(view.el("open-game-side-panel").hidden, false);
    assert.equal(view.el("toggle-slap-rules").getAttribute("aria-expanded"), "false");
    assert.equal(view.el("egyptian-war-slap-rules-list").hidden, true);
  } finally { view.close(); }
});

test("button hints follow keyboard availability and remapping, while themes remain personal", () => {
  let keyboard = true;
  let binding = "E";
  let bindingChanged;
  let displayChanged;
  const preferences = { cardStyle: "midnight", tableColor: "blue" };
  const view = mountClient({ input: {
    onAction: () => () => {},
    hasKeyboard: () => keyboard,
    getBinding: (action) => action === "slap" ? "Space" : binding,
    onBindingsChanged: (handler) => { bindingChanged = handler; return () => { bindingChanged = null; }; }
  }, display: {
    get: (key) => preferences[key],
    onChange: (handler) => { displayChanged = handler; return () => { displayChanged = null; }; }
  } });
  try {
    assert.equal(view.el("egyptian-war-play-key").textContent, "E");
    assert.equal(view.el("egyptian-war-slap-key").textContent, "Space");
    assert.equal(view.el("egyptian-war-slap-subtitle").hidden, true);
    binding = "Q";
    bindingChanged();
    assert.equal(view.el("egyptian-war-play-key").textContent, "Q");
    keyboard = false;
    bindingChanged();
    assert.equal(view.el("egyptian-war-play-key").hidden, true);
    assert.equal(view.el("egyptian-war-slap-subtitle").hidden, false);
    assert.equal(view.window.document.body.dataset.cardStyle, "midnight");
    preferences.tableColor = "burgundy";
    displayChanged();
    assert.equal(view.window.document.body.dataset.tableColor, "burgundy");
    assert.equal(view.window.document.body.dataset.shadows, "full");
    assert.equal(view.window.document.body.dataset.cardAnimations, "full");
    assert.equal(view.window.document.body.dataset.tableDetail, "textured");
    Object.assign(preferences, { shadows: "reduced", cardAnimations: "off", tableDetail: "simple" });
    displayChanged();
    assert.equal(view.window.document.body.dataset.shadows, "reduced");
    assert.equal(view.window.document.body.dataset.cardAnimations, "off");
    assert.equal(view.window.document.body.dataset.tableDetail, "simple");
    assert.equal(view.window.document.body.dataset.cardStyle, "midnight");
    assert.equal(view.window.document.body.dataset.tableColor, "burgundy");
  } finally { view.close(); }
  assert.equal(bindingChanged, null);
  assert.equal(displayChanged, null);
});

test("panel size, minimized state, and rules survive a fresh page", () => {
  const first = mountClient();
  let saved;
  try {
    first.el("toggle-game-side-panel").click();
    first.el("minimize-game-side-panel").click();
    first.el("toggle-slap-rules").click();
    saved = first.saved();
  } finally { first.close(); }
  const second = mountClient({ saved });
  try {
    assert.equal(second.el("egyptian-war-side-panel").hidden, true);
    assert.equal(second.el("egyptian-war-slap-rules-list").hidden, true);
    second.el("open-game-side-panel").click();
    assert.equal(second.el("egyptian-war-side-panel").classList.contains("is-expanded"), true);
    assert.equal(second.el("egyptian-war-side-panel").hidden, false);
  } finally { second.close(); }
});

test("invalid or unavailable storage preserves working layout controls", () => {
  for (const options of [{ saved: "broken" }, { saved: '{"panelMode":"invalid","rulesExpanded":0}' }, { blockedStorage: true }]) {
    const view = mountClient({ narrow: true, ...options });
    try {
      assert.equal(view.el("egyptian-war-side-panel").hidden, true);
      view.el("open-game-side-panel").click();
      assert.equal(view.el("egyptian-war-side-panel").hidden, false);
      view.el("toggle-slap-rules").click();
      assert.equal(view.el("egyptian-war-slap-rules-list").hidden, false);
    } finally { view.close(); }
  }
});

test("restored chat does not count as unread and message text stays escaped", () => {
  const view = mountClient({ narrow: true });
  try {
    view.instance.receivePlatformEvent({ type: "chat-message", payload: {
      senderId: "other", senderName: "Guest", message: "<img src=x onerror=alert(1)>", isHistory: true
    } });
    assert.equal(view.el("egyptian-war-chat-badge").hidden, true);
    assert.equal(view.el("egyptian-war-chat-messages").querySelector("img"), null);
    view.instance.receivePlatformEvent({ type: "chat-message", payload: {
      senderId: "other", senderName: "Guest", message: "New message"
    } });
    assert.equal(view.el("egyptian-war-chat-badge").textContent, "1");
  } finally { view.close(); }
});

test("the turn label flows below the seat area and above the timer", () => {
  const view = mountClient();
  try {
    const arena = view.el("egyptian-war-arena");
    const turn = view.el("egyptian-war-turn");
    const timer = view.el("egyptian-war-turn-timer");
    assert.equal(arena.nextElementSibling.contains(turn), true);
    assert.equal(turn.nextElementSibling, timer);
    assert.equal(arena.contains(turn), false);
    assert.equal(turn.getAttribute("aria-live"), "polite");
    assert.equal(turn.getAttribute("aria-atomic"), "true");
  } finally { view.close(); }
});

test("turn announcements distinguish your turn, another player, pause, and completion", () => {
  const view = mountClient();
  const state = {
    status: "playing", players: [
      { id: "me", name: "Me", isConnected: true, cardCount: 26 },
      { id: "guest", name: "Guest", isConnected: true, cardCount: 26 }
    ], currentPlayerId: "me", recentCards: [], winnerId: null,
    isPaused: false, isAnimating: false, turnTimerSeconds: 15,
    turnTimeRemainingMs: 15000, challenge: null, pileCardCount: 0,
    hasFaceUpCards: false, activityMessage: "", canPlayCard: true
  };
  try {
    const turn = view.el("egyptian-war-turn");
    view.instance.receiveState(state);
    assert.equal(turn.textContent, "It's your turn");
    const announcements = new view.window.MutationObserver(() => {});
    announcements.observe(turn, { childList: true, characterData: true, subtree: true });
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 14000 });
    assert.equal(announcements.takeRecords().length, 0, "An unchanged turn must not rewrite its live announcement");
    announcements.disconnect();
    view.instance.receiveState({ ...state, currentPlayerId: "guest" });
    assert.equal(turn.textContent, "Guest's turn");
    view.instance.receiveState({ ...state, isPaused: true, pauseMessage: "Waiting for Guest to reconnect" });
    assert.equal(turn.textContent, "Waiting for Guest to reconnect");
    view.instance.receiveState({ ...state, status: "finished", winnerId: "guest" });
    assert.equal(turn.textContent, "Guest wins!");
  } finally { view.close(); }
});

test("player seats keep their DOM identity and focus while counts and connection state change", () => {
  const view = mountClient();
  const state = { status: "playing", players: [
    { id: "me", name: "Me", avatar: "M", isConnected: true, cardCount: 26 },
    { id: "guest", name: "Guest", avatar: "G", isConnected: true, cardCount: 26 }
  ], currentPlayerId: "me", recentCards: [], winnerId: null, isPaused: false,
    isAnimating: false, turnTimerSeconds: 15, turnTimeRemainingMs: 15000,
    challenge: null, pileCardCount: 0, hasFaceUpCards: false, activityMessage: "", canPlayCard: true };
  try {
    view.instance.receiveState(state);
    const seat = view.el("egyptian-war-players").firstElementChild;
    const name = seat.querySelector(".player-name");
    name.tabIndex = 0; name.focus();
    view.instance.receiveState({ ...state, players: [{ ...state.players[0], cardCount: 25, isConnected: false }, state.players[1]] });
    assert.equal(view.el("egyptian-war-players").firstElementChild, seat);
    assert.equal(view.window.document.activeElement, name);
    assert.equal(seat.querySelector(".egyptian-war-card-count").textContent, "25 cards");
    assert.ok(seat.querySelector(".egyptian-war-disconnected-actions"));
    view.instance.receiveState(state);
    assert.equal(seat.querySelector(".egyptian-war-disconnected-actions"), null);
    view.instance.receiveState({ ...state, players: [state.players[1]] });
    assert.equal(seat.isConnected, false);
  } finally { view.close(); }
});

test("scoreboard tab, reconnect countdowns and live host controls remain usable", () => {
  const view = mountClient({ narrow: true });
  const state = { status: "playing", players: [
    { id: "me", name: "Me", avatar: "M", isConnected: true, cardCount: 26 },
    { id: "guest", name: "Guest", avatar: "G", isConnected: false, cardCount: 26 }
  ], currentPlayerId: "me", recentCards: [], winnerId: null, isPaused: true,
    isAnimating: false, turnTimerSeconds: 15, turnTimeRemainingMs: 15000,
    challenge: null, pileCardCount: 0, hasFaceUpCards: false, activityMessage: "", canPlayCard: false,
    serverNow: 100000, offlinePlayers: [{ id: "guest", name: "Guest", autoPlayAt: 160000, autoPlaying: false }] };
  try {
    view.instance.receiveState(state);
    assert.match(view.el("egyptian-war-offline-status").textContent, /Paused.*Guest: auto-play in 60s/);
    view.instance.receiveState({ ...state, serverNow: 101000 });
    assert.match(view.el("egyptian-war-offline-status").textContent, /59s/);
    view.instance.receivePlatformEvent({ type: "scoreboard", payload: {
      columns: [{ key: "wins", label: "Wins" }], rows: [{ name: "<img src=x>", avatar: "G", values: { wins: 2 } }]
    } });
    view.el("show-game-scoreboard").click();
    assert.equal(view.el("egyptian-war-scoreboard").open, true);
    assert.equal(view.el("egyptian-war-chat").hidden, false);
    assert.equal(view.el("egyptian-war-score-table").querySelector("img"), null);
    assert.match(view.el("egyptian-war-score-table").textContent, /2/);
    view.el("show-game-chat").dispatchEvent(new view.window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    assert.equal(view.el("show-game-spectators").getAttribute("aria-selected"), "true");
    view.el("show-game-spectators").dispatchEvent(new view.window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
    assert.equal(view.el("show-game-spectators").getAttribute("aria-selected"), "true");
    assert.equal(view.el("show-game-scoreboard").getAttribute("role"), null);
    view.setHost(true);
    view.instance.receivePlatformEvent({ type: "host-changed", payload: { isHost: true } });
    assert.equal(view.el("egyptian-war-host-controls").classList.contains("d-none"), false);
    assert.ok(view.el("egyptian-war-players").querySelector("button"));
    view.setHost(false);
    view.instance.receivePlatformEvent({ type: "host-changed", payload: { isHost: false } });
    assert.equal(view.el("egyptian-war-players").querySelector("button"), null);
  } finally { view.close(); }
});



test("eight seats use flat rectangle edges in clockwise order and retain equal oval angles", () => {
  const view = mountClient();
  const state = {
    status: "playing", players: Array.from({ length: 8 }, (_, index) => ({
      id: `p${index}`, name: `Player ${index}`, avatar: "P", isConnected: true, cardCount: 7
    })), currentPlayerId: "p0", recentCards: [], winnerId: null,
    isPaused: false, isAnimating: false, turnTimerSeconds: 15,
    turnTimeRemainingMs: 15000, challenge: null, pileCardCount: 0,
    hasFaceUpCards: false, activityMessage: "", canPlayCard: false
  };
  try {
    for (let count = 2; count <= 8; count++) {
      view.instance.receiveState({ ...state, players: state.players.slice(0, count) });
      const seats = [...view.el("egyptian-war-players").children];
      const position = seat => ({
        x: parseFloat(seat.style.getPropertyValue("--rectangle-seat-x")),
        y: parseFloat(seat.style.getPropertyValue("--rectangle-seat-y"))
      });
      const rectangle = seats.map(position);
      assert.equal(rectangle.filter(point => point.x === 50 && point.y === 10).length, 1);
      assert.equal(rectangle.filter(point => point.x === 50 && point.y === 88).length, 1);
      assert.equal(rectangle.filter(point => point.x !== 50).length, count - 2);
      for (const point of rectangle.filter(point => point.x !== 50)) {
        assert.ok(point.x === 18 || point.x === 82);
        assert.ok(point.y > 10 && point.y < 88, "Side seats must avoid corners");
      }
      const right = rectangle.filter(point => point.x === 82);
      const left = rectangle.filter(point => point.x === 18);
      assert.deepEqual(right.map(point => point.y), right.map(point => point.y).sort((a, b) => a - b));
      assert.deepEqual(left.map(point => point.y), left.map(point => point.y).sort((a, b) => b - a));
      if (count === 8) { assert.equal(right.length, 3); assert.equal(left.length, 3); }
      const angles = seats.map(seat => Math.atan2(
        (parseFloat(seat.style.getPropertyValue("--oval-seat-y")) - 50) / 37,
        (parseFloat(seat.style.getPropertyValue("--oval-seat-x")) - 50) / 40
      ));
      for (let index = 0; index < count; index++) {
        const gap = (angles[(index + 1) % count] - angles[index] + 2 * Math.PI) % (2 * Math.PI);
        assert.ok(Math.abs(gap - 2 * Math.PI / count) < 1e-10);
      }
    }
  } finally { view.close(); }
});


test("new activity and challenges reset scrolling while unchanged snapshots preserve it", () => {
  const view = mountClient();
  const state = { status: "playing", players: [
    { id: "me", name: "Me", avatar: "M", isConnected: true, cardCount: 26 },
    { id: "guest", name: "Guest", avatar: "G", isConnected: true, cardCount: 26 }
  ], currentPlayerId: "me", recentCards: [], winnerId: null, isPaused: false,
    isAnimating: false, turnTimerSeconds: 15, turnTimeRemainingMs: 15000,
    challenge: null, pileCardCount: 0, hasFaceUpCards: false,
    activityMessage: "Previous activity", canPlayCard: true };
  try {
    const updates = view.window.document.querySelector(".egyptian-war-table-updates");
    view.instance.receiveState(state);
    updates.scrollTop = 30;
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 14000 });
    assert.equal(updates.scrollTop, 30);
    view.instance.receiveState({ ...state, activityMessage: "New activity" });
    assert.equal(updates.scrollTop, 0);
    updates.scrollTop = 30;
    const challenge = { challengerId: "me", responderId: "guest", attemptsRemaining: 2 };
    view.instance.receiveState({ ...state, activityMessage: "New activity", challenge });
    assert.equal(updates.scrollTop, 0);
    updates.scrollTop = 30;
    view.instance.receiveState({ ...state, activityMessage: "New activity", challenge });
    assert.equal(updates.scrollTop, 30);
  } finally { view.close(); }
});


test("short landscape starts rules collapsed while respecting an explicit saved choice", () => {
  for (const saved of [undefined, JSON.stringify({ rulesExpanded: true })]) {
    const view = mountClient({ shortLandscape: true, saved });
    try {
      assert.equal(view.el("toggle-slap-rules").getAttribute("aria-expanded"), String(saved !== undefined));
    } finally { view.close(); }
  }
});


for (const action of ["play", "slap", "pause", "kick", "chat"]) {
  test(`a delayed ${action} reply is ignored after the game unmounts`, async () => {
    let resolve;
    const pending = new Promise(done => { resolve = done; });
    const notices = [];
    const view = mountClient({ host: true, actions: {
      submitAction: () => pending, requestPause: () => pending,
      removeMember: () => pending, sendChat: () => pending,
      notify: message => notices.push(message)
    } });
    const state = { status: "playing", players: [
      { id: "me", name: "Me", avatar: "M", isConnected: true, cardCount: 26 },
      { id: "guest", name: "Guest", avatar: "G", isConnected: false, cardCount: 26 }
    ], currentPlayerId: "me", recentCards: [], winnerId: null, isPaused: false,
      isAnimating: false, turnTimerSeconds: 15, turnTimeRemainingMs: 15000,
      challenge: null, pileCardCount: 1, hasFaceUpCards: true,
      activityMessage: "", canPlayCard: true };
    try {
      view.instance.receiveState(state);
      if (action === "chat") {
        view.el("egyptian-war-chat-input").value = "Previous game";
        view.el("egyptian-war-chat-form").dispatchEvent(new view.window.Event("submit", { cancelable: true }));
      } else if (action === "kick") {
        view.window.document.querySelector('[aria-label="Kick Guest"]').click();
      } else {
        const id = { play: "play-card", slap: "slap", pause: "pause" }[action];
        const button = view.el(`egyptian-war-${id}`);
        assert.equal(button.disabled, false);
        button.click();
      }
      view.instance.destroy();
      resolve({ success: false, message: "Old response" });
      await new Promise(done => setImmediate(done));
      assert.deepEqual(notices, []);
    } finally { view.close(); }
  });
}


test("expanded rules stay above overlapping seats and refit when reopened", () => {
  const view = mountClient();
  const state = { status: "playing", players: [
    { id: "me", name: "Me", avatar: "M", isConnected: true, cardCount: 26 },
    { id: "guest", name: "Guest", avatar: "G", isConnected: true, cardCount: 26 }
  ], currentPlayerId: "me", recentCards: [], winnerId: null, isPaused: false,
    isAnimating: false, turnTimerSeconds: 15, turnTimeRemainingMs: 15000,
    challenge: null, pileCardCount: 0, hasFaceUpCards: false,
    activityMessage: "", canPlayCard: true };
  const original = view.window.HTMLElement.prototype.getBoundingClientRect;
  let seatTop = 180;
  view.window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.id === "egyptian-war-slap-rules") return { left: 20, right: 260, top: 30, bottom: 340, width: 240, height: 310 };
    if (this.id === "egyptian-war-slap-rules-list") return { left: 30, right: 250, top: 70, bottom: 330, width: 220, height: 260 };
    if (this.classList.contains("egyptian-war-seat")) return { left: 100, right: 270, top: seatTop, bottom: seatTop + 50, width: 170, height: 50 };
    return original.call(this);
  };
  try {
    view.instance.receiveState(state);
    assert.equal(view.el("egyptian-war-slap-rules-list").style.maxHeight, "92px");
    seatTop = 300;
    view.instance.receiveState(state);
    assert.equal(view.el("egyptian-war-slap-rules-list").style.maxHeight, "212px");
    view.el("toggle-slap-rules").click();
    seatTop = 220;
    view.el("toggle-slap-rules").click();
    assert.equal(view.el("egyptian-war-slap-rules-list").style.maxHeight, "132px");
  } finally {
    view.window.HTMLElement.prototype.getBoundingClientRect = original;
    view.close();
  }
});


test("timer scales without changing layout and only rewrites changed seconds", () => {
  const view = mountClient();
  const state = {
    status: "playing", players: [], currentPlayerId: null, recentCards: [],
    winnerId: null, isPaused: true, isAnimating: false, turnTimerSeconds: 15,
    turnTimeRemainingMs: 15000, challenge: null, pileCardCount: 0,
    hasFaceUpCards: false, activityMessage: "", canPlayCard: false
  };
  try {
    const bar = view.el("egyptian-war-turn-timer-bar");
    const label = view.el("egyptian-war-turn-timer-value");
    view.instance.receiveState(state);
    assert.equal(bar.style.transform, "scaleX(1)");
    const changes = new view.window.MutationObserver(() => {});
    changes.observe(label, { childList: true, characterData: true, subtree: true });
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 14900 });
    assert.equal(changes.takeRecords().length, 0);
    assert.equal(bar.style.width, "100%", "The fill width stays fixed for layout");
    assert.ok(Number(bar.style.transform.slice(7, -1)) < 1);
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 14000 });
    assert.equal(label.textContent, "14s");
    assert.ok(changes.takeRecords().length > 0);
    assert.equal(bar.parentElement.getAttribute("aria-valuenow"), "93");
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 0 });
    assert.equal(bar.style.transform, "scaleX(0)");
    assert.equal(label.textContent, "0s");
    view.instance.receiveState({ ...state, isAnimating: true });
    assert.equal(view.el("egyptian-war-turn-timer").classList.contains("is-hidden"), true);
    view.instance.receiveState(state);
    assert.equal(bar.style.transform, "scaleX(1)");
    assert.equal(view.el("egyptian-war-turn-timer").classList.contains("is-hidden"), false);
    changes.disconnect();
  } finally { view.close(); }
});


test("one timer animation spans the remaining turn and is replaced on pause or reset", () => {
  const view = mountClient();
  const state = {
    status: "playing", players: [], currentPlayerId: null, recentCards: [],
    winnerId: null, isPaused: false, isAnimating: false, turnTimerSeconds: 15,
    turnTimeRemainingMs: 15000, challenge: null, pileCardCount: 0,
    hasFaceUpCards: false, activityMessage: "", canPlayCard: false
  };
  const animations = [];
  view.window.performance.now = () => 1000;
  view.el("egyptian-war-turn-timer-bar").animate = (frames, options) => {
    const animation = { frames, options, cancelled: false, cancel() { this.cancelled = true; } };
    animations.push(animation);
    return animation;
  };
  try {
    view.instance.receiveState(state);
    assert.equal(animations.length, 1);
    assert.equal(animations[0].options.duration, 15000);
    assert.equal(animations[0].options.easing, "linear");
    assert.equal(animations[0].frames[0].transform, "scaleX(1)");
    assert.equal(animations[0].frames[1].transform, "scaleX(0)");
    view.instance.receiveState({ ...state, isPaused: true, turnTimeRemainingMs: 7500 });
    assert.equal(animations[0].cancelled, true);
    assert.equal(animations.length, 1);
    assert.equal(view.el("egyptian-war-turn-timer-bar").style.transform, "scaleX(0.5)");
    view.instance.receiveState({ ...state, turnTimeRemainingMs: 7500 });
    assert.equal(animations[1].options.duration, 7500);
    view.instance.receiveState({ ...state, turnTimerSeconds: 30, turnTimeRemainingMs: 30000 });
    assert.equal(animations[1].cancelled, true);
    assert.equal(animations[2].options.duration, 30000);
    assert.equal(animations[2].frames[0].transform, "scaleX(1)");
    view.instance.receiveState({ ...state, turnTimerSeconds: 4, turnTimeRemainingMs: 4000 });
    assert.equal(animations[2].cancelled, true);
    assert.equal(animations[3].options.duration, 4000);
    assert.equal(animations[3].frames[0].transform, "scaleX(1)");
    view.instance.receiveState({ ...state, isPaused: true, turnTimerSeconds: 4, turnTimeRemainingMs: 2000 });
    assert.equal(animations[3].cancelled, true);
    assert.equal(view.el("egyptian-war-turn-timer-bar").style.transform, "scaleX(0.5)");
    view.instance.receiveState({ ...state, turnTimerSeconds: 4, turnTimeRemainingMs: 2000 });
    assert.equal(animations[4].options.duration, 2000);
    assert.equal(animations[4].frames[0].transform, "scaleX(0.5)");
    view.instance.receiveState({ ...state, isAnimating: true });
    assert.equal(animations[4].cancelled, true);
    assert.equal(animations.length, 5);
    view.instance.receiveState(state);
    view.instance.destroy();
    assert.equal(animations[5].cancelled, true);
  } finally { view.close(); }
});


test("scoreboard shortcut opens a separate modal without expanding the minimized panel", () => {
  const view = mountClient({ narrow: true });
  try {
    view.instance.receivePlatformEvent({ type: "scoreboard", payload: { columns: [{ key: "wins", label: "Wins" }], rows: [{ name: "Me", avatar: "M", values: { wins: 1 }, isConnected: true, isPresent: true, pingMs: 31 }] } });
    view.instance.showScoreboard(); assert.equal(view.el("egyptian-war-scoreboard").open, true);
    assert.equal(view.el("egyptian-war-side-panel").hidden, true);
    view.instance.showScoreboard(); assert.equal(view.el("egyptian-war-scoreboard").open, false);
    view.instance.showScoreboard();
    assert.equal(view.el("egyptian-war-score-table").querySelector("th:last-child").textContent, "Ping");
    assert.equal(view.el("egyptian-war-score-table").querySelector("td:last-child").textContent, "31 ms");
  } finally { view.close(); }
});


test("scoreboard has no manual reset and closes on unmount", () => {
  const view = mountClient({ host: true });
  try {
    view.instance.showScoreboard();
    assert.equal(view.el("egyptian-war-reset-scores"), null);
    view.instance.destroy(); assert.equal(view.el("egyptian-war-scoreboard").open, false);
  } finally { view.window.close(); }
});
