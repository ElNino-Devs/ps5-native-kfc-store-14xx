#include "../source/launcher/kfchen_broker_fast_path.hpp"

#include <cassert>
#include <cstdint>

namespace {

int register_stub(const KFCHenHookSubscriptionV1 *, std::uint64_t *) {
  return 0;
}
int unregister_stub(std::uint64_t) { return 0; }

KFCHenHookBrokerV1 published_broker() {
  KFCHenHookBrokerV1 broker{};
  broker.magic = KFCHEN_HOOK_BROKER_MAGIC;
  broker.abi_version = KFCHEN_HOOK_BROKER_ABI;
  broker.struct_size = sizeof(broker);
  broker.shellui_pid = 58;
  broker.generation = 123;
  broker.run_script_method = 0x1000;
  broker.application_update_method = 0x2000;
  broker.console_log_method = 0x3000;
  broker.run_script_detour = 0x1100;
  broker.application_update_detour = 0x2200;
  broker.console_log_detour = 0x3300;
  broker.register_hooks = register_stub;
  broker.unregister_hooks = unregister_stub;
  return broker;
}

struct Probe {
  bool shell_alive = true;
  bool target_clean = true;
  bool functions_executable = true;
  bool advance_heartbeat = true;
  bool change_generation = false;
  unsigned samples = 0;

  bool run(KFCHenHookBrokerV1 *broker, std::uint64_t pid = 58) {
    return homebrew_tab::kfchen_launcher_broker_ready(
        broker, pid,
        [this](std::uint64_t method, std::uint64_t detour) {
          return target_clean &&
              ((method == 0x1000 && detour == 0x1100) ||
               (method == 0x2000 && detour == 0x2200) ||
               (method == 0x3000 && detour == 0x3300));
        },
        [this](std::uint64_t address) {
          return functions_executable && address != 0;
        },
        [this, broker] {
          ++samples;
          if (advance_heartbeat) ++broker->heartbeat;
          if (change_generation) ++broker->generation;
        },
        [this] { return shell_alive; });
  }
};

} // namespace

int main() {
  auto broker = published_broker();
  Probe live;
  assert(live.run(&broker));
  assert(live.samples == 1);
  assert(broker.lease_state == 0);

  Probe absent;
  assert(!absent.run(nullptr));
  assert(absent.samples == 0);

  broker = published_broker();
  Probe stale_pid;
  assert(!stale_pid.run(&broker, 59));
  assert(stale_pid.samples == 0);

  broker = published_broker();
  broker.lease_state = KFCHEN_HOOK_BROKER_CLOSING;
  Probe closing;
  assert(!closing.run(&broker));
  assert(closing.samples == 0);

  broker = published_broker();
  broker.console_log_detour = 0x3301;
  Probe foreign_console;
  assert(!foreign_console.run(&broker));
  assert(foreign_console.samples == 0);

  broker = published_broker();
  Probe non_executable;
  non_executable.functions_executable = false;
  assert(!non_executable.run(&broker));
  assert(non_executable.samples == 0);

  broker = published_broker();
  Probe stalled;
  stalled.advance_heartbeat = false;
  assert(!stalled.run(&broker));
  assert(stalled.samples == 6);

  broker = published_broker();
  Probe changed;
  changed.change_generation = true;
  assert(!changed.run(&broker));
  assert(changed.samples == 1);

  broker = published_broker();
  Probe dead;
  dead.shell_alive = false;
  assert(!dead.run(&broker));
  assert(dead.samples == 0);
}
