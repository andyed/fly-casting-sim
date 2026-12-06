// A fixed shoulder and head make the rod stops comparable at thumb size.
// The line controls zoom in on the pinch and the open hand.
const body = '<circle class="head" cx="16" cy="11" r="3.1"/><path class="body" d="M15 17l-2 12m2-12 4 2"/>';
const poses = {
  back: body + '<path class="arm" d="m16 17-3 5-5-8"/><path class="rod" d="M9 16 3 4Q2 2 1 2"/>',
  forward: body + '<path class="arm" d="m16 17 4 6 6-8"/><path class="rod" d="m25 17 8-13q1-2 2-2"/>',
  down: body + '<path class="arm" d="m16 17 4 8 6-2"/><path class="rod" d="m24 24 14-3"/>',
  strip: '<path class="rod" d="M36 12q-9 0-17 5"/><path class="arm" d="m6 28 7-10 4-3q3-2 5 0l-3 3 4-1q2 1 1 3l-5 5-6 1"/><path class="direction" d="M18 6H4m4-3L4 6l4 3"/>',
  shoot: '<path class="rod" d="M2 10q9 3 17 0t16-3m-4-3 4 3-4 3"/><path class="arm" d="m4 26 7-7 2-5q1-2 3 0l-1 6 8-5m-6 7 9-5m-8 8 8-4-6 6-7 2"/>',
};

export function motionGlyph(action) {
  return `<svg aria-hidden="true" focusable="false" class="motion-glyph" viewBox="0 0 40 32"
    fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"
    stroke-linejoin="round">${poses[action]}</svg>`;
}
