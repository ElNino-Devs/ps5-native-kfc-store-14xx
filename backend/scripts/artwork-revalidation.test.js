"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { createApp } = require("../src/server");

test("scanned and metadata artwork revalidate when the file changes", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "kfc-art-revalidate-"));
  const data = path.join(root, "data");
  const scanned = path.join(root, "scanned");
  const metadata = path.join(root, "metadata");
  const curated = path.join(root, "curated");
  const packages = path.join(root, "packages");
  await Promise.all([data, scanned, metadata, curated, packages]
    .map(directory => fs.mkdir(directory)));
  await fs.writeFile(path.join(scanned, "cover.png"), "scanned-one");
  await fs.writeFile(path.join(metadata, "hero.png"), "metadata-one");
  await fs.writeFile(path.join(curated, "cover.png"), "curated-one");
  const game = (id, number, cover) => ({
    id, title: id, platform: "PS5", cover,
    ...(id === "game1" ? { hero: { directory: "metadata", file: "hero.png" } } : {}),
    packages: [{ type: "base", titleId: `PPSA${number}`,
      contentId: `UP0000-PPSA${number}_00-EXAMPLE00000000`,
      file: { directory: "packages", file: `${id}.pkg` } }]
  });
  const catalogFile = path.join(root, "catalog.json");
  await fs.writeFile(catalogFile, JSON.stringify({ version: 1, games: [
    game("game1", "00001", { directory: "scanned", file: "cover.png" }),
    game("game2", "00002", { directory: "curated", file: "cover.png" })
  ] }));
  const app = createApp({ dataDirectory: data, catalogFile,
    origin: "http://127.0.0.1:4205", adminToken: "A".repeat(32),
    packageDirectories: new Map([["packages", packages]]),
    artworkDirectories: new Map([["scanned", scanned],
      ["metadata", metadata], ["curated", curated]]),
    artworkEnrichment: false, campaignArtwork: false,
    scan: { enabled: false }, autoApproveConsoles: true,
    defaultSpeedLimitMbps: 1000 });
  await new Promise(resolve => app.server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    app.server.closeAllConnections();
    await new Promise(resolve => app.server.close(resolve));
    await fs.rm(root, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${app.server.address().port}`;
  for (const [name, directory, file, first] of [
    ["game1.cover.png", scanned, "cover.png", "scanned-one"],
    ["game1.hero.png", metadata, "hero.png", "metadata-one"]
  ]) {
    const url = `${origin}/api/art/${name}`;
    const initial = await fetch(url);
    assert.equal(initial.status, 200);
    assert.equal(initial.headers.get("cache-control"), "public, no-cache");
    assert.equal(await initial.text(), first);
    const etag = initial.headers.get("etag");
    assert.match(etag, /^"[a-f0-9]{32}"$/);
    const same = await fetch(url, { headers: { "If-None-Match": etag } });
    assert.equal(same.status, 304);
    assert.equal(same.headers.get("etag"), etag);
    assert.equal(await same.text(), "");
    const revised = first.replace("one", "two");
    assert.equal(revised.length, first.length);
    await fs.writeFile(path.join(directory, file), revised);
    await fs.utimes(path.join(directory, file), new Date(),
      new Date(Date.now() + 5000));
    const changed = await fetch(url, { headers: { "If-None-Match": etag } });
    assert.equal(changed.status, 200);
    assert.notEqual(changed.headers.get("etag"), etag);
    assert.equal(await changed.text(), revised);
  }
  const curatedUrl = `${origin}/api/art/game2.cover.png`;
  const curatedResponse = await fetch(curatedUrl, {
    headers: { "If-None-Match": "*" } });
  assert.equal(curatedResponse.status, 200);
  assert.equal(curatedResponse.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(curatedResponse.headers.get("etag"), null);
  assert.equal(await curatedResponse.text(), "curated-one");
});
