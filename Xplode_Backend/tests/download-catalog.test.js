const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, readFile, rmdir, unlink, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const axios = require("axios");
const DownloadCatalog = require("../models/DownloadCatalog");
const SearchGame = require("../models/SearchGames");
const HomeGame = require("../models/HomeGames");
const { getGameDownload, readConfig, syncDownloadCatalog } = require("../services/downloadCatalog");

const config = readConfig({
  DOWNLOAD_CATALOG_URL: "https://catalog.example.org/games.json",
  DOWNLOAD_CATALOG_ALLOWED_HOSTS: "files.example.org",
  DOWNLOAD_CATALOG_TITLE_MATCHES: '{"Approved Edition":123}',
});

test("sync conditionally fetches the feed and replaces its contents only after successful validation", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "xplode-catalog-"));
  const cachePath = join(dir, "cache.json");
  await writeFile(cachePath, '{"downloads":[]}');
  t.after(async () => { await unlink(cachePath); await rmdir(dir); });
  const cachedConfig = { ...config, cachePath };
  t.mock.method(DownloadCatalog, "findOneAndUpdate", ({ _id, $or }, update) => {
    assert.equal(_id, "steamrip");
    const until = update.$set.nextSyncAt.getTime();
    assert.ok(until > $or[0].nextSyncAt.$lte.getTime());
    assert.equal(until % (6 * 60 * 60 * 1000), 0);
    assert.equal($or[1].syncKey.$ne, update.$set.syncKey);
    return { lean: async () => ({ feedUrl: config.feedUrl, syncedAt: new Date(), etag: '"previous"', approvedHosts: "files.example.org", entryVersion: 2 }) };
  });
  const write = t.mock.method(DownloadCatalog, "updateOne", async () => ({ matchedCount: 1 }));
  let response = { status: 304 };
  t.mock.method(axios, "get", async (url, options) => {
    assert.equal(url, config.feedUrl);
    assert.equal(options.headers["If-None-Match"], '"previous"');
    assert.equal(options.maxRedirects, 0);
    if (response instanceof Error) throw response;
    return response;
  });

  assert.deepEqual(await syncDownloadCatalog(cachedConfig), { status: "unchanged" });
  assert.equal(write.mock.callCount(), 0);
  response = Object.assign(new Error("Forbidden"), { response: { status: 403 } });
  await assert.rejects(syncDownloadCatalog(cachedConfig), /Forbidden/);
  response = { status: 200, data: { downloads: [{ title: "Malformed" }] } };
  await assert.rejects(syncDownloadCatalog(cachedConfig), /Invalid catalog entry/);
  assert.equal(write.mock.callCount(), 0);
  assert.equal(await readFile(cachePath, "utf8"), '{"downloads":[]}');

  response = { status: 200, headers: { etag: '"new"' }, data: { downloads: [
    { title: "Direct file", steam_appid: 456, uris: ["https://files.example.org/archive.zip"] },
    { title: "Approved Edition", uris: ["https://files.example.org/game"] },
    { title: "Pending Edition", uris: ["https://files.example.org/pending"] },
    { title: "Wrong host", steam_appid: 789, uris: ["https://files.example.org.evil.example/game"] },
  ] } };
  assert.deepEqual(await syncDownloadCatalog(cachedConfig), { status: "updated", entries: 3, unmatched: 1 });
  const snapshot = write.mock.calls[0].arguments[1].$set;
  assert.deepEqual(snapshot.entries.map(({ appId, kind }) => [appId, kind]), [[456, "file"], [null, "page"], [null, "page"]]);
  assert.equal(snapshot.etag, '"new"');
  assert.deepEqual(JSON.parse(await readFile(cachePath, "utf8")), response.data);

  response = { status: 200, headers: {}, data: { downloads: [] } };
  assert.equal((await syncDownloadCatalog(cachedConfig)).entries, 0);
  assert.deepEqual(write.mock.calls[1].arguments[1].$set.entries, []);
  assert.deepEqual(JSON.parse(await readFile(cachePath, "utf8")), response.data);
});

test("lookup selects Steam IDs and approved title matches without fetching an external feed", async (t) => {
  let hasCatalog = true;
  const read = t.mock.method(DownloadCatalog, "findOne", (_query, projection) => ({
    lean: async () => hasCatalog ? ({ entries: projection.entries.$elemMatch.$or.length > 1
      ? [{ url: "https://files.example.org/game", kind: "page" }]
      : [] }) : null,
  }));
  const missingGame = () => ({ select: () => ({ lean: async () => null }) });
  t.mock.method(SearchGame, "findOne", missingGame);
  t.mock.method(HomeGame, "findOne", missingGame);
  const network = t.mock.method(axios, "get", async () => assert.fail("Lookup must use the saved snapshot"));
  assert.deepEqual(await getGameDownload(123, config), { download: { url: "https://files.example.org/game", kind: "page" }, status: "available" });
  const [byId, byTitle] = read.mock.calls[0].arguments[1].entries.$elemMatch.$or;
  assert.deepEqual(byId, { appId: 123 });
  assert.equal(byTitle.appId, null);
  assert.ok(byTitle.titleKey.$in[0].test("approved edition free download (v1.2.3)"));
  assert.deepEqual(await getGameDownload(999, config), { download: null, status: "no_match" });
  hasCatalog = false;
  assert.deepEqual(await getGameDownload(123, config), { download: null, status: "catalog_unavailable" });
  assert.deepEqual(await getGameDownload(123, null), { download: null, status: "not_configured" });
  assert.equal(network.mock.callCount(), 0);
});

test("title lookup matches PRAGMATA's build suffix without matching another edition or App ID", async (t) => {
  const entries = [
    { appId: 111, titleKey: "pragmata free download (build 22357085)", url: "https://files.example.org/other-app" },
    { appId: null, titleKey: "pragmata deluxe edition free download (build 22357085)", url: "https://files.example.org/deluxe" },
    { appId: null, titleKey: "pragmata free download (v1.0 + deluxe edition)", url: "https://files.example.org/bundle" },
    { appId: null, titleKey: "pragmata free download (build 22357085)", url: "https://files.example.org/base", kind: "page" },
  ];
  t.mock.method(DownloadCatalog, "findOne", (_query, projection) => ({ lean: async () => {
    const filter = projection.entries.$elemMatch;
    const entry = entries.find((candidate) => filter.titleKey && candidate.appId === filter.appId
      && filter.titleKey.$regex.test(candidate.titleKey) && !filter.titleKey.$nin.some((pattern) => pattern.test(candidate.titleKey)));
    return { entries: entry ? [entry] : [] };
  } }));
  const onlyGame = { name: "PRAGMATA", type: "game" };
  t.mock.method(SearchGame, "findOne", () => ({ select: () => ({ lean: async () => onlyGame }) }));
  t.mock.method(DownloadCatalog, "aggregate", async () => []);
  t.mock.method(SearchGame, "exists", async () => null);
  let duplicate = false;
  t.mock.method(HomeGame, "exists", async () => duplicate);

  assert.deepEqual(await getGameDownload(3357650, config), {
    download: { url: "https://files.example.org/base", kind: "page" }, status: "available",
  });
  duplicate = true;
  assert.deepEqual(await getGameDownload(3357650, config), { download: null, status: "no_match" });
  duplicate = false;
  const mappedElsewhere = { ...config, approvedTitlePatterns: [/^pragmata free download \(build 22357085\)$/] };
  assert.deepEqual(await getGameDownload(3357650, mappedElsewhere), { download: null, status: "no_match" });
});

test("whole-word fallback matches the base game and filters DLC, editions, and misplaced sequel numbers", async (t) => {
  const candidate = (title, file) => ({ title, url: `https://files.example.org/${file}`, kind: "page" });
  const base = candidate("Call of Duty Modern: Warfare 4 Free Download", "base");
  let entries = [
    candidate("Call of Duty 4: Modern Warfare Free Download (v1.7)", "older"),
    candidate("Modern Warfare 4 Season Pass Free Download", "pass"),
    candidate("Modern Warfare 4 Northern Front Free Download", "unmarked-dlc"),
    candidate("Modern Warfare 4 Deluxe Edition Free Download", "deluxe"),
    candidate("Modern Warfare Free Download (Build 4)", "build-number"),
    candidate("Modern Warfares 4 Free Download", "partial-word"),
    base,
  ];
  t.mock.method(DownloadCatalog, "findOne", () => ({ lean: async () => ({ entries: [] }) }));
  t.mock.method(DownloadCatalog, "aggregate", async () => [{ entries }]);
  t.mock.method(SearchGame, "findOne", () => ({ select: () => ({ lean: async () => ({ name: "Modern Warfare 4", type: "game", dlc: [789] }) }) }));
  t.mock.method(SearchGame, "exists", async () => null);
  t.mock.method(HomeGame, "exists", async () => null);
  t.mock.method(HomeGame, "find", () => ({ select: () => ({ lean: async () => [] }) }));
  t.mock.method(SearchGame, "find", (filter) => {
    assert.deepEqual(filter.$or[0].steam_appid.$in, [789]);
    return { select: () => ({ lean: async () => [{ steam_appid: 789, type: "dlc", name: "Northern Front" }] }) };
  });

  assert.deepEqual(await getGameDownload(456, config), {
    download: { url: base.url, kind: "page" }, status: "available",
  });
  entries = entries.filter((entry) => entry !== base);
  assert.deepEqual(await getGameDownload(456, config), { download: null, status: "no_match" });
  entries = [base, candidate("Call at Dawn Modern Warfare 4 Free Download", "ambiguous")];
  assert.deepEqual(await getGameDownload(456, config), { download: null, status: "no_match" });
});

test("word lookup can match a GOTY title and will not take a different game's catalog entry", async (t) => {
  let game = { name: "Sekiro™: Shadows Die Twice - GOTY Edition", type: "game" };
  let entry = { title: "Sekiro: Shadows Die Twice Free Download (v1.06)", url: "https://files.example.org/sekiro", kind: "page" };
  t.mock.method(DownloadCatalog, "findOne", () => ({ lean: async () => ({ entries: [] }) }));
  t.mock.method(DownloadCatalog, "aggregate", async () => [{ entries: [entry] }]);
  t.mock.method(SearchGame, "findOne", () => ({ select: () => ({ lean: async () => game }) }));
  t.mock.method(SearchGame, "exists", async () => null);
  t.mock.method(HomeGame, "exists", async () => null);
  t.mock.method(SearchGame, "find", () => ({ select: () => ({ lean: async () => [
    { name: "ELDEN RING NIGHTREIGN", steam_appid: 2622380, type: "game" },
  ] }) }));
  t.mock.method(HomeGame, "find", () => ({ select: () => ({ lean: async () => [] }) }));

  assert.equal((await getGameDownload(814380, config)).download?.url, entry.url);
  game = { name: "ELDEN RING", type: "game" };
  entry = { title: "ELDEN RING NIGHTREIGN Free Download (v1.03.3 + Co-op)", url: "https://files.example.org/nightreign", kind: "page" };
  assert.deepEqual(await getGameDownload(1245620, config), { download: null, status: "no_match" });
});

test("GTA aliases match Roman numerals and preserve edition and bundle boundaries", async (t) => {
  const legacy = { title: "Grand Theft Auto V / GTA 5 Free Download (v1.0.3889.0/1.73)", url: "https://files.example.org/legacy", kind: "page" };
  const enhanced = { title: "Grand Theft Auto V Enhanced Free Download (v1.0.1158.13)", url: "https://files.example.org/enhanced", kind: "page" };
  const fourth = { title: "Grand Theft Auto IV Free Download (v1.0.8.0)", url: "https://files.example.org/iv", kind: "page" };
  const complete = { title: "Grand Theft Auto IV Free Download (v1.2.0.59)", url: "https://files.example.org/iv-complete", kind: "page" };
  const sanAndreas = { title: "GTA/Grand Theft Auto: San Andreas Free Download", url: "https://files.example.org/san-andreas", kind: "page" };
  const trilogy = { title: "Grand Theft Auto: The Trilogy – The Definitive Edition Free Download", url: "https://files.example.org/trilogy", kind: "page" };
  let entries = [enhanced, fourth, complete, sanAndreas, legacy, trilogy];
  const names = new Map([
    [271590, "Grand Theft Auto V Legacy"],
    [3240220, "Grand Theft Auto V Enhanced"],
    [4, "GTA 4"],
    [12210, "Grand Theft Auto IV: The Complete Edition"],
    [12220, "Grand Theft Auto: Episodes from Liberty City"],
    [100, "Grand Theft Auto: San Andreas"],
    [1547000, "Grand Theft Auto: San Andreas – The Definitive Edition"],
  ]);
  t.mock.method(DownloadCatalog, "findOne", () => ({ lean: async () => ({ entries: [] }) }));
  t.mock.method(DownloadCatalog, "aggregate", async () => [{ entries }]);
  t.mock.method(SearchGame, "findOne", ({ steam_appid }) => ({
    select: () => ({ lean: async () => ({ name: names.get(steam_appid), type: "game" }) }),
  }));
  t.mock.method(SearchGame, "exists", async () => null);
  t.mock.method(HomeGame, "exists", async () => null);
  t.mock.method(SearchGame, "find", ({ steam_appid }) => ({
    select: () => ({ lean: async () => [...names].filter(([id]) => id !== steam_appid.$ne).map(([, name]) => ({ name })) }),
  }));
  t.mock.method(HomeGame, "find", () => ({ select: () => ({ lean: async () => [] }) }));

  assert.equal((await getGameDownload(271590, config)).download?.url, legacy.url);
  assert.equal((await getGameDownload(3240220, config)).download?.url, enhanced.url);
  assert.equal((await getGameDownload(4, config)).download?.url, fourth.url);
  assert.equal((await getGameDownload(12210, config)).download?.url, complete.url);
  assert.equal((await getGameDownload(100, config)).download?.url, sanAndreas.url);
  assert.deepEqual(await getGameDownload(12220, config), { download: null, status: "no_match" });
  assert.deepEqual(await getGameDownload(1547000, config), { download: null, status: "no_match" });
  entries = [enhanced, fourth, { ...legacy, title: "Grand Theft Auto V Enhanced / GTA 5 Free Download" }];
  assert.deepEqual(await getGameDownload(271590, config), { download: null, status: "no_match" });
  assert.deepEqual(await getGameDownload(12210, config), { download: null, status: "no_match" });
});

test("catalog chooses GoFile, then Datanodes, then other approved mirrors", async (t) => {
  const hostConfig = readConfig({ DOWNLOAD_CATALOG_ALLOWED_HOSTS: "gofile.io,datanodes.to,files.example.org" });
  t.mock.method(DownloadCatalog, "findOneAndUpdate", () => ({ lean: async () => null }));
  const write = t.mock.method(DownloadCatalog, "updateOne", async () => ({ matchedCount: 1 }));
  t.mock.method(axios, "get", async () => ({ status: 200, headers: {}, data: { downloads: [
    { title: "First", uris: ["https://files.example.org/file", "https://datanodes.to/file", "https://gofile.io/file"] },
    { title: "Second", uris: ["https://files.example.org/file", "https://datanodes.to/file"] },
    { title: "Third", uris: ["https://files.example.org/file"] },
  ] } }));
  await syncDownloadCatalog({ ...hostConfig, cachePath: null });
  const { entries } = write.mock.calls[0].arguments[1].$set;
  assert.deepEqual(entries.map((entry) => entry.host), ["gofile.io", "datanodes.to", "files.example.org"]);
});

test("a configured local catalog can publish a matched link without an HTTP fetch", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "xplode-catalog-"));
  const file = join(dir, "catalog.json");
  await writeFile(file, '\uFEFF{"downloads":[{"title":"Test Game","steam_appid":123,"uris":["https://files.example.org/game.zip"]}]}');
  t.after(async () => { await unlink(file); await rmdir(dir); });
  const localConfig = readConfig({ DOWNLOAD_CATALOG_FILE: file, DOWNLOAD_CATALOG_ALLOWED_HOSTS: "files.example.org" });
  t.mock.method(axios, "get", async () => assert.fail("A file catalog must stay local"));
  t.mock.method(DownloadCatalog, "findOneAndUpdate", () => ({ lean: async () => null }));
  const write = t.mock.method(DownloadCatalog, "updateOne", async () => ({ matchedCount: 1 }));

  assert.deepEqual(await syncDownloadCatalog(localConfig), { status: "updated", entries: 1, unmatched: 0 });
  const snapshot = write.mock.calls[0].arguments[1].$set;
  assert.match(snapshot.feedUrl, /^file:/);
  assert.equal(snapshot.entries[0].appId, 123);
  assert.equal(snapshot.entries[0].kind, "file");
});

test("hybrid mode imports the seed file when the first remote fetch is blocked", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "xplode-catalog-"));
  const file = join(dir, "seed.json");
  const seed = '{"downloads":[{"title":"Test Game","appid":123,"uris":["https://files.example.org/game.zip"]}]}';
  await writeFile(file, seed);
  t.after(async () => { await unlink(file); await rmdir(dir); });
  const hybridConfig = readConfig({
    DOWNLOAD_CATALOG_FILE: file,
    DOWNLOAD_CATALOG_URL: config.feedUrl,
    DOWNLOAD_CATALOG_ALLOWED_HOSTS: "files.example.org",
  });
  hybridConfig.cachePath = join(dir, "cache.json");
  t.mock.method(axios, "get", async () => { throw Object.assign(new Error("Forbidden"), { response: { status: 403 } }); });
  t.mock.method(DownloadCatalog, "findOneAndUpdate", () => ({ lean: async () => null }));
  const write = t.mock.method(DownloadCatalog, "updateOne", async () => ({ matchedCount: 1 }));

  assert.deepEqual(await syncDownloadCatalog(hybridConfig), { status: "updated", entries: 1, unmatched: 0 });
  const snapshot = write.mock.calls[0].arguments[1].$set;
  assert.equal(snapshot.feedUrl, config.feedUrl);
  assert.equal(snapshot.entries[0].appId, 123);
  assert.equal(await readFile(file, "utf8"), seed);
});
