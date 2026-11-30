const axios = require("axios");
const cron = require("node-cron");
const { createHash, randomUUID } = require("node:crypto");
const { mkdir, open, rename, unlink, writeFile } = require("node:fs/promises");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const DownloadCatalog = require("../models/DownloadCatalog");
const HomeGame = require("../models/HomeGames");
const SearchGame = require("../models/SearchGames");

const SOURCE_ID = "steamrip";
const DEFAULT_FEED_URL = "https://hydralinks.cloud/sources/steamrip.json";
const SYNC_HOURS = 6;
const SYNC_INTERVAL_MS = SYNC_HOURS * 60 * 60 * 1000;
const MAX_CATALOG_BYTES = 8 * 1024 * 1024;
const ENTRY_VERSION = 2;
const FILE_EXTENSION = /\.(?:zip|7z|rar|iso|exe|msi|dmg|pkg|deb|rpm|appimage|tar(?:\.(?:gz|xz|bz2))?)$/i;
const BUILD_OR_VERSION = String.raw`(?:build \d+|v\d+(?:\.\d+)*(?:-[a-z]\d+)?)`;
const ADD_ON = /\b(?:dlc|downloadable content|add on|addon|expansion|season pass|soundtrack|art book|artbook|pre order bonus|deluxe upgrade|content pack|demo|playtest)\b/;
const EDITION = /\b(?:(?:deluxe|ultimate|definitive|complete|collectors?|enhanced|special|gold|premium|anniversary)(?: s)? edition|remastered|remake|director s cut|goty|game of the year)\b/g;
const NON_GAME_TYPES = ["dlc", "demo", "music", "video", "mod"];
const GOTY_SUFFIX = /\s+(?:goty|game of the year)(?: edition)?$/;
const GTA_PREFIX = /^(?:grand theft auto|gta)\b/;
const GTA_NUMBERS = new Map([["i", "1"], ["ii", "2"], ["iii", "3"], ["iv", "4"], ["v", "5"], ["vi", "6"]]);
const GTA_IV_COMPLETE_BUILD = /\s+\(v1\.2\.0\.59\)\s*$/i;

function steamAppId(value) {
  return /^[1-9]\d{0,9}$/.test(String(value)) ? Number(value) : null;
}

function titleKey(title) {
  return title.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function catalogTitlePattern(title) {
  const key = titleKey(title);
  if (!key) return null;
  return new RegExp(`^${escapeRegex(key)}(?: free download)?(?: \\(${BUILD_OR_VERSION}\\))?$`);
}

function titleWords(title) {
  return titleKey(title.replace(/[™®©]/g, "")).match(/[\p{L}\p{M}\p{N}]+/gu) || [];
}

function matchingWords(title, allowGoty) {
  const name = titleWords(title).join(" ");
  const matchingName = allowGoty ? name.replace(GOTY_SUFFIX, "") : name;
  return matchingName ? matchingName.split(" ") : [];
}

function hostPriority(host) {
  if (host === "gofile.io") return 2;
  if (host === "datanodes.to") return 1;
  return 0;
}

function catalogName(title) {
  const label = /\s+free download\b/i.exec(title);
  if (label) return title.slice(0, label.index);
  return title.replace(new RegExp(`\\s+\\(${BUILD_OR_VERSION}\\)\\s*$`, "i"), "");
}

function gtaIdentity(title) {
  if (typeof title !== "string") return null;
  const identities = new Set();
  for (const alias of catalogName(title).split("/")) {
    const name = titleWords(alias).join(" ");
    if (!GTA_PREFIX.test(name)) return null;
    const words = name.replace(GTA_PREFIX, "").trim().split(" ").filter(Boolean);
    if (!words.length) continue;

    words[0] = GTA_NUMBERS.get(words[0]) || words[0];
    const version = words.join(" ");
    // The unqualified "GTA V" entry in the feed is the Legacy release.
    if (/^5(?: legacy(?: edition)?)?$/.test(version)) identities.add("5 legacy");
    else if (/^5 enhanced(?: edition)?$/.test(version)) identities.add("5 enhanced");
    else if (/^4 (?:the )?complete edition$/.test(version) || (version === "4" && GTA_IV_COMPLETE_BUILD.test(title))) {
      identities.add("4 complete edition");
    }
    else identities.add(version);
  }
  return identities.size === 1 ? identities.values().next().value : null;
}

function scoreTitle(entry, requiredWords, requiredSet, gameEdition, allowGoty) {
  const title = entry.title || entry.titleKey;
  const rawWords = titleWords(title).join(" ");
  if (ADD_ON.test(rawWords)) return null;
  const editions = rawWords.match(EDITION) || [];
  if (editions.some((label) => !gameEdition.includes(label) && !(allowGoty && ["goty", "game of the year"].includes(label)))) return null;

  const words = matchingWords(catalogName(title), allowGoty);
  const candidateSet = new Set(words);
  if (!requiredWords.every((word) => candidateSet.has(word))) return null;
  if (requiredWords.length === 1 && words.length !== 1) return null;

  const numericWords = words.filter((word) => /^\d+$/.test(word));
  if (numericWords.some((word) => !requiredSet.has(word))) return null;
  let nextWord = 0;
  for (const word of words) {
    if (word === requiredWords[nextWord]) nextWord += 1;
  }
  const ordered = nextWord === requiredWords.length;
  if (!ordered && requiredWords.some((word) => /^\d+$/.test(word))) return null;

  const name = words.join(" ");
  const phrase = ` ${name} `.includes(` ${requiredWords.join(" ")} `);
  return { entry, name, words: candidateSet, priority: phrase ? 2 : ordered ? 1 : 0, extra: words.length - requiredWords.length };
}

function httpsUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch { /* Malformed URL */ }
  return null;
}

function readConfig(env = process.env) {
  const allowedHosts = [...new Set((env.DOWNLOAD_CATALOG_ALLOWED_HOSTS || "")
    .split(",").map((host) => host.trim().toLowerCase()).filter(Boolean))].sort();
  if (!allowedHosts.length) return null;
  if (allowedHosts.some((host) => !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host))) {
    throw new Error("DOWNLOAD_CATALOG_ALLOWED_HOSTS must contain exact hostnames");
  }
  const catalogFile = env.DOWNLOAD_CATALOG_FILE?.trim();
  const filePath = catalogFile ? path.resolve(__dirname, "..", catalogFile) : null;
  const remoteUrl = env.DOWNLOAD_CATALOG_URL?.trim();
  const remote = !filePath || Boolean(remoteUrl);
  const feedUrl = remote ? httpsUrl(remoteUrl || DEFAULT_FEED_URL) : pathToFileURL(filePath);
  if (!feedUrl) throw new Error("DOWNLOAD_CATALOG_URL must be an HTTPS URL");
  const cacheName = createHash("sha256").update(feedUrl.href).digest("hex");
  const cachePath = remote ? path.join(__dirname, "..", ".download-catalog-cache", `${cacheName}.json`) : null;

  const matches = JSON.parse(env.DOWNLOAD_CATALOG_TITLE_MATCHES || "{}");
  if (!matches || typeof matches !== "object" || Array.isArray(matches)) {
    throw new Error("DOWNLOAD_CATALOG_TITLE_MATCHES must map feed titles to Steam App IDs");
  }
  const titlesByAppId = new Map();
  const approvedTitles = new Set();
  for (const [title, id] of Object.entries(matches)) {
    const key = titleKey(title);
    const appId = steamAppId(id);
    if (!key || !appId || approvedTitles.has(key)) throw new Error("Invalid or duplicate catalog title match");
    approvedTitles.add(key);
    const keys = titlesByAppId.get(appId) || [];
    keys.push(key);
    titlesByAppId.set(appId, keys);
  }
  const approvedTitlePatterns = [...approvedTitles].map(catalogTitlePattern);
  return { feedUrl: feedUrl.href, filePath, cachePath, remote, allowedHosts, titlesByAppId, approvedTitles: [...approvedTitles], approvedTitlePatterns };
}

function normalizeEntries(feed, allowedHosts) {
  if (!Array.isArray(feed?.downloads)) throw new Error("Missing downloads array in catalog");
  const entries = new Map();
  for (const item of feed.downloads) {
    if (typeof item?.title !== "string" || !item.title.trim() || !Array.isArray(item.uris)) {
      throw new Error("Invalid catalog entry");
    }
    const title = item.title.trim();
    const key = titleKey(title);
    const appId = steamAppId(item.steam_appid ?? item.steam_app_id ?? item.steamAppId ?? item.appid);
    const urls = item.uris.map(httpsUrl).filter((candidate) => allowedHosts.includes(candidate?.hostname));
    urls.sort((a, b) => hostPriority(b.hostname) - hostPriority(a.hostname));
    const url = urls[0];
    if (!url) continue;

    const entryKey = appId ? `app:${appId}` : `title:${key}`;
    if (!entries.has(entryKey) || hostPriority(url.hostname) > hostPriority(entries.get(entryKey).host)) {
      entries.set(entryKey, {
        appId, title, titleKey: key, url: url.href, host: url.hostname,
        kind: FILE_EXTENSION.test(url.pathname) ? "file" : "page",
      });
    }
  }
  return [...entries.values()].sort((a, b) => hostPriority(b.host) - hostPriority(a.host));
}

async function readLocalCatalog(filePath) {
  const file = await open(filePath, "r");
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_CATALOG_BYTES) throw new Error("Invalid catalog file or file too large");
    const contents = await file.readFile();
    if (contents.length > MAX_CATALOG_BYTES) throw new Error("Catalog file too large");
    return JSON.parse(contents.toString("utf8").replace(/^\uFEFF/, ""));
  } finally {
    await file.close();
  }
}

async function replaceLocalCopy(cachePath, data) {
  await mkdir(path.dirname(cachePath), { recursive: true });
  const tempPath = `${cachePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tempPath, JSON.stringify(data), { flag: "wx", mode: 0o600 });
    await rename(tempPath, cachePath);
  } catch (error) {
    await unlink(tempPath).catch(() => {});
    throw error;
  }
}

async function loadCatalog(config, headers, hasSnapshot, allowSeed) {
  if (!config.remote) {
    const data = await readLocalCatalog(config.filePath);
    return { entries: normalizeEntries(data, config.allowedHosts), headers: {} };
  }

  try {
    const response = await axios.get(config.feedUrl, {
      headers,
      timeout: 20000,
      maxContentLength: MAX_CATALOG_BYTES,
      maxRedirects: 0,
      validateStatus: (status) => status === 200 || status === 304,
    });
    if (response.status === 304) {
      if (!hasSnapshot) throw new Error("Catalog returned 304 without a saved snapshot");
      return null;
    }
    const entries = normalizeEntries(response.data, config.allowedHosts);
    return { entries, headers: response.headers, remoteData: response.data };
  } catch (error) {
    if (!hasSnapshot) {
      for (const filePath of [config.cachePath, allowSeed && config.filePath].filter(Boolean)) {
        try {
          const data = await readLocalCatalog(filePath);
          const entries = normalizeEntries(data, config.allowedHosts);
          const reason = error.response?.status ? `HTTP ${error.response.status}` : error.code || error.message;
          console.warn(`[download catalog] Remote feed unavailable (${reason}), importing the local copy`);
          return { entries, headers: {}, fromRemote: filePath === config.cachePath };
        } catch (fileError) {
          if (fileError.code !== "ENOENT") console.warn(`[download catalog] Local copy unavailable: ${fileError.message}`);
        }
      }
    }
    throw error;
  }
}

async function syncDownloadCatalog(config) {
  const now = new Date();
  const nextSyncAt = new Date((Math.floor(now.getTime() / SYNC_INTERVAL_MS) + 1) * SYNC_INTERVAL_MS);
  const approvedHosts = config.allowedHosts.join(",");
  const syncKey = createHash("sha256").update(JSON.stringify([config.feedUrl, approvedHosts, config.filePath, ENTRY_VERSION])).digest("hex");
  let previous;
  try {
    previous = await DownloadCatalog.findOneAndUpdate(
      { _id: SOURCE_ID, $or: [{ nextSyncAt: { $lte: now } }, { syncKey: { $ne: syncKey } }] },
      { $set: { nextSyncAt, syncKey } },
      { upsert: true, new: false, projection: "feedUrl syncedAt approvedHosts etag lastModified entryVersion fromRemote" },
    ).lean();
  } catch (error) {
    if (error.code === 11000) return { status: "skipped" }; // Another job holds this sync window.
    throw error;
  }

  const sameFeed = previous?.syncedAt && previous.feedUrl === config.feedUrl;
  const sameSource = sameFeed && previous.approvedHosts === approvedHosts && previous.entryVersion === ENTRY_VERSION;
  const headers = { Accept: "application/json" };
  if (sameSource && previous.etag) headers["If-None-Match"] = previous.etag;
  if (sameSource && previous.lastModified) headers["If-Modified-Since"] = previous.lastModified;

  const allowSeed = !sameFeed || !(previous.fromRemote || previous.etag || previous.lastModified);
  const catalog = await loadCatalog(config, headers, sameSource, allowSeed);
  if (!catalog) return { status: "unchanged" };
  const { entries } = catalog;
  const result = await DownloadCatalog.updateOne({ _id: SOURCE_ID, nextSyncAt, syncKey }, {
    $set: {
      entries,
      syncedAt: new Date(),
      feedUrl: config.feedUrl,
      approvedHosts,
      entryVersion: ENTRY_VERSION,
      fromRemote: Boolean(catalog.remoteData || catalog.fromRemote),
      etag: catalog.headers.etag || null,
      lastModified: catalog.headers["last-modified"] || null,
    },
  });
  if (!result.matchedCount) return { status: "skipped" };
  if (catalog.remoteData && config.cachePath) {
    try {
      await replaceLocalCopy(config.cachePath, catalog.remoteData);
    } catch (error) {
      console.warn(`[download catalog] Saved to MongoDB, but could not replace the local copy: ${error.message}`);
    }
  }
  const unmatched = entries.filter((entry) => !entry.appId && !config.approvedTitlePatterns.some((pattern) => pattern.test(entry.titleKey))).length;
  return { status: "updated", entries: entries.length, unmatched };
}

async function findTitleEntries(snapshot, config, titleFilter) {
  const [catalog] = await DownloadCatalog.aggregate([
    { $match: snapshot },
    { $project: { entries: { $filter: {
      input: "$entries",
      as: "entry",
      cond: { $and: [
        { $eq: [{ $ifNull: ["$$entry.appId", null] }, null] },
        { $in: ["$$entry.host", config.allowedHosts] },
        { $not: [{ $in: ["$$entry.titleKey", config.approvedTitles] }] },
        { $regexMatch: { input: "$$entry.titleKey", regex: titleFilter } },
      ] },
    } } } },
  ]);
  return (catalog?.entries || []).filter((entry) => !config.approvedTitlePatterns.some((pattern) => pattern.test(entry.titleKey)));
}

async function findGtaEntry(appId, identity, snapshot, config) {
  const entries = await findTitleEntries(snapshot, config, GTA_PREFIX.source);
  const matching = entries.filter((entry) => {
    const title = entry.title || entry.titleKey;
    return !ADD_ON.test(titleWords(title).join(" ")) && gtaIdentity(title) === identity;
  });
  if (!matching.length) return null;

  const filter = { steam_appid: { $ne: appId }, name: new RegExp(GTA_PREFIX.source, "i") };
  const [searchTitles, homeTitles] = await Promise.all([
    SearchGame.find(filter).select("name").lean(), HomeGame.find(filter).select("name").lean(),
  ]);
  if ([...searchTitles, ...homeTitles].some((game) => gtaIdentity(game.name) === identity)) return null;

  matching.sort((a, b) => hostPriority(b.host) - hostPriority(a.host));
  return matching[0];
}

async function findByTitleWords(appId, game, snapshot, config) {
  const gameName = titleWords(game.name).join(" ");
  if (GTA_PREFIX.test(gameName)) {
    const identity = gtaIdentity(game.name);
    return identity ? findGtaEntry(appId, identity, snapshot, config) : null;
  }

  const allowGoty = GOTY_SUFFIX.test(gameName);
  const words = matchingWords(game.name, allowGoty);
  if (!words.length) return null;
  const requiredSet = new Set(words);
  const longestWord = words.reduce((longest, word) => word.length > longest.length ? word : longest);
  const editions = gameName.match(EDITION) || [];
  const entries = await findTitleEntries(snapshot, config, escapeRegex(longestWord));
  const candidates = entries
    .map((entry) => scoreTitle(entry, words, requiredSet, editions, allowGoty)).filter(Boolean);
  if (!candidates.length) return null;

  // Check related app titles so a longer title cannot be assigned to both games.
  const dlcIds = (Array.isArray(game.dlc) ? game.dlc : []).map(steamAppId).filter(Boolean);
  const relatedFilter = { steam_appid: { $ne: appId }, name: new RegExp(escapeRegex(longestWord), "i") };
  const [searchTitles, homeTitles] = await Promise.all([
    SearchGame.find({ $or: [{ steam_appid: { $in: dlcIds } }, relatedFilter] }).select("name type steam_appid").lean(),
    HomeGame.find(relatedFilter).select("name steam_appid").lean(),
  ]);
  const addons = searchTitles.filter((item) => NON_GAME_TYPES.includes(item.type) || dlcIds.includes(item.steam_appid));
  const addonNames = addons.map((item) => titleWords(item.name || "")).filter((name) => name.length);
  const otherGameNames = new Set([...searchTitles, ...homeTitles]
    .filter((item) => item.name && item.steam_appid !== appId)
    .map((item) => matchingWords(item.name, allowGoty).join(" ")));
  const eligible = candidates.filter((candidate) => !otherGameNames.has(candidate.name)
    && !addonNames.some((name) => name.every((word) => candidate.words.has(word))));
  eligible.sort((a, b) => b.priority - a.priority || a.extra - b.extra || hostPriority(b.entry.host) - hostPriority(a.entry.host));
  const best = eligible[0];
  if (!best) return null;
  const ambiguous = eligible.some((candidate) => candidate.priority === best.priority && candidate.extra === best.extra && candidate.name !== best.name);
  return ambiguous ? null : best.entry;
}

async function findByGameTitle(appId, findEntry, snapshot, config) {
  const gameFilter = { steam_appid: appId };
  const game = await SearchGame.findOne(gameFilter).select("name type dlc").lean()
    || await HomeGame.findOne(gameFilter).select("name type").lean();
  if (!game?.name || (game.type && game.type !== "game")) return null;

  const titlePattern = catalogTitlePattern(game.name);
  if (!titlePattern) return null;
  const catalog = await findEntry({ appId: null, titleKey: { $regex: titlePattern, $nin: config.approvedTitlePatterns } });
  const namePattern = escapeRegex(game.name.trim()).replace(/\s+/g, "\\s+");
  const duplicates = { steam_appid: { $ne: appId }, name: new RegExp(`^\\s*${namePattern}\\s*$`, "i") };
  const [searchDuplicate, homeDuplicate] = await Promise.all([
    SearchGame.exists(duplicates), HomeGame.exists(duplicates),
  ]);
  if (searchDuplicate || homeDuplicate) return null;
  return catalog?.entries?.[0] || findByTitleWords(appId, game, snapshot, config);
}

async function getGameDownload(appId, config) {
  if (!config) return { download: null, status: "not_configured" };
  const matches = [{ appId }];
  const approvedTitles = config.titlesByAppId.get(appId);
  if (approvedTitles?.length) matches.push({ appId: null, titleKey: { $in: approvedTitles.map(catalogTitlePattern) } });
  const snapshot = { _id: SOURCE_ID, feedUrl: config.feedUrl, syncedAt: { $exists: true } };
  const hostFilter = { $in: config.allowedHosts };
  const findEntry = (filter) => DownloadCatalog.findOne(snapshot, {
    entries: { $elemMatch: { host: hostFilter, ...filter } },
  }).lean();
  const catalog = await findEntry({ $or: matches });
  if (!catalog) return { download: null, status: "catalog_unavailable" };

  const entry = catalog.entries?.[0] || await findByGameTitle(appId, findEntry, snapshot, config);
  const url = httpsUrl(entry?.url);
  if (!url || !config.allowedHosts.includes(url.hostname)) return { download: null, status: "no_match" };
  return { download: { url: url.href, kind: entry.kind }, status: "available" };
}

function startDownloadCatalogSync(connection, config) {
  if (!config) return;
  const run = async () => {
    if (connection.readyState !== 1) return;
    try {
      const result = await syncDownloadCatalog(config);
      if (result.status === "updated") {
        console.info(`[download catalog] Saved ${result.entries} entries (${result.unmatched} use title lookup)`);
      }
    } catch (error) {
      const reason = error.response?.status ? `HTTP ${error.response.status}` : error.code || error.message;
      console.warn(`[download catalog] Sync failed, keeping previous entries: ${reason}`);
    }
  };
  if (connection.readyState === 1) void run();
  else connection.once("connected", run);
  cron.schedule(`0 */${SYNC_HOURS} * * *`, run, { timezone: "UTC", noOverlap: true });
}

module.exports = { getGameDownload, readConfig, startDownloadCatalogSync, steamAppId, syncDownloadCatalog };
