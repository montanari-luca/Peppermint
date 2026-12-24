/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#ifndef mozilla_PeppermintFramePriority_h
#define mozilla_PeppermintFramePriority_h

// Keeps the browser's own UI smooth on a busy Mac.
//
// macOS only honours a thread's quality of service in a process that has an
// application role. It labels the GPU process "not UI", because its bundle is
// background-only, and then runs all of its threads at the default priority
// (31), next to compilers and backups; an app draws at 46 or 47.
//
// Called by the overlays in peppermint/patches/frame-priority/.

namespace mozilla {

// Gives this helper process the role of an app that draws UI. macOS assigns
// its own role during start-up, so the role is checked again for a while.
void PeppermintKeepDrawingRole();

}  // namespace mozilla

extern "C" {
// Runs the calling thread at the priority of UI work. For the threads that a
// frame waits for: style, scene building, rasterizing and compositing.
void peppermint_raise_frame_thread();
}

#endif  // mozilla_PeppermintFramePriority_h
