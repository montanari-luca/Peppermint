/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * The timings of Peppermint's scripted animations, and the ones that are too
 * long to live in an overlay patch. peppermint-motion.css has the same values
 * for stylesheets; keep the two in step.
 *
 * Callers check gReduceMotion first: nothing here runs under Reduced Motion
 * or Underpowered Mode.
 */

export const MOTION = {
  // Milliseconds
  fast: 120,
  base: 180,
  slow: 260,
  // Control points, as Motion takes them
  enter: [0.2, 0.8, 0.2, 1],
  leave: [0.4, 0, 1, 1],
};

/**
 * @param {number[]} points - One of MOTION's curves
 * @returns {string} The curve as Element.animate takes it
 */
export function cssEasing(points) {
  return `cubic-bezier(${points.join(", ")})`;
}

/**
 * Slides the sidebar in or out together with the page next to it. Only
 * transforms and clips move, and the page keeps the wide layout it has
 * without the sidebar throughout, so it is laid out once per toggle instead
 * of on every frame. The caller has already pulled the sidebar out of the
 * window with a negative margin of `distance`.
 *
 * A sidebar on the left pushes the page. One on the right uncovers or covers
 * the page's end, since the page's start must not move; the page is clipped
 * where the sidebar is, because the sidebar has no background of its own.
 *
 * @param {Window} win - A browser window
 * @param {object} options
 * @param {number} options.distance - How far the sidebar moves, in pixels
 * @param {boolean} options.hiding - Whether the sidebar leaves
 * @param {boolean} options.onRight - Whether it is on the right side
 * @param {Function} options.settle - Puts the final layout in place. Runs once,
 *   in the frame the slide ends (or is interrupted).
 */
export async function slideSidebar(win, { distance, hiding, onRight, settle }) {
  const doc = win.document;
  const box = doc.getElementById("browser");
  const page = doc.getElementById("zen-appcontent-wrapper");
  const shift = onRight ? -distance : distance;
  const slide = [
    { transform: `translateX(${shift}px)` },
    { transform: "translateX(0)" },
  ];
  const uncover = [
    { clipPath: `inset(0 ${distance}px 0 0)` },
    { clipPath: "inset(0)" },
  ];
  const options = {
    duration: MOTION.base,
    easing: cssEasing(MOTION.enter),
    // Held until the final layout is in, so neither shows without the other.
    fill: "both",
  };
  const run = (element, keyframes) =>
    element.animate(hiding ? keyframes : keyframes.toReversed(), options);

  box.style.overflow = "clip";
  const animations = [
    run(win.gNavToolbox, slide),
    run(page, onRight ? uncover : slide),
  ];
  try {
    await Promise.all(animations.map(animation => animation.finished));
  } catch {
    // Interrupted: the final layout still has to go in.
  }
  settle();
  for (const animation of animations) {
    animation.cancel();
  }
  box.style.removeProperty("overflow");
}
