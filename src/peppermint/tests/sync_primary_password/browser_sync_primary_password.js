/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const { Weave } = ChromeUtils.importESModule(
  "resource://services-sync/main.sys.mjs"
);
const { PasswordEngine, RustPasswordEngine } = ChromeUtils.importESModule(
  "resource://services-sync/engines/passwords.sys.mjs"
);
const { PeppermintVaultPassword } = ChromeUtils.importESModule(
  "moz-src:///peppermint/vault/PeppermintVaultPassword.sys.mjs"
);

const PRIMARY_PASSWORD = "correct horse battery";

// Reasons Sync gives on its own: schedule and score from the scheduler,
// collection_changed from push, sleep and reschedule from wake and backoff,
// cwts after "Choose what to sync", tabs from the synced tabs list.
const AUTOMATIC = [
  "schedule",
  "score",
  "collection_changed",
  "sleep",
  "reschedule",
  "cwts",
  "tabs",
];

// No reason is Sync Now; the rest are Settings, signing in and Peppermint's
// Rebase and Push overrides.
const USER = [undefined, "aboutprefs", "login", "rebase", "push"];

let engine;

add_setup(async function () {
  await Weave.Service.promiseInitialized;
  engine = Weave.Service.engineManager.get("passwords");
  Assert.ok(engine, "The passwords engine is registered");
});

async function withLockedPassword(task) {
  await PeppermintVaultPassword.change("", PRIMARY_PASSWORD);
  try {
    PeppermintVaultPassword.logout();
    await task();
  } finally {
    PeppermintVaultPassword.verify(PRIMARY_PASSWORD);
    await PeppermintVaultPassword.change(PRIMARY_PASSWORD, "");
  }
}

add_task(function test_user_sync_reasons() {
  for (const why of USER) {
    Assert.ok(Weave.Service.isUserSync(why), `${why} is started by the user`);
  }
  for (const why of AUTOMATIC) {
    Assert.ok(!Weave.Service.isUserSync(why), `${why} is automatic`);
  }
});

add_task(function test_both_engines_share_the_check() {
  Assert.equal(
    RustPasswordEngine.prototype.shouldSkipSync,
    PasswordEngine.prototype.shouldSkipSync,
    "The Rust and legacy password engines skip the same way"
  );
});

add_task(function test_no_primary_password_never_skips() {
  Assert.ok(!PeppermintVaultPassword.hasPassword, "No Primary Password");
  for (const why of [...AUTOMATIC, ...USER]) {
    Assert.ok(!engine.shouldSkipSync(why), `${why} syncs passwords`);
  }
});

add_task(async function test_locked_skips_only_automatic_syncs() {
  await withLockedPassword(() => {
    Assert.ok(!PeppermintVaultPassword.isLoggedIn, "Primary Password locked");
    for (const why of AUTOMATIC) {
      Assert.ok(engine.shouldSkipSync(why), `${why} skips passwords`);
    }
    for (const why of USER) {
      Assert.ok(!engine.shouldSkipSync(why), `${why} still syncs passwords`);
    }
  });
});

add_task(async function test_unlocked_never_skips() {
  await withLockedPassword(() => {
    Assert.ok(PeppermintVaultPassword.verify(PRIMARY_PASSWORD), "Unlocked");
    for (const why of [...AUTOMATIC, ...USER]) {
      Assert.ok(!engine.shouldSkipSync(why), `${why} syncs passwords`);
    }
  });
});
