#!/usr/bin/env bash
# Optional diagnostic ELF. This script builds locally and never sends it to a PS5.
set -euo pipefail

root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
sdk=${PS5_PAYLOAD_SDK:-"$root/toolchains/ps5-payload-sdk"}
out="$root/apps/store-rnps-probe/build"
if [[ ! -f "$sdk/target/lib/crt1.o" ||
      ! -f "$root/apps/kfc-shop/native/tooling/prospero-clang18" ]]; then
    echo "PS5 Payload SDK not found at $sdk" >&2
    exit 2
fi
mkdir -p "$out"

export PS5_PAYLOAD_SDK="$sdk"
extra_path="$sdk/bin"
[[ -d "$sdk/win" ]] && extra_path="$sdk/win:$extra_path"
[[ -d /clang64/bin ]] && extra_path="$extra_path:/clang64/bin"
PATH="$extra_path:$PATH" \
    sh "$root/apps/kfc-shop/native/tooling/prospero-clang18" \
    -std=c11 -Os -Wall -Wextra -Werror -Wno-visibility -D_BSD_SOURCE \
    -L"$sdk/target/lib" -L"$sdk/target/user/homebrew/lib" \
    -Wl,--build-id=none \
    -o "$out/StoreRnpsProbe.elf" \
    "$root/apps/store-rnps-probe/main.c" \
    "$root/apps/kfc-shop/native/self-updater/self_update_sha256.c" \
    "$sdk/target/lib/crt1.o" -lc -lkernel_web \
    -lSceLibcInternal -lSceNet

python3 - "$out/StoreRnpsProbe.elf" <<'PY'
import hashlib
import struct
import sys
from pathlib import Path

path = Path(sys.argv[1])
data = path.read_bytes()
if (len(data) < 64 or len(data) > 1024 * 1024 or
        data[:9] != b'\x7fELF\x02\x01\x01\x00\x00' or
        struct.unpack_from('<H', data, 18)[0] != 62 or
        struct.unpack_from('<Q', data, 24)[0] == 0 or
        struct.unpack_from('<H', data, 56)[0] != 4):
    raise SystemExit('Unexpected ELF ABI, architecture, entry, or size')
digest = hashlib.sha256(data).hexdigest()
(path.parent / (path.name + '.sha256')).write_text(
    f'{digest}  {path.name}\n', encoding='ascii')
print(f'{path.name}: {len(data)} bytes, SHA-256 {digest}')
PY
