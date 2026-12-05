/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

// Boosts, Little Zen, Live Folders and Zen Mods are out of Peppermint for
// good. removed-features.json comes from peppermint/removed-features.json.

let gRemoved;

add_setup(async function () {
  const response = await fetch(
    getRootDirectory(gTestPath) + "removed-features.json"
  );
  gRemoved = await response.json();
});

function features() {
  return Object.entries(gRemoved);
}

function findElement(id) {
  if (document.getElementById(id)) {
    return true;
  }
  return [...document.querySelectorAll("template")].some(template =>
    template.content.querySelector(`#${CSS.escape(id)}`)
  );
}

function isActorRegistered(name) {
  try {
    ChromeUtils.registerWindowActor(name, {
      child: { esModuleURI: "resource://gre/modules/AppConstants.sys.mjs" },
    });
  } catch {
    return true;
  }
  ChromeUtils.unregisterWindowActor(name);
  return false;
}

add_task(async function test_modules_are_not_shipped() {
  for (const [id, feature] of features()) {
    for (const url of feature.modules) {
      Assert.throws(
        () => ChromeUtils.importESModule(url),
        /./,
        `${id}: ${url} is not in the build`
      );
    }
  }
});

add_task(async function test_window_has_no_entry_points() {
  for (const [id, feature] of features()) {
    for (const name of feature.globals) {
      Assert.equal(window[name], undefined, `${id}: no ${name}`);
    }
    for (const element of feature.elements) {
      Assert.ok(!findElement(element), `${id}: no #${element}`);
    }
    for (const actor of feature.actors) {
      Assert.ok(!isActorRegistered(actor), `${id}: no ${actor} actor`);
    }
  }
});

add_task(async function test_prefs_have_no_defaults() {
  for (const [id, feature] of features()) {
    for (const prefix of feature.prefPrefixes) {
      const left = Services.prefs
        .getDefaultBranch(prefix)
        .getChildList("")
        .map(name => prefix + name)
        .filter(name => !feature.keptPrefs.includes(name));
      Assert.deepEqual(left, [], `${id}: no ${prefix}* defaults`);
    }
  }
});
