#pragma once

#include <cstdint>
#include <mutex>

namespace homebrew_tab {

enum class StoreSearchMailboxStatusResult { unrelated, rejected, accepted };

struct StoreSearchMailboxStatusSnapshot {
  std::uint8_t phase = 0;
  std::uint16_t polls = 0;
  std::uint16_t submitted = 0;
  std::uint16_t rejected = 0;
  std::uint16_t errors = 0;
  std::uint32_t last_sequence = 0;
  std::uint32_t request_tag = 0;
};

// A matching phase-5 Store submission status acknowledges the pending query.
// Call only for ConsoleLog from the exact Store executor.
class StoreSearchMailboxStatusChannel {
public:
  void arm();
  StoreSearchMailboxStatusResult push_message_utf16(
      const std::uint16_t *message, int length);
  bool take_latest(StoreSearchMailboxStatusSnapshot &snapshot);
  void disarm();

private:
  std::mutex mutex_;
  StoreSearchMailboxStatusSnapshot latest_{};
  bool armed_ = false;
  bool has_latest_ = false;
};

} // namespace homebrew_tab
