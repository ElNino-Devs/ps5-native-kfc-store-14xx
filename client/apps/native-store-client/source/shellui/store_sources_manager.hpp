// SPDX-License-Identifier: GPL-3.0-or-later
// Lightweight local HTTP server (port 4179) for the KFC Store Media tab WebApp
// (KFCS00001). Allows adding, editing, deleting, health-testing, and switching
// saved Store backend sources right from the PS5 or any LAN browser.
#pragma once

#include <atomic>
#include <cstdint>
#include <string>

namespace homebrew_tab {

constexpr std::uint16_t kKfcSourcesManagerPort = 4179u;

struct StoreSourcesCallbacks {
  void (*notify)(const char *message) = nullptr;
};

// Start the background HTTP server on 0.0.0.0:4179 (idempotent).
// Pass the initially active origin (empty on first run before setup).
bool start_store_sources_manager(const std::string &running_origin,
                                 StoreSourcesCallbacks callbacks = {});

// Update live runtime flags shown in the WebApp UI.
void store_sources_set_runtime_state(const std::string &running_origin,
                                     bool hook_armed, bool catalog_ready);

// On first run (when no origin was configured at boot), returns the first
// source URL once the user saves & activates one in the Media tab app.
std::string store_sources_take_initial_origin();

// When switching sources on an already-running session (no reboot needed),
// returns the newly activated URL for keep_alive() to hot-reload the helper.
std::string store_sources_take_switch_origin();

} // namespace homebrew_tab
