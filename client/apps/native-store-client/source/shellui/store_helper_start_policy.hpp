// SPDX-License-Identifier: GPL-3.0-or-later
#pragma once

#include <cstdint>

namespace homebrew_tab {

// The direct hook retains its proven delay before the nested port-9021 helper
// load. A live KFCHen broker permits a shorter delay after the ShellUI marker:
// the outer launcher observes that marker and returns before the helper send.
inline std::uint64_t store_helper_start_due_ms(std::uint64_t marker_clock,
                                                bool broker_mode) {
  if (!marker_clock) return 0;
  return marker_clock + (broker_mode ? 2000u : 3000u);
}

inline std::uint64_t store_helper_retry_ms(bool broker_mode,
                                            bool launch_pending,
                                            unsigned launch_attempts) {
  (void)broker_mode;
  if (launch_pending || launch_attempts < 3) return 3000u;
  return 15000u;
}

} // namespace homebrew_tab
