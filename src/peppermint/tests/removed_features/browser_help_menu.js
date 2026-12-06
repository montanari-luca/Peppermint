/* Any copyright is dedicated to the Public Domain.
   https://creativecommons.org/publicdomain/zero/1.0/ */

"use strict";

const REMOVED = [
  "menu_openHelp",
  "help_reportBrokenSite",
  "feedbackPage",
  "menu_HelpPopup_reportPhishingtoolmenu",
  "menu_HelpPopup_reportPhishingErrortoolmenu",
  "helpSwitchDevice",
  "menu_referralsPage",
  "appMenu-help-button2",
];
const KEPT = [
  "menu_peppermintShortcutSheet",
  "helpSafeMode",
  "troubleShooting",
  "aboutName",
];

add_task(async function test_help_and_report_items_are_gone() {
  for (const id of REMOVED) {
    ok(
      !document.getElementById(id) && !PanelMultiView.getViewNode(document, id),
      `${id} is not in the window`
    );
  }
  for (const id of KEPT) {
    ok(document.getElementById(id), `${id} stays in the Help menu`);
  }
});

add_task(async function test_help_menu_builds() {
  buildHelpMenu();
  ok(true, "The Help menu builds without the removed items");

  const helpView = PanelMultiView.getViewNode(document, "PanelUI-helpView");
  ok(helpView, "The Help subview other code reads still exists");
  PanelUI._onHelpViewShow.call(helpView);
  const items = helpView.getElementsByTagName("vbox")[0];
  ok(
    items.querySelector("#appMenu_menu_peppermintShortcutSheet"),
    "The subview lists the shortcut sheet"
  );
  for (const id of REMOVED) {
    ok(!items.querySelector(`#appMenu_${id}`), `The subview has no ${id}`);
  }
});
