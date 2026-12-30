# PS5 Native KFC Store (14.23–14.42)

A **PS5 firmware 14.23–14.42** port of [Movinggun/ps5-native-kfc-store](https://github.com/Movinggun/ps5-native-kfc-store) that replaces the official PlayStation Store interface with your own self-hosted game catalog from a PC or NAS.

> **Disclaimer:** Source code and tools only. No games, PKGs, artwork, or Sony firmware are included or distributed. Only host content you are authorized to use.

![Latest tab in the original PlayStation Store](backend/docs/screenshots/latest.png)

## What's different in this 14.23–14.42 build

- **Built for PS5 14.23–14.42 (ElNino):** Compiled against `ps5-payload-dev/sdk` HEAD with `clang-18` / `lld-18` `crt1.o` (`0x1400`–`0x1442` kernel offsets, `KERNEL_OFFSET_VMSPACE_VM_PMAP = 0x2e8`).
- **First-time setup keyboard on PS5:** No FTP needed — on first launch, `NativeStore.elf` automatically opens the PS5 keyboard so you just type your PC's IP (e.g. `192.168.1.50`), tests `/api/health`, saves it, and starts right away.
- **Faster startup & browsing:** Fixed the early-launch catalog race (`3s` helper start + `20s` catalog wait) and merged upstream `fix/kfchen-fast-start` navigation speedups.
- **1000 Mb/s default speed limit:** Bumped default backend download limit from `10 Mb/s` to `1000 Mb/s`.

---

## Quick Start

### 1. Start the backend on your PC or NAS
1. Download **`native-store-public-v0.2.0.zip`** (Windows) or **`.tar.gz`** (Linux) and **`NativeStore.elf`** from the [Releases](https://github.com/KacperFR/ps5-native-kfc-store-14xx/releases) page.
2. Extract the backend archive on your PC/NAS:
   - **Windows:** Double-click **`start-store.cmd`** (downloads portable Node.js automatically — no admin needed).
   - **Linux:** Install Node.js 22.13+ and run **`node start.js`**.
3. Complete the setup page in your browser:
   - Set an admin password
   - Pick your PKG folders (scans PS4 & PS5 PKGs automatically)
   - Note the **PS5 server address** shown at the end (e.g. `http://192.168.1.50:4178`)
4. Keep the backend window open while using the Store.

### 2. Load `NativeStore.elf` on your PS5 (14.23–14.42)
1. Start from a **fresh PS5 boot** with the PlayStation Store closed.
2. Run **ElNino** + **`elfldr`** (port `9021`).
3. Send **`NativeStore.elf`** to `<PS5-IP>:9021`.
4. **First time only:** When the PS5 keyboard pops up, enter your PC's LAN IP (e.g. `192.168.1.50` or `192.168.1.50:4178`) and press **Done**. It checks the connection and saves it automatically for future boots.
5. Wait for the PS5 notification:
   - **`KFC Store: Hook armed. Loading catalog...`**
   - **`KFC Store: Catalog ready! Open PlayStation Store.`**
6. Open the **PlayStation Store** — your self-hosted catalog will load inside the native Store UI.

---

## Managing your Store & Speeds

Open **`http://<your-PC-IP>:4178/admin`** in your browser to:
- **Catalog:** Rescan PKG folders, edit titles, or hide/show games.
- **Native Store:** Customize tabs, shelves, banners, and layouts.
- **Consoles:** Approve consoles and adjust per-console download speed limits (default is `1000 Mb/s`, up to `10000 Mb/s`).
- **Downloads:** Monitor live PS5 downloads and transfer speeds.

---

## Troubleshooting

- **Using nexHEN?** Stock nexHEN hooks `JSJavaScriptExecutor.RunScript` and conflicts with Native Store. Either:
  - Set `inject_shellui=false` under `[general.debug]` in `/data/nexHEN/config.ini` and reboot, **or**
  - Use [KFCHen](https://github.com/Movinggun/KFCHen), which shares the hook cooperatively.
- **Want to change your server IP later?** Delete `/data/kfcstore/server-origin.txt` and `/data/KfcStoreRuntime/server-origin.txt` via FTP, reboot, and send `NativeStore.elf` again to reopen the PS5 keyboard.
- **Store stays stock/blank?** Wait for **`Catalog ready!`** before opening Store. If you opened Store too early, log out and back into your PS5 user (or reboot and reload `NativeStore.elf` before opening Store).
- **Check logs over FTP:**
  - `/data/HomebrewTabRuntime/status.txt`
  - `/data/KfcStoreProbe/runtime-family-visual.txt`

---

## Building

CI builds `NativeStore.elf`, `StoreRnpsProbe.elf`, and the backend archives automatically on Ubuntu 24.04 via [`.github/workflows/build-14xx.yml`](.github/workflows/build-14xx.yml).

## Credits & License

- Original project by [Movinggun](https://github.com/Movinggun/ps5-native-kfc-store)
- Built with [PS5 Payload SDK](https://github.com/ps5-payload-dev/sdk), [OnionHEN](https://github.com/aydencharles/onionHEN) (`286de65`), [Jansson](https://github.com/akheron/jansson), [libsodium](https://github.com/jedisct1/libsodium), and [cJSON](https://github.com/DaveGamble/cJSON)
- Released under [GPL-3.0](LICENSE)
