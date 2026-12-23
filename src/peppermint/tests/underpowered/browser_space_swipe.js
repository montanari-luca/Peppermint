/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// With the space switch animation off (Underpowered Mode, Reduced Motion),
// nothing slides the strip the rest of the way once the fingers are lifted,
// so the switch itself has to put every space in its place.

const PREF_ENABLED = "zen.underpowered.enabled";
const { DIRECTION_LEFT, DIRECTION_RIGHT } = SimpleGestureEvent;

function sendSwipe(type, direction, delta = 0) {
  const event = document.createEvent("SimpleGestureEvent");
  event.initSimpleGestureEvent(
    type,
    true,
    true,
    window,
    0,
    0,
    0,
    0,
    0,
    false,
    false,
    false,
    false,
    0,
    null,
    0,
    direction,
    delta
  );
  gNavToolbox.dispatchEvent(event);
  return event;
}

/**
 * Swipes the way SwipeTracker does: the strip follows the fingers, and the end
 * of the gesture arrives in a later task than the swipe that succeeded.
 *
 * @param {number} direction - SimpleGestureEvent.DIRECTION_LEFT or _RIGHT
 */
async function swipe(direction) {
  const mayStart = sendSwipe("MozSwipeGestureMayStart", direction);
  Assert.ok(mayStart.defaultPrevented, "The sidebar takes the swipe");
  sendSwipe("MozSwipeGestureStart", direction);
  const towards = direction === DIRECTION_RIGHT ? -1 : 1;
  for (const amount of [0.1, 0.3, 0.5]) {
    sendSwipe("MozSwipeGestureUpdate", 0, amount * towards);
  }
  Assert.ok(
    gZenWorkspaces
      .workspaceElement(gZenWorkspaces.activeWorkspace)
      .style.transform.match(/[1-9]/),
    "The strip follows the fingers"
  );
  sendSwipe("MozSwipeGesture", direction);
  await new Promise(resolve => Services.tm.dispatchToMainThread(resolve));
  sendSwipe("MozSwipeGestureEnd", 0);
  await TestUtils.waitForCondition(
    () => !gZenWorkspaces.isChangingWorkspace,
    "The switch is over"
  );
  await new Promise(resolve => requestAnimationFrame(resolve));
}

function assertSettled(message) {
  const spaces = gZenWorkspaces.getWorkspaces();
  const active = spaces.findIndex(
    space => space.uuid === gZenWorkspaces.activeWorkspace
  );
  const half = Math.floor(spaces.length / 2);
  spaces.forEach((space, index) => {
    let offset = index - active;
    if (offset > half) {
      offset -= spaces.length;
    } else if (offset < -half) {
      offset += spaces.length;
    }
    Assert.equal(
      gZenWorkspaces.workspaceElement(space.uuid).style.transform,
      `translateX(${offset * 100}%)`,
      `${message}: space ${index} is in its place`
    );
  });
  for (const essentials of document.querySelectorAll(
    "#zen-essentials .zen-essentials-container"
  )) {
    Assert.ok(
      !parseFloat(essentials.style.transform.split("(")[1]),
      `${message}: the essentials are in their place`
    );
  }
  const box = gNavToolbox.getBoundingClientRect();
  const strip = gZenWorkspaces.activeWorkspaceElement.getBoundingClientRect();
  Assert.ok(
    strip.left >= box.left - 1 && strip.right <= box.right + 1,
    `${message}: the active space is inside the sidebar`
  );
}

async function testSwipes(label) {
  const spaces = gZenWorkspaces.getWorkspaces();
  await gZenWorkspaces.changeWorkspace(spaces[0]);
  Assert.ok(
    !gZenWorkspaces.spaceSwitchAnimationEnabled,
    `${label}: the space switch is not animated`
  );
  const forward = gZenWorkspaces.naturalScroll
    ? DIRECTION_LEFT
    : DIRECTION_RIGHT;
  const back = forward === DIRECTION_RIGHT ? DIRECTION_LEFT : DIRECTION_RIGHT;

  await swipe(forward);
  Assert.equal(
    gZenWorkspaces.activeWorkspace,
    spaces[1].uuid,
    `${label}: the swipe moves to the next space`
  );
  assertSettled(`${label}, forward`);

  await swipe(back);
  Assert.equal(
    gZenWorkspaces.activeWorkspace,
    spaces[0].uuid,
    `${label}: the swipe moves back`
  );
  assertSettled(`${label}, back`);

  // Past the first space there is nowhere to go.
  await swipe(back);
  Assert.equal(
    gZenWorkspaces.activeWorkspace,
    spaces[0].uuid,
    `${label}: a swipe past the first space stays there`
  );
  assertSettled(`${label}, past the edge`);
}

add_setup(async function () {
  await gZenWorkspaces.promiseInitialized;
  await SpecialPowers.pushPrefEnv({
    set: [
      ["zen.workspaces.wrap-around-navigation", false],
      // The edges only move spaces here, not the library or a new space.
      ["zen.workspaces.swipe-actions.edge-actions", false],
    ],
  });
  const original = gZenWorkspaces.activeWorkspace;
  const added = [];
  while (gZenWorkspaces.getWorkspaces().length < 3) {
    const space = await gZenWorkspaces.createAndSaveWorkspace("Swipe test");
    added.push(space.uuid);
  }
  registerCleanupFunction(async () => {
    Services.prefs.clearUserPref(PREF_ENABLED);
    await gZenWorkspaces.changeWorkspaceWithID(original);
    for (const uuid of added) {
      await gZenWorkspaces.removeWorkspace(uuid);
    }
  });
});

add_task(async function test_swipe_in_underpowered_mode() {
  Services.prefs.setBoolPref(PREF_ENABLED, true);
  await testSwipes("Underpowered");
  Services.prefs.setBoolPref(PREF_ENABLED, false);
});

add_task(async function test_swipe_with_reduced_motion() {
  const override = window.gReduceMotionOverride;
  window.gReduceMotionOverride = true;
  try {
    await testSwipes("Reduced Motion");
  } finally {
    window.gReduceMotionOverride = override;
  }
});
