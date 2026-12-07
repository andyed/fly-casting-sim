import "./header.js?v=b3c52c45a5";
import { motionGlyph } from "./motion-glyphs.js?v=1dabe53d02";
import { mountVoiceDiag } from "./voice-diag.js?v=67076768a0";

const pickers = [...document.querySelectorAll(".display-picker")];
const picker = document.querySelector(".stats-picker");
const transport = document.querySelector(".transport");
const bar = document.querySelector(".cast-bar");
const siteHeader = document.querySelector("[data-header]");
const shortLandscape = matchMedia(
  "(orientation: landscape) and (max-height: 500px) and (min-width: 480px)"
);
function placeTransport() {
  for (const p of pickers) p.open = false;
  if (shortLandscape.matches)
    siteHeader.insertBefore(transport, siteHeader.querySelector(".menu"));
  else bar.append(transport);
}
shortLandscape.addEventListener("change", placeTransport);
placeTransport();
document.addEventListener("pointerdown", (event) => {
  for (const p of pickers) if (!p.contains(event.target)) p.open = false;
});
document.addEventListener(
  "keydown",
  (event) => {
    const open = pickers.find((p) => p.open);
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopImmediatePropagation();
      open.open = false;
      open.querySelector("summary").focus();
    }
  },
  true
);
// Control modes: each is an address option the engine reads when it loads,
// so choosing one reloads the page with it, keeping the other options.
const MODES = [
  ["keys", "Keys & arm-wrist drag", null],
  ["stops", "Drag with 10/2 stops", ["drag", "stops"]],
  ["click", "Scroll wheel, click to snap", ["mouse", "click"]],
  ["move", "Scroll wheel, move right to snap", ["mouse", "move"]],
  ["voice", "Voice (whump / oomph)", ["voice", "1"]],
];
{
  const here = new URLSearchParams(location.search);
  const current =
    here.get("voice") === "1"
      ? "voice"
      : ["click", "move"].includes(here.get("mouse"))
      ? here.get("mouse")
      : here.get("drag") === "stops"
      ? "stops"
      : "keys";
  const nav = document.getElementById("modes");
  for (const [id, label, param] of MODES) {
    const q = new URLSearchParams(location.search);
    q.delete("mouse");
    q.delete("voice");
    q.delete("drag");
    q.delete("scope");
    if (param) q.set(...param);
    const a = document.createElement("a");
    a.href = location.pathname + (q.toString() ? "?" + q : "");
    a.textContent = label;
    if (id === current) a.setAttribute("aria-current", "true");
    nav.append(a);
  }
  const designer = document.createElement("a");
  designer.className = "how";
  designer.href = "design.html";
  designer.textContent = "Stroke designer →";
  nav.append(designer);
  const how = document.createElement("a");
  how.className = "how";
  how.href = "controls/" + (current === "keys" ? "#drag" : current === "voice" ? "#voice" : current === "stops" ? "#options" : "#mouse");
  how.textContent = "How to cast →";
  nav.append(how);
}
const frame = document.querySelector("#engine");
function attach() {
  const w = frame.contentWindow,
    doc = w.document;
  if (!w.__cast) return;
  frame.removeEventListener("load", attach);
  window.__cast = w.__cast;
  const style = doc.createElement("style");
  style.textContent =
    "#read,#controls,#panelbar{visibility:hidden!important}#controls{bottom:0;height:0;left:0;right:0}#film{z-index:2}#paused{top:8px;left:12px;transform:none}#view{touch-action:pan-y}";
  doc.head.append(style);
  const take = (id, slot, label) => {
    const node = doc.getElementById(id);
    if (label) node.textContent = label;
    document.getElementById(slot).append(node);
    return node;
  };
  for (const [id, label] of [
    ["back", "Back"],
    ["forward", "Forward"],
    ["down", "Drop"],
  ])
    take(id, "rod", label);
  for (const id of ["strip", "shoot"])
    take(id, "line", id === "strip" ? "Strip" : "Shoot");
  for (const button of document.querySelectorAll("#deck button")) {
    const label = button.textContent;
    const isHold = button.parentElement.id === "line";
    if (isHold) {
      button.innerHTML = `<span><span class="hold-cue">Hold </span>${label}</span>`;
    }
    button.insertAdjacentHTML("afterbegin", motionGlyph(button.id));
    button.setAttribute("aria-label", (isHold ? "Hold " : "") + label + ". " + button.title);
  }
  const demo = take("demo", "playback", "Play demo");
  take("pause", "playback");
  const slow = take("slow", "playback");
  const smallPhone = matchMedia("(max-width: 370px)");
  // The engine steps the speed (1, ½, ¼, ⅛ on each press); this names it.
  const SPEED_NAME = { 1: ["1×", "Full speed"], 0.5: ["½×", "Half speed"], 0.25: ["¼×", "Quarter speed"], 0.125: ["⅛×", "Eighth speed"] };
  function labelSpeed() {
    const [short, long] = SPEED_NAME[w.__cast.speed] ?? SPEED_NAME[1];
    const text = smallPhone.matches ? short : short.replace("×", "").replace(/^1$/, "Full") + " speed";
    if (slow.textContent !== text) slow.textContent = text;
    if (slow.getAttribute("aria-label") !== long) slow.setAttribute("aria-label", long);
  }
  smallPhone.addEventListener("change", labelSpeed);
  slow.addEventListener("click", labelSpeed);
  labelSpeed();
  const reset = take("reset", "playback", "Reset");
  reset.title = "Reset the line";
  reset.setAttribute("aria-label", reset.title);
  reset.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none"
    stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4.5 10a8 8 0 1 1 .6 6M4.5 4v6h6"/></svg>`;
  for (const [id, label] of [
    ["vt", "Tension history"],
    ["vf", "Film strip"],
  ])
    take(id, "display", label);
  const dock = document.querySelector("#strip-dock");
  take("live", "film-return", "Back to live");
  const strip = take("film", "film-slot");
  const syncDock = () => {
    dock.classList.toggle("film-off", strip.hidden);
  };
  new MutationObserver(syncDock).observe(strip, {
    attributes: true,
    attributeFilter: ["hidden"],
  });
  syncDock();
  for (const [id, key] of [
    ["strip", "↑"],
    ["shoot", "Space"],
  ]) {
    const hint = document.createElement("kbd");
    hint.textContent = key;
    hint.setAttribute("aria-hidden", "true");
    document.getElementById(id).append(hint);
  }
  take("read", "meters");
  const meters = document.getElementById("meters");
  const speedsToggle = document.getElementById("speeds-toggle");
  function showSpeeds(on) {
    meters.hidden = !on;
    speedsToggle.setAttribute("aria-pressed", String(on));
  }
  const speedsKey = "flycast.velocity";
  try { showSpeeds(localStorage.getItem(speedsKey) !== "off"); } catch {}
  speedsToggle.addEventListener("click", () => {
    showSpeeds(meters.hidden);
    try { localStorage.setItem(speedsKey, meters.hidden ? "off" : "on"); } catch {}
  });
  // Optional voice audio diagnostic (docked below the water, never overlaying it).
  const scopeBtn = document.getElementById("voice-scope-toggle");
  const diagSlot = document.getElementById("voice-diag");
  if (w.__cast.voice && scopeBtn && diagSlot) {
    const diag = mountVoiceDiag(diagSlot, () => w.__cast.voice);
    const setScope = (on) => {
      diag.show(on);
      scopeBtn.setAttribute("aria-pressed", String(on));
    };
    diag.onHide(() => setScope(false));
    scopeBtn.hidden = false;
    scopeBtn.addEventListener("click", () => setScope(diagSlot.hidden));
    const qScope = new URLSearchParams(location.search).get("scope");
    if (qScope === "1") setScope(true);
  }
  doc.addEventListener("pointerdown", () => {
    for (const p of pickers) p.open = false;
  });
  const update = () => {
    const label = w.__cast.playingDemo && w.__cast.paused
      ? "Resume demo"
      : w.__cast.playingDemo
      ? "Pause demo"
      : "Play demo";
    const compactLabels =
      matchMedia("(max-width:720px)").matches || shortLandscape.matches;
    const visibleLabel = compactLabels ? label.replace(" demo", "") : label;
    if (demo.textContent !== visibleLabel) demo.textContent = visibleLabel;
    if (demo.getAttribute("aria-label") !== label)
      demo.setAttribute("aria-label", label);
  };
  setInterval(update, 120);
  // The engine owns held keys even when the outer page has keyboard focus.
  addEventListener("blur", () => w.dispatchEvent(new w.Event("blur")));
  for (const type of ["keydown", "keyup"]) {
    addEventListener(type, (e) => {
      if (
        e.target.closest("a,summary,.menu") ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      if (e.code === "Space" && e.target.closest("button")) return;
      if (
        ![
          "ArrowLeft",
          "ArrowRight",
          "ArrowUp",
          "ArrowDown",
          "Space",
          "KeyD",
          "KeyP",
          "KeyS",
          "KeyR",
          "KeyT",
          "KeyF",
          "Escape",
          "Period",
          "Comma",
        ].includes(e.code)
      )
        return;
      e.preventDefault();
      doc.body.dispatchEvent(
        new w.KeyboardEvent(type, {
          code: e.code,
          key: e.key,
          bubbles: true,
          repeat: e.repeat,
        })
      );
    });
  }
  w.dispatchEvent(new w.Event("resize"));
  document.body.dataset.ready = "true";
  if (new URLSearchParams(location.search).get("demo") === "1" || !location.search)
    demo.click();
}
frame.addEventListener("load", attach);
const engineURL = new URL("engine.html", location.href);
engineURL.search = location.search;
frame.src = engineURL.href;
