/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Firefox 162 turns drag-and-drop.js into this module, and Zen's
// ZenDragAndDrop.js imports TabDragAndDrop from it (into the window's global).
// On Firefox 161 the class is still a global that drag-and-drop.js defines on
// the window before ZenDragAndDrop.js runs.
export const TabDragAndDrop = globalThis.TabDragAndDrop;
