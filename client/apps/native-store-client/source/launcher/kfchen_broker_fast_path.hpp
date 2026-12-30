// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include "../shellui/kfchen_broker_client.hpp"

#include <cstdint>

namespace homebrew_tab {

// A published, advancing broker proves that this ShellUI has passed its own
// Mono hook setup. The launcher may skip its fixed ten-second stability wait
// only while that exact broker image is leased and its hooks still point at
// the advertised methods. The injected client checks all of this again.
template <typename TargetMatches, typename Executable, typename Pause,
          typename SameShell>
bool kfchen_launcher_broker_ready(KFCHenHookBrokerV1 *broker,
                                  std::uint64_t shell_pid,
                                  TargetMatches target_matches,
                                  Executable executable, Pause pause,
                                  SameShell same_shell) {
  if (!broker || !same_shell()) return false;
  const auto generation =
      __atomic_load_n(&broker->generation, __ATOMIC_ACQUIRE);
  KFCHenBrokerLease lease(broker, generation);
  if (!lease.held()) return false;
  const auto run = broker->run_script_method;
  const auto update = broker->application_update_method;
  const auto console = broker->console_log_method;
  if (!kfchen_broker_shape(*broker, shell_pid, run, update, console) ||
      !target_matches(run, broker->run_script_detour) ||
      !target_matches(update, broker->application_update_detour) ||
      !target_matches(console, broker->console_log_detour) ||
      !executable(reinterpret_cast<std::uint64_t>(broker->register_hooks)) ||
      !executable(reinterpret_cast<std::uint64_t>(broker->unregister_hooks)))
    return false;

  const auto initial_heartbeat =
      __atomic_load_n(&broker->heartbeat, __ATOMIC_ACQUIRE);
  for (unsigned sample = 0; sample < 6; ++sample) {
    pause();
    if (!same_shell() ||
        __atomic_load_n(&broker->generation, __ATOMIC_ACQUIRE) != generation ||
        (__atomic_load_n(&broker->lease_state, __ATOMIC_ACQUIRE) &
         KFCHEN_HOOK_BROKER_CLOSING))
      return false;
    if (kfchen_heartbeat_advanced(
            initial_heartbeat,
            __atomic_load_n(&broker->heartbeat, __ATOMIC_ACQUIRE)))
      return true;
  }
  return false;
}

} // namespace homebrew_tab
