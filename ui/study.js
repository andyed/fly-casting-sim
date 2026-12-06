import "./header.js?v=b3c52c45a5";
const base = "./casts/cast-5-level/9m";
const [figure, record] = await Promise.all([
  fetch(base + ".svg").then((r) => r.text()),
  fetch(base + ".json").then((r) => r.json()),
]);
const original = new DOMParser().parseFromString(figure, "image/svg+xml");
const groups = original.querySelectorAll("svg > g"),
  ns = "http://www.w3.org/2000/svg";
const get = (id) => document.getElementById(id);
get("arc").textContent = record.stroke.forwardArcDeg.toFixed(1) + "°";
get("pause").textContent = record.stroke.pauseS.toFixed(2) + " s";
get("stop").textContent = record.stroke.backStopDeg.toFixed(1) + "°";
let phase = 1,
  all = true;
function render() {
  const name = phase ? "Forward stroke" : "Back stroke",
    g = groups[phase];
  get("phase-name").textContent = name;
  get("fwd-phase").setAttribute("aria-pressed", String(!!phase));
  get("back-phase").setAttribute("aria-pressed", String(!phase));
  const seq = [...g.children]
    .filter(
      (e) =>
        e.getAttribute("stroke")?.startsWith("hsl") ||
        (e.tagName === "circle" && e.getAttribute("fill")?.startsWith("hsl"))
    )
    .slice(0, 36);
  const svg = document.createElementNS(ns, "svg");
  const points = seq
    .filter((e) => e.tagName === "polyline")
    .flatMap((e) =>
      e
        .getAttribute("points")
        .trim()
        .split(/\s+/)
        .map((p) => p.split(",").map(Number))
    );
  const x = points.map((p) => p[0]),
    y = points.map((p) => p[1]);
  const left = Math.min(...x) - 36,
    top = Math.min(...y) - 25,
    width = Math.max(...x) - left + 36,
    height = Math.max(...y) - top + 28;
  svg.setAttribute("viewBox", [left, top, width, height].join(" "));
  svg.setAttribute("role", "img");
  svg.setAttribute(
    "aria-label",
    name +
      ", " +
      (all
        ? "twelve equally spaced rod and line positions"
        : "instant " + get("instant").value + " of twelve")
  );
  for (const [i, e] of seq.entries()) {
    const step = Math.floor(i / 3) + 1;
    if (!all && step !== Number(get("instant").value)) continue;
    const n = document.importNode(e, true);
    const color = step === 12 ? "#9b4529" : step === 1 ? "#124f59" : "#48736d";
    n.setAttribute(e.tagName === "circle" ? "fill" : "stroke", color);
    n.setAttribute(
      "opacity",
      all && step > 1 && step < 12 ? String(0.33 + step * 0.035) : "1"
    );
    svg.append(n);
  }
  get("drawing").replaceChildren(svg);
  get("number").textContent = all
    ? "— select one"
    : get("instant").value + " of 12";
  get("instant").classList.toggle("overview", all);
  get("instant").setAttribute(
    "aria-valuetext",
    all
      ? "All twelve instants. Adjust to isolate one."
      : get("number").textContent
  );
  get("sequence").setAttribute("aria-pressed", String(all));
  get("caption").textContent = all
    ? "Twelve equally spaced instants. Blue marks the first position of the rod and line, rust the last."
    : "One instant in the standard cast. The framing stays fixed as you scrub.";
}
get("back-phase").onclick = () => {
  phase = 0;
  render();
};
get("fwd-phase").onclick = () => {
  phase = 1;
  render();
};
get("instant").oninput = () => {
  all = false;
  render();
};
get("sequence").onclick = () => {
  all = !all;
  render();
};
render();
