# PS5 Native KFC Store (14.23–14.42)

A **PS5 firmware 14.23–14.42** port of [Movinggun/ps5-native-kfc-store](https://github.com/Movinggun/ps5-native-kfc-store) that replaces the official PlayStation Store interface with your own self-hosted game catalog from a PC or NAS.

> **Disclaimer:** Source code and tools only. No games, PKGs, artwork, or Sony firmware are included or distributed. Only host content you are authorized to use.

![Latest tab in the original PlayStation Store](backend/docs/screenshots/latest.png)

## What's new in this 14.23–14.42 port

- **PS5 14.23–14.42 (ElNino) support:** Built against `ps5-payload-dev/sdk` HEAD with `clang-18` / `lld-18` `crt1.o` (`0x1400`–`0x1442` kernel offsets, `KERNEL_OFFSET_VMSPACE_VM_PMAP = 0x2e8`).
- **Native PS5 Media Tab App (`KFCS00001` — *KFC Store*):** Automatically installs a **KFC Store** shortcut in your PS5 **Media** tab (also reachable from any PC/phone at `http://<PS5-IP>:4179/`). Add, edit, delete, test, and **live-switch between saved Store servers with no PS5 reboot needed** — **no FTP needed**.
- **Passwordless open-download mode:** Leave the password blank during backend setup to allow anyone on your LAN to browse & download immediately with zero login wall.
- **Live loading & wait notifications:** Shows clear PS5 notifications from the second you send `NativeStore.elf` (*Loading... Please wait* → *Injecting...* → *Hook armed. Loading catalog...* → *Ready! Open PlayStation Store now.*).
- **Full LAN download speeds on Windows:** Bumped default speed limit from `10 Mb/s` → **`1000 Mb/s`** (up to `10000 Mb/s` uncapped) and fixed the Windows `15.6 ms` timer bug that previously capped transfers around ~12 MB/s.
- **Faster startup & browsing:** Fixed the early-launch catalog race (`3s` helper launch + `20s` catalog wait) and merged upstream `fix/kfchen-fast-start` navigation speedups.

---

## Quick Start

### 1. Start the backend on your PC or NAS
1. Download **`native-store-public-v0.2.0.zip`** (Windows) or **`.tar.gz`** (Linux) and **`NativeStore.elf`** from the [Releases](https://github.com/KacperFR/ps5-native-kfc-store-14xx/releases) page.
2. Extract the backend archive on your PC/NAS:
   - **Windows:** Double-click **`start-store.cmd`** (downloads portable Node.js automatically — no admin needed).
   - **Linux:** Install Node.js 22.13+ and run **`node start.js`**.
3. Complete the setup page in your browser:
   - Leave the admin password blank for passwordless open mode (or set one if you want to lock `/admin`)
   - Pick your PKG folders (scans PS4 & PS5 PKGs automatically)
   - Note the **PS5 server address** shown at the end (e.g. `http://192.168.1.50:4178`)
4. Keep the backend window open while using the Store.

### 2. Load `NativeStore.elf` on your PS5 (14.23–14.42)
1. Start from a **fresh PS5 boot** with the PlayStation Store closed.
2. Run **ElNino** + **`elfldr`** (port `9021`).
3. Send **`NativeStore.elf`** to `<PS5-IP>:9021`.
   - `NativeStore.elf` automatically installs the **KFC Store** app in the PS5 **Media** tab and injects into `SceShellUI` (then exits cleanly — this is normal, it won't stay listed in Active Payloads).
4. **First time only:** Open **KFC Store** in the PS5 **Media** tab (or open `http://<PS5-IP>:4179/` on your PC/phone), enter a name and your PC's LAN IP (e.g. `192.168.1.50`), and click **Save & Use**.
5. Wait for the PS5 notification:
   - **`KFC Store: Catalog ready! Open PlayStation Store.`**
6. Open the **PlayStation Store** — your self-hosted catalog will load inside the native Store UI.

---

## Managing Sources & Speeds

- **On your PS5 (or LAN browser):** Open **KFC Store** in the **Media** tab (or `http://<PS5-IP>:4179/`) anytime to add, edit, delete, health-test, or live-switch between multiple Store servers. Switching reloads the helper live with **no PS5 reboot needed** — just wait for *"New source ready!"* and reopen PlayStation Store.
- **On your PC backend:** Open **`http://<your-PC-IP>:4178/admin`** to rescan PKG folders, edit the Store layout, approve consoles, monitor downloads, or raise per-console speeds up to **`10000 Mb/s`** (uncapped).

---

## Troubleshooting

- **Using nexHEN?** Stock nexHEN hooks `JSJavaScriptExecutor.RunScript` and conflicts with Native Store. Either:
  - Set `inject_shellui=false` under `[general.debug]` in `/data/nexHEN/config.ini` and reboot, **or**
  - Use [KFCHen](https://github.com/Movinggun/KFCHen), which shares the hook cooperatively.
- **Store stays stock/blank?** Wait for **`Catalog ready!`** before opening Store. If you opened Store too early, log out and back into your PS5 user (or reboot and reload `NativeStore.elf` before opening Store).
- **Check logs over FTP:**
  - `/data/HomebrewTabRuntime/launcher-stage.txt`
  - `/data/HomebrewTabRuntime/status.txt`
  - `/data/KfcStoreProbe/runtime-family-visual.txt`

---

## Building

CI builds `NativeStore.elf`, `StoreRnpsProbe.elf`, and the backend archives automatically on Ubuntu 24.04 via [`.github/workflows/build-14xx.yml`](.github/workflows/build-14xx.yml).

## Credits & License

- Original project by [Movinggun](https://github.com/Movinggun/ps5-native-kfc-store)
- Built with [PS5 Payload SDK](https://github.com/ps5-payload-dev/sdk), [OnionHEN](https://github.com/aydencharles/onionHEN) (`286de65`), [Jansson](https://github.com/akheron/jansson), [libsodium](https://github.com/jedisct1/libsodium), and [cJSON](https://github.com/DaveGamble/cJSON)
- Released under [GPL-3.0](LICENSE)
