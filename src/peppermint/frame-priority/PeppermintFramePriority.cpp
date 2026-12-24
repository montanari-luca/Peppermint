/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

#include "mozilla/PeppermintFramePriority.h"

#include <mach/mach.h>
#include <mach/task_policy.h>
#include <pthread.h>
#include <pthread/qos.h>

#include "nsThreadUtils.h"

namespace mozilla {

// "May draw UI, not known to be in front": priorities are honoured, without
// the extra boost of the active app.
static constexpr task_role_t kDrawingRole = TASK_DEFAULT_APPLICATION;

// macOS sets its role about 20 ms after launch; the later checks are for a
// machine that is slow to start it.
static constexpr uint32_t kRoleChecksMs[] = {100, 1000, 5000, 15000};

static void EnsureDrawingRole() {
  task_category_policy_data_t policy = {TASK_UNSPECIFIED};
  mach_msg_type_number_t count = TASK_CATEGORY_POLICY_COUNT;
  boolean_t getDefault = FALSE;
  if (task_policy_get(mach_task_self(), TASK_CATEGORY_POLICY,
                      reinterpret_cast<task_policy_t>(&policy), &count,
                      &getDefault) == KERN_SUCCESS &&
      policy.role == kDrawingRole) {
    return;
  }

  policy.role = kDrawingRole;
  if (task_policy_set(mach_task_self(), TASK_CATEGORY_POLICY,
                      reinterpret_cast<task_policy_t>(&policy),
                      TASK_CATEGORY_POLICY_COUNT) != KERN_SUCCESS) {
    NS_WARNING("Could not give this process a drawing role");
  }
}

void PeppermintKeepDrawingRole() {
  EnsureDrawingRole();
  for (uint32_t delay : kRoleChecksMs) {
    (void)NS_DelayedDispatchToCurrentThread(
        NS_NewRunnableFunction("PeppermintKeepDrawingRole",
                               [] { EnsureDrawingRole(); }),
        delay);
  }
}

}  // namespace mozilla

extern "C" void peppermint_raise_frame_thread() {
  pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
}
