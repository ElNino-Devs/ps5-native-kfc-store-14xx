#include "../source/shellui/store_helper_start_policy.hpp"

#include <cassert>

int main() {
  using homebrew_tab::store_helper_retry_ms;
  using homebrew_tab::store_helper_start_due_ms;

  assert(store_helper_start_due_ms(0, true) == 0);
  assert(store_helper_start_due_ms(1000, false) == 16000);
  assert(store_helper_start_due_ms(1000, true) == 3000);

  // The direct path retains its established retry policy.
  assert(store_helper_retry_ms(false, false, 1) == 15000);
  assert(store_helper_retry_ms(false, true, 1) == 3000);

  // The fast path gets two bounded retries if the outer loader has not yet
  // unwound. It then returns to the established slower cadence.
  assert(store_helper_retry_ms(true, false, 1) == 3000);
  assert(store_helper_retry_ms(true, false, 2) == 3000);
  assert(store_helper_retry_ms(true, false, 3) == 15000);
  assert(store_helper_retry_ms(true, true, 3) == 3000);
}
