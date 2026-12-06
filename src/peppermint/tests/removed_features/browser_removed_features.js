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
    template.content?.querySelector(`#${CSS.escape(id)}`)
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

// Loading a missing chrome, resource or moz-src address crashes the browser
// in automation, so each address is resolved to its file, which must be
// absent.
function isShipped(url) {
  let file;
  try {
    const uri = Services.io.newURI(url);
    file = uri.schemeIs("chrome")
      ? Cc["@mozilla.org/chrome/chrome-registry;1"]
          .getService(Ci.nsIChromeRegistry)
          .convertChromeURL(uri)
      : Services.io.newURI(
          Services.io
            .getProtocolHandler(uri.scheme)
            .QueryInterface(Ci.nsISubstitutingProtocolHandler)
            .resolveURI(uri)
        );
  } catch {
    return false;
  }
  try {
    NetUtil.newChannel({ uri: file, loadUsingSystemPrincipal: true })
      .open()
      .close();
    return true;
  } catch {
    return false;
  }
}

add_task(async function test_modules_are_not_shipped() {
  ok(
    isShipped("resource:///modules/ZenCustomizableUI.sys.mjs"),
    "a shipped module is found"
  );
  for (const [id, feature] of features()) {
    for (const url of feature.modules) {
      ok(!isShipped(url), `${id}: ${url} is not in the build`);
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
