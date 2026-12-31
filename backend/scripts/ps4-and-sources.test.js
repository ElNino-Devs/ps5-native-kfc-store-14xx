"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const sharp = require("sharp");

const { inspectPkg, parseSfo } = require("../src/pkg");
const { loadConfig } = require("../src/config");
const { createApp } = require("../src/server");

function buildSfo(entries) {
  const keys = [];
  const values = [];
  let keyOffset = 0;
  let valueOffset = 0;
  const descriptors = [];
  for (const [key, spec] of Object.entries(entries)) {
    const keyBuf = Buffer.from(`${key}\0`, "utf8");
    const format = typeof spec === "object" && spec.format !== undefined ? spec.format :
      typeof spec === "number" ? 0x0404 : 0x0204;
    const rawValue = typeof spec === "object" ? spec.value : spec;
    let valBuf;
    if (format === 0x0404) {
      valBuf = Buffer.alloc(4);
      valBuf.writeUInt32LE(rawValue >>> 0, 0);
    } else if (format === 0x0004) {
      valBuf = Buffer.from(String(rawValue), "utf8");
    } else {
      valBuf = Buffer.from(`${rawValue}\0`, "utf8");
    }
    const maxLen = Math.ceil(Math.max(valBuf.length, 4) / 4) * 4;
    const padded = Buffer.alloc(maxLen);
    valBuf.copy(padded);
    descriptors.push({ keyOffset, format, dataLen: valBuf.length, maxLen, valueOffset });
    keys.push(keyBuf);
    values.push(padded);
    keyOffset += keyBuf.length;
    valueOffset += maxLen;
  }
  const keyTableRaw = Buffer.concat(keys);
  const keyTablePadded = Buffer.alloc(Math.ceil(keyTableRaw.length / 4) * 4);
  keyTableRaw.copy(keyTablePadded);
  const headerSize = 20;
  const indexSize = descriptors.length * 16;
  const keysStart = headerSize + indexSize;
  const valuesStart = keysStart + keyTablePadded.length;
  const header = Buffer.alloc(headerSize);
  Buffer.from("00505346", "hex").copy(header, 0);
  header.writeUInt32LE(0x00000101, 4);
  header.writeUInt32LE(keysStart, 8);
  header.writeUInt32LE(valuesStart, 12);
  header.writeUInt32LE(descriptors.length, 16);
  const index = Buffer.alloc(indexSize);
  descriptors.forEach((d, i) => {
    const p = i * 16;
    index.writeUInt16LE(d.keyOffset, p);
    index.writeUInt16LE(d.format, p + 2);
    index.writeUInt32LE(d.dataLen, p + 4);
    index.writeUInt32LE(d.maxLen, p + 8);
    index.writeUInt32LE(d.valueOffset, p + 12);
  });
  return Buffer.concat([header, index, keyTablePadded, ...values]);
}

function buildCntPkg({
  contentId,
  cntContentType = 0x1a,
  pkgType = 0x00000001,
  entries = [],
  includeNames = false,
}) {
  const allEntries = [...entries];
  let nameBuffer = Buffer.alloc(0);
  if (includeNames) {
    const parts = [Buffer.from([0])];
    let offset = 1;
    for (const entry of allEntries) {
      if (entry.name) {
        entry.nameOffset = offset;
        const b = Buffer.from(`${entry.name}\0`, "utf8");
        parts.push(b);
        offset += b.length;
      } else {
        entry.nameOffset = 0;
      }
    }
    nameBuffer = Buffer.concat(parts);
    allEntries.unshift({ id: 0x0200, nameOffset: 0, data: nameBuffer });
  }
  const tableOffset = 0x100;
  const tableSize = allEntries.length * 32;
  let dataCursor = tableOffset + tableSize;
  const table = Buffer.alloc(tableSize);
  const payloads = [];
  allEntries.forEach((entry, i) => {
    const p = i * 32;
    table.writeUInt32BE(entry.id >>> 0, p);
    table.writeUInt32BE((entry.nameOffset || 0) >>> 0, p + 4);
    table.writeUInt32BE(dataCursor >>> 0, p + 16);
    table.writeUInt32BE(entry.data.length >>> 0, p + 20);
    payloads.push(entry.data);
    dataCursor += entry.data.length;
  });
  const header = Buffer.alloc(tableOffset);
  Buffer.from("7f434e54", "hex").copy(header, 0);
  header.writeUInt32BE(pkgType >>> 0, 4);
  header.writeUInt32BE(allEntries.length >>> 0, 0x10);
  header.writeUInt32BE(tableOffset >>> 0, 0x18);
  Buffer.from(contentId, "utf8").copy(header, 0x40);
  header.writeUInt32BE(cntContentType >>> 0, 0x74);
  return Buffer.concat([header, table, ...payloads]);
}

function buildPs5Pkg({ contentId, paramJson, iconPng }) {
  const cnt = buildCntPkg({
    contentId,
    entries: [
      { id: 0x2000, name: "param.json", data: Buffer.from(JSON.stringify(paramJson), "utf8") },
      ...(iconPng ? [{ id: 0x1200, name: "sce_sys/icon0.png", data: iconPng }] : []),
    ],
    includeNames: true,
  });
  const fih = Buffer.alloc(0x100);
  Buffer.from("7f464948", "hex").copy(fih, 0);
  fih.writeBigUInt64LE(BigInt(fih.length), 0x58);
  return Buffer.concat([fih, cnt]);
}

async function samplePng(width, height, color) {
  return sharp({ create: { width, height, channels: 4, background: color } }).png().toBuffer();
}

test("inspectPkg extracts PS4 artwork by CNT entry ID without name table and parses SFO 0x0004", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "kfc-ps4-pkg-"));
  try {
    const icon = await samplePng(64, 64, { r: 20, g: 120, b: 220, alpha: 1 });
    const hero = await samplePng(128, 72, { r: 200, g: 60, b: 80, alpha: 1 });
    const sfo = buildSfo({
      TITLE: { format: 0x0004, value: "Bloodborne Test" },
      TITLE_ID: "CUSA00900",
      CONTENT_ID: "UP9000-CUSA00900_00-BLOODBORNE0000EU",
      CATEGORY: "gd",
      APP_VER: "01.09",
      VERSION: "01.00",
      SYSTEM_VER: 0x09000000,
    });
    assert.equal(parseSfo(sfo).TITLE, "Bloodborne Test");

    const pkgBytes = buildCntPkg({
      contentId: "UP9000-CUSA00900_00-BLOODBORNE0000EU",
      cntContentType: 0x1a,
      entries: [
        { id: 0x1000, data: sfo },
        { id: 0x1200, data: icon },
        { id: 0x1220, data: hero },
      ],
      includeNames: false,
    });
    const file = path.join(dir, "bloodborne.pkg");
    await fsp.writeFile(file, pkgBytes);
    const stat = await fsp.stat(file);
    const artDir = path.join(dir, "art");
    const parsed = await inspectPkg(file, "bloodborne.pkg", stat, artDir);

    assert.equal(parsed.platform, "PS4");
    assert.equal(parsed.metadataStatus, "parsed");
    assert.equal(parsed.kind, "base");
    assert.equal(parsed.titleId, "CUSA00900");
    assert.equal(parsed.title, "Bloodborne Test");
    assert.equal(parsed.version, "01.09");
    assert.equal(parsed.minimumFirmware, "9.00");
    assert.match(parsed.coverUrl, /^\/api\/art\/[a-f0-9]+-cover\.png$/);
    assert.match(parsed.heroUrl, /^\/api\/art\/[a-f0-9]+-hero\.png\?v=2$/);
    assert.equal(fs.existsSync(path.join(artDir, `${parsed.id}-cover.png`)), true);
    assert.equal(fs.existsSync(path.join(artDir, `${parsed.id}-hero.png`)), true);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("inspectPkg supports PS4 DLC without param.sfo and non-CUSA PS4 Title IDs", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "kfc-ps4-dlc-"));
  try {
    const dlcBytes = buildCntPkg({
      contentId: "UP9000-CUSA00900_00-OLDHUNTERSDLC001",
      cntContentType: 0x1b,
      entries: [],
      includeNames: false,
    });
    const dlcFile = path.join(dir, "Old_Hunters_DLC.pkg");
    await fsp.writeFile(dlcFile, dlcBytes);
    const dlc = await inspectPkg(dlcFile, "Old_Hunters_DLC.pkg", await fsp.stat(dlcFile), path.join(dir, "art"));
    assert.equal(dlc.platform, "PS4");
    assert.equal(dlc.metadataStatus, "parsed");
    assert.equal(dlc.kind, "dlc");
    assert.equal(dlc.titleId, "CUSA00900");

    const hbSfo = buildSfo({
      TITLE: "PS4 Homebrew Tool",
      TITLE_ID: "BREW00001",
      CONTENT_ID: "IV0002-BREW00001_00-HOMEBREWAPP00001",
      CATEGORY: "gd",
      APP_VER: "01.00",
    });
    const hbFile = path.join(dir, "homebrew.pkg");
    await fsp.writeFile(hbFile, buildCntPkg({
      contentId: "IV0002-BREW00001_00-HOMEBREWAPP00001",
      cntContentType: 0x1a,
      entries: [{ id: 0x1000, data: hbSfo }],
      includeNames: false,
    }));
    const hb = await inspectPkg(hbFile, "homebrew.pkg", await fsp.stat(hbFile), path.join(dir, "art"));
    assert.equal(hb.platform, "PS4");
    assert.equal(hb.metadataStatus, "parsed");
    assert.equal(hb.kind, "base");
    assert.equal(hb.titleId, "BREW00001");
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test("live multi-folder sources API adds PS4 folder alongside PS5 folder with no restart", async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "kfc-multi-src-"));
  const ps5Dir = path.join(root, "ps5-games");
  const ps4Dir = path.join(root, "ps4-games");
  await fsp.mkdir(ps5Dir, { recursive: true });
  await fsp.mkdir(ps4Dir, { recursive: true });

  const png = await samplePng(64, 64, { r: 40, g: 160, b: 90, alpha: 1 });
  await fsp.writeFile(path.join(ps5Dir, "ps5_game.pkg"), buildPs5Pkg({
    contentId: "UP0001-PPSA11111_00-PS5TESTGAME00001",
    paramJson: {
      titleId: "PPSA11111",
      contentId: "UP0001-PPSA11111_00-PS5TESTGAME00001",
      contentVersion: "01.000.000",
      localizedParameters: { defaultLanguage: "en-US", "en-US": { titleName: "PS5 Sample" } },
    },
    iconPng: png,
  }));

  await fsp.writeFile(path.join(ps4Dir, "ps4_game.pkg"), buildCntPkg({
    contentId: "UP0001-CUSA22222_00-PS4TESTGAME00001",
    cntContentType: 0x1a,
    entries: [
      {
        id: 0x1000,
        data: buildSfo({
          TITLE: "PS4 Sample",
          TITLE_ID: "CUSA22222",
          CONTENT_ID: "UP0001-CUSA22222_00-PS4TESTGAME00001",
          CATEGORY: "gd",
          APP_VER: "01.00",
        }),
      },
      { id: 0x1200, data: png },
    ],
    includeNames: false,
  }));
  await fsp.writeFile(path.join(ps4Dir, "ps4_dlc.pkg"), buildCntPkg({
    contentId: "UP0001-CUSA22222_00-PS4TESTDLC000001",
    cntContentType: 0x1b,
    entries: [],
    includeNames: false,
  }));
  await fsp.writeFile(path.join(ps4Dir, "ps4_homebrew.pkg"), buildCntPkg({
    contentId: "IV0002-BREW00042_00-PS4HOMEBREW00042",
    cntContentType: 0x1a,
    entries: [
      {
        id: 0x1000,
        data: buildSfo({
          TITLE: "PS4 Homebrew Sample",
          TITLE_ID: "BREW00042",
          CONTENT_ID: "IV0002-BREW00042_00-PS4HOMEBREW00042",
          CATEGORY: "gd",
          APP_VER: "01.00",
        }),
      },
    ],
    includeNames: false,
  }));

  const configPath = path.join(root, "config.json");
  await fsp.writeFile(configPath, JSON.stringify({
    listen: { host: "127.0.0.1", port: 0 },
    publicOrigin: "http://127.0.0.1:4178",
    dataDirectory: "./data",
    catalogFile: "./catalog.json",
    packageDirectories: [{ id: "ps5", path: ps5Dir }],
    artworkDirectories: [],
    metadataDirectory: "./metadata",
    artworkEnrichment: false,
    campaignArtwork: false,
    scan: { enabled: true, intervalSeconds: 300, settleSeconds: 0, maxDepth: 10 },
    autoApproveConsoles: true,
    openAccess: true,
    defaultSpeedLimitMbps: 1000,
  }, null, 2));

  // loadConfig validates port >= 1, so set 4178 in config and listen on ephemeral port 0.
  const cfg = JSON.parse(await fsp.readFile(configPath, "utf8"));
  cfg.listen.port = 4178;
  await fsp.writeFile(configPath, JSON.stringify(cfg, null, 2));

  const config = loadConfig(configPath);
  const app = createApp(config);
  await app.initialScan;

  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  const { port } = app.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Initially only the PS5 folder is indexed.
    const initial = await fetch(`${baseUrl}/api/admin/sources`).then(r => r.json());
    assert.equal(initial.sources.length, 1);
    assert.equal(initial.sources[0].id, "ps5");
    assert.equal(initial.sources[0].ps5Packages, 1);
    assert.equal(initial.sources[0].ps4Packages, 0);

    // 2. Check the PS4 folder before adding it.
    const check = await fetch(`${baseUrl}/api/admin/sources/check-directory`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: ps4Dir, scanPackages: true }),
    }).then(r => r.json());
    assert.equal(check.readable, true);
    assert.equal(check.pkgFilesTotal, 3);
    assert.equal(check.ps4Packages, 3);
    assert.equal(check.ps5Packages, 0);

    // 3. Reject duplicate paths.
    const dupRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sources: [{ id: "ps5", path: ps5Dir }, { id: "ps5b", path: ps5Dir }] }),
    });
    assert.equal(dupRes.status, 400);

    // 4. Add the PS4 folder live via PUT /api/admin/sources.
    const updatedRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sources: [
          { id: "ps5", path: ps5Dir },
          { id: "ps4", path: ps4Dir },
        ],
      }),
    });
    assert.equal(updatedRes.status, 200);
    const updated = await updatedRes.json();
    assert.equal(updated.sources.length, 2);
    assert.equal(updated.sources[0].ps5Packages, 1);
    assert.equal(updated.sources[1].id, "ps4");
    assert.equal(updated.sources[1].ps4Packages, 3);

    // Verify config.json persisted on disk.
    const persisted = JSON.parse(await fsp.readFile(configPath, "utf8"));
    assert.equal(persisted.packageDirectories.length, 2);
    assert.equal(persisted.packageDirectories[1].id, "ps4");

    // Verify Store preview projects both PS5 and PS4 packages!
    const preview = await fetch(`${baseUrl}/api/store/preview`, {
      headers: { "X-KFC-Native-Layout": "2" },
    }).then(r => r.json());
    const products = preview.storeSafe.categoryPages.flatMap(p => p.products);
    assert.equal(products.length, 4);
    assert.equal(products.filter(p => p.targetPlatforms?.includes("PS5")).length, 1);
    assert.equal(products.filter(p => p.targetPlatforms?.includes("PS4")).length, 3);

    // 5. Remove the PS5 folder live and confirm only PS4 packages remain.
    const ps4OnlyRes = await fetch(`${baseUrl}/api/admin/sources`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sources: [{ id: "ps4", path: ps4Dir }] }),
    });
    assert.equal(ps4OnlyRes.status, 200);
    const ps4Only = await ps4OnlyRes.json();
    assert.equal(ps4Only.sources.length, 1);
    assert.equal(ps4Only.sources[0].ps4Packages, 3);
    assert.equal(app.catalog.read().packages.size, 3);
  } finally {
    await new Promise(resolve => app.server.close(resolve));
    await fsp.rm(root, { recursive: true, force: true });
  }
});
