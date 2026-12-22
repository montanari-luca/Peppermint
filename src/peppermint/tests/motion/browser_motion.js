/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { MOTION } = ChromeUtils.importESModule(
  "moz-src:///peppermint/common/PeppermintMotion.sys.mjs"
);

const RIGHT_SIDE_PREF = "zen.tabs.vertical.right-side";
const TOAST_ID = "zen-background-tab-opened-toast";
const PAGE = "https://example.com/";

function nextFrame() {
  return new Promise(resolve => requestAnimationFrame(resolve));
}

function toast() {
  const container = document.getElementById("zen-toast-container");
  return [...container.children].find(child => child._messageId == TOAST_ID);
}

function contentWrapper() {
  return document.getElementById("zen-appcontent-wrapper");
}

function setReduceMotion(value) {
  window.gReduceMotionOverride = value;
}

add_setup(async function () {
  await gZenWorkspaces.promiseInitialized;
  await SimpleTest.promiseFocus(window);
  const override = window.gReduceMotionOverride;
  setReduceMotion(false);
  // A tab with a page: the empty tab has no width to follow.
  const tab = await BrowserTestUtils.openNewForegroundTab(gBrowser, PAGE);
  registerCleanupFunction(() => {
    window.gReduceMotionOverride = override;
    gZenCompactModeManager.preference = false;
    BrowserTestUtils.removeTab(tab);
  });
});

add_task(function test_timings_match_the_stylesheet() {
  const style = getComputedStyle(document.documentElement);
  for (const name of ["fast", "base", "slow"]) {
    Assert.equal(
      style.getPropertyValue(`--peppermint-motion-${name}`).trim(),
      `${MOTION[name]}ms`,
      `${name} is the same in scripts and stylesheets`
    );
  }
  for (const name of ["enter", "leave"]) {
    Assert.deepEqual(
      style
        .getPropertyValue(`--peppermint-motion-${name}`)
        .match(/[\d.]+/g)
        .map(Number),
      MOTION[name],
      `The ${name} curve is the same in scripts and stylesheets`
    );
  }
});

add_task(async function test_tab_row_does_not_wait_for_an_idle_moment() {
  const manager = gZenVerticalTabsManager;
  const canAnimate = manager._canAnimateItemOpen;
  const start = manager._startItemOpenAnimation;
  // Zen turns these animations off in tests.
  manager._canAnimateItemOpen = item => item.isConnected;
  let started = 0;
  const { promise, resolve } = Promise.withResolvers();
  manager._startItemOpenAnimation = function (...args) {
    started++;
    resolve();
    return start.apply(this, args);
  };
  // Leaves no idle time at all.
  let busy = true;
  const spin = () => {
    const end = performance.now() + 10;
    while (performance.now() < end) {
      // Keep the main thread busy.
    }
    if (busy) {
      setTimeout(spin, 0);
    }
  };
  const row = document.createXULElement("hbox");
  try {
    spin();
    gBrowser.selectedTab.after(row);
    manager.animateItemOpen(row);
    Assert.equal(row.style.opacity, "0", "The row starts out invisible");
    await nextFrame();
    await nextFrame();
    Assert.equal(started, 1, "It is on its way within two frames");
    await promise;
    await TestUtils.waitForCondition(
      () => parseFloat(getComputedStyle(row).opacity) == 1,
      "And ends up visible"
    );
  } finally {
    busy = false;
    row.remove();
    manager._canAnimateItemOpen = canAnimate;
    manager._startItemOpenAnimation = start;
  }
});

/**
 * @param {Function} act - Toggles compact mode
 * @returns {Promise<number[]>} The widths the page had, one after the other
 */
async function widthsDuring(act) {
  const browser = gBrowser.selectedBrowser;
  const widths = [];
  const observer = new ResizeObserver(() => {
    const width = Math.round(browser.getBoundingClientRect().width);
    if (widths.at(-1) !== width) {
      widths.push(width);
    }
  });
  observer.observe(browser);
  await nextFrame();
  await nextFrame();
  act();
  Assert.ok(
    document.documentElement.hasAttribute("zen-compact-animating"),
    "The sidebar slides"
  );
  await TestUtils.waitForCondition(
    () => !document.documentElement.hasAttribute("zen-compact-animating"),
    "The slide ends"
  );
  // The last inline style goes a frame later.
  await TestUtils.waitForCondition(
    () => !gNavToolbox.style.transition,
    "The toolbox can transition again"
  );
  await nextFrame();
  await nextFrame();
  observer.disconnect();
  return widths;
}

function checkNothingLeft() {
  for (const property of [
    "margin-left",
    "margin-right",
    "transform",
    "clip-path",
  ]) {
    Assert.equal(
      gNavToolbox.style.getPropertyValue(property),
      "",
      `The toolbox keeps no inline ${property}`
    );
    Assert.equal(
      contentWrapper().style.getPropertyValue(property),
      "",
      `The page keeps no inline ${property}`
    );
  }
  Assert.equal(
    document.getElementById("browser").style.overflow,
    "",
    "The window no longer clips"
  );
  Assert.ok(!gNavToolbox.hasAttribute("animate"), "No animate attribute");
  Assert.equal(
    contentWrapper()
      .getAnimations()
      .filter(animation => !animation.transitionProperty).length,
    0,
    "No animation is held"
  );
}

async function checkSlides(side) {
  // The toolbox stays put when the pointer is over it.
  EventUtils.synthesizeMouseAtCenter(gBrowser.selectedBrowser, {
    type: "mousemove",
  });
  const hidden = await widthsDuring(() => {
    gZenCompactModeManager.preference = true;
  });
  Assert.equal(hidden.length, 2, `${side}: one new width when it hides`);
  Assert.greater(hidden[1], hidden[0], `${side}: the page gets wider`);
  checkNothingLeft();

  const shown = await widthsDuring(() => {
    gZenCompactModeManager.preference = false;
  });
  Assert.deepEqual(
    shown,
    [hidden[1], hidden[0]],
    `${side}: one new width when it shows, the first one`
  );
  checkNothingLeft();

  await widthsDuring(() => {
    gZenCompactModeManager.preference = true;
    gZenCompactModeManager.preference = false;
  });
  Assert.ok(
    gZenCompactModeManager.preference,
    `${side}: a second toggle during the slide is ignored`
  );
  checkNothingLeft();
  await widthsDuring(() => {
    gZenCompactModeManager.preference = false;
  });
  checkNothingLeft();
}

add_task(async function test_sidebar_slide_lays_the_page_out_once() {
  await checkSlides("Left");
});

add_task(async function test_sidebar_slide_on_the_right() {
  const sidebarIsOnRight = async right => {
    await TestUtils.waitForCondition(
      () =>
        gZenCompactModeManager.sidebarIsOnRight == right &&
        gNavToolbox.getBoundingClientRect().x >
          gBrowser.selectedBrowser.getBoundingClientRect().x ==
          right,
      `The tabs are on the ${right ? "right" : "left"}`
    );
    await nextFrame();
    await nextFrame();
  };
  await SpecialPowers.pushPrefEnv({ set: [[RIGHT_SIDE_PREF, true]] });
  await sidebarIsOnRight(true);
  await checkSlides("Right");
  await SpecialPowers.popPrefEnv();
  await sidebarIsOnRight(false);
});

add_task(async function test_reduced_motion_skips_the_slide() {
  setReduceMotion(true);
  gZenCompactModeManager.preference = true;
  Assert.ok(
    !document.documentElement.hasAttribute("zen-compact-animating"),
    "The sidebar goes at once"
  );
  await TestUtils.waitForCondition(
    () => !gNavToolbox.style.transition,
    "The toolbox can transition again"
  );
  checkNothingLeft();
  gZenCompactModeManager.preference = false;
  await TestUtils.waitForCondition(
    () => !gNavToolbox.style.transition,
    "The toolbox can transition again"
  );
  checkNothingLeft();
  setReduceMotion(false);
});

add_task(async function test_toast_shown_while_leaving_stays() {
  gZenUIManager.showToast(TOAST_ID, { timeout: 60000 });
  await TestUtils.waitForCondition(toast, "The toast shows");
  const first = toast();
  Assert.equal(first.getAnimations().length, 1, "It fades in");
  await first.getAnimations()[0].finished;

  gZenUIManager.hideToast(TOAST_ID);
  Assert.equal(first.getAnimations().length, 1, "It fades out");
  gZenUIManager.showToast(TOAST_ID, { timeout: 60000 });
  // Longer than the hide would have taken.
  // eslint-disable-next-line mozilla/no-arbitrary-setTimeout
  await new Promise(resolve => setTimeout(resolve, MOTION.base * 2));
  Assert.equal(toast(), first, "The same toast is still there");
  Assert.equal(getComputedStyle(first).opacity, "1", "In full");

  gZenUIManager.hideToast(TOAST_ID);
  await TestUtils.waitForCondition(() => !toast(), "It leaves in the end");
});

add_task(async function test_toast_does_not_move_with_reduced_motion() {
  setReduceMotion(true);
  gZenUIManager.showToast(TOAST_ID, { timeout: 60000 });
  await TestUtils.waitForCondition(toast, "The toast shows");
  Assert.equal(toast().getAnimations().length, 0, "It is simply there");
  gZenUIManager.hideToast(TOAST_ID);
  Assert.ok(!toast(), "And gone at once");
  setReduceMotion(false);
});
