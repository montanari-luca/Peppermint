/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

/**
 * What the scripts of Peppermint's own pages share.
 */

const { MOTION, cssEasing } = ChromeUtils.importESModule(
  "moz-src:///peppermint/common/PeppermintMotion.sys.mjs"
);

// A page in the background gets few frames, so a row's animation may end late.
const LATEST_END_MS = MOTION.base * 2;

const leavingRows = new Set();

/**
 * Deletes what a row stands for while the row fades and closes its gap. The
 * deletion starts right away, so closing the page does not lose it. The page
 * waits for `rowsGone` before it rebuilds its list.
 *
 * @param {HTMLElement} row - A row in a `.mint-list`
 * @param {() => Promise} remove - Deletes the row's record
 */
export async function removeRow(row, remove) {
  const animation = collapse(row);
  try {
    await remove();
  } catch (error) {
    // Still there, so the row comes back.
    animation?.cancel();
    throw error;
  }
}

/**
 * @returns {Promise} Resolves once no row is on its way out
 */
export function rowsGone() {
  return Promise.all(leavingRows);
}

function collapse(row) {
  if (
    document.hidden ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return null;
  }
  const gap = parseFloat(getComputedStyle(row.parentElement).rowGap) || 0;
  const animation = row.animate(
    [
      {
        boxSizing: "border-box",
        overflow: "clip",
        height: `${row.getBoundingClientRect().height}px`,
        marginBlockEnd: 0,
        opacity: 1,
      },
      { opacity: 0, offset: 0.6 },
      {
        boxSizing: "border-box",
        overflow: "clip",
        height: 0,
        borderBlockWidth: 0,
        marginBlockEnd: `${-gap}px`,
        opacity: 0,
      },
    ],
    {
      duration: MOTION.base,
      easing: cssEasing(MOTION.enter),
      // Stays closed until the list is rebuilt without it.
      fill: "forwards",
    }
  );
  const gone = Promise.race([
    animation.finished.catch(() => {}),
    new Promise(resolve => setTimeout(resolve, LATEST_END_MS)),
  ]).then(() => leavingRows.delete(gone));
  leavingRows.add(gone);
  return animation;
}
