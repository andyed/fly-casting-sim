// mindbendingpixels.com serves the pages without their .html.
const page = (name) => new RegExp(`/${name}(\\.html)?$`).test(location.pathname);
const current = page("study")
  ? "Cast study"
  : page("design")
  ? "Stroke designer"
  : "Simulator";
const destinations = [
  ["Simulator", "./"],
  ["Stroke designer", "./design.html"],
  ["Essay", "./essay/"],
  ["Faults", "./faults/videos.html"],
  ["Cast library", "./casts/"],
  ["Reference", "./reference/"],
  ["Casting guide", "./controls/"],
  ["What’s new", "./changelog/"],
  ["GitHub", "https://github.com/andyed/fly-casting-sim"],
];
const header = document.querySelector("[data-header]");
header.innerHTML =
  '<a class="wordmark" href="./"><img alt="Fly casting sim" src="ui/wordmark.svg"></a><button class="menu" aria-expanded="false" aria-controls="site-links">Menu</button><nav id="site-links" aria-label="Site"></nav>';
if (current === "Cast study")
  document.querySelector(".primary").href = "./";
const nav = header.querySelector("nav");
for (const [name, url] of destinations) {
  const a = document.createElement("a");
  a.href = url;
  a.textContent = name;
  if (name === current)
    a.setAttribute("aria-current", "page");
  nav.append(a);
}
const menu = header.querySelector(".menu");
if (document.body.classList.contains("instrument")) {
  menu.setAttribute("aria-label", "Menu");
  menu.title = "Site menu";
  menu.innerHTML = `<svg class="menu-glyph" aria-hidden="true" focusable="false" width="22" height="22"
    viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <path class="menu-lines" d="M3 5h18M3 12h18M3 19h18"/>
    <path class="menu-close" d="m5 5 14 14M19 5 5 19"/>
  </svg>`;
}
function setMenu(open) {
  header.classList.toggle("open", open);
  menu.setAttribute("aria-expanded", String(open));
}
menu.onclick = () => setMenu(menu.getAttribute("aria-expanded") === "false");
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || !header.classList.contains("open")) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  setMenu(false);
  menu.focus();
}, true);
document.addEventListener("pointerdown", (event) => {
  if (!menu.contains(event.target) && !nav.contains(event.target)) setMenu(false);
});
