const express = require("express");
const router = express.Router();
const axios = require("axios");
const compression = require("compression");
const fs = require("node:fs");
const fsPromises = require("node:fs/promises");
const path = require("node:path");
const HomeGame = require("../models/HomeGames");
const { updateGamesInDB } = require("../scripts/updateHomeGames");
const { updateSearchGamesInDB, fetchAndSaveGameToDB } = require("../scripts/updateSearchGames");
const { updateCommunityGamesInDB } = require("../scripts/updateCommunityGames");
const SearchGames = require("../models/SearchGames");
const GameComment = require("../models/GameComment");
const verifyToken = require("../middlewares/verifyToken");
const jwt = require("jsonwebtoken");
const GameView = require("../models/GameView");
const { buildStoreSections } = require("../services/storeSections");
const { excludedGameIds } = require("../services/excludedGames");
const { getGameDownload, steamAppId } = require("../services/downloadCatalog");
const { fillSteamDisplayFields } = require("../services/steamGameDetails");
const { suggestionPrefixes, rankSuggestions } = require("../services/searchSuggestions");
const { getConsoleLogo } = require("../services/consoleLogos");
const { rateLimit } = require("express-rate-limit");
require("dotenv").config();

router.use(["/home", "/store-sections"], compression());

const consoleLogoLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false });
router.get("/console-logo/:appid", consoleLogoLimiter, async (req, res) => {
  if (!/^[1-9]\d{0,11}$/.test(req.params.appid)) return res.status(400).json({ message: "Invalid game ID" });
  try {
    const url = await getConsoleLogo(req.params.appid);
    res.set("Cache-Control", "public, max-age=3600");
    return res.json({ url });
  } catch {
    return res.status(503).json({ message: "Game logos are temporarily unavailable" });
  }
});

// Cache configuration
const CACHE_DURATION = 3600000; // 1 hour in milliseconds
let gameCache = {
  rawGames: [],
  processedGames: [],
  lastFetched: null,
};

// Axios instance with defaults
const steamAPI = axios.create({
  timeout: 5000,
  headers: {
    Accept: "application/json",
    "Cache-Control": "no-cache",
  },
});

// Utility function to chunk array
const chunkArray = (arr, size) => {
  return Array.from({ length: Math.ceil(arr.length / size) }, (i) =>
    arr.slice(i * size, i * size + size)
  );
};

router.post("/fetch", async (req, res) => {
  try {
    // Check cache validity
    if (
      gameCache.processedGames.length &&
      gameCache.lastFetched &&
      Date.now() - gameCache.lastFetched < CACHE_DURATION
    ) {
      return res.status(200).json(gameCache.processedGames);
    }

    const response = await steamAPI.get(
      `https://api.steampowered.com/ISteamApps/GetAppList/v2/`
    );

    if (!response.data?.applist?.apps) {
      throw new Error("Invalid Steam API response");
    }

    gameCache.rawGames = response.data.applist.apps;
    const allGames = response.data.applist.apps.slice(38, 100);

    // Process games in chunks of 10 to avoid rate limiting
    const chunks = chunkArray(allGames, 10);
    const processedGames = [];

    for (const chunk of chunks) {
      const promises = chunk.map(async (game) => {
        try {
          const detailsRes = await steamAPI.get(
            `https://store.steampowered.com/api/appdetails?appids=${game.appid}&key=${process.env.STEAM_API_KEY}`
          );

          const gameDetails = detailsRes.data[game.appid]?.data;
          if (!gameDetails) return null;

          return {
            appid: game.appid,
            name: gameDetails.name || "Unknown Title",
            description:
              gameDetails.short_description || "No description available",
            release_date: gameDetails.release_date?.date || "Unknown",
            price: gameDetails.price_overview?.final_formatted || "Free",
            platforms: gameDetails.platforms || {},
            genres: gameDetails.genres?.map((g) => g.description) || [
              "No genre",
            ],
            header_image: gameDetails.header_image || "/default-game-cover.jpg",
            background: gameDetails.background || "/default-game-cover.jpg",
            background_raw:
              gameDetails.background_raw || "/default-game-cover.jpg",
            capsule_image:
              gameDetails.capsule_image || "/default-game-cover.jpg",
            supported_languages: gameDetails.supported_languages || "Unknown",
            website: gameDetails.website || "No website available",
            about_the_game:
              gameDetails.about_the_game || "No details available",
            pc_requirements: gameDetails.pc_requirements || {},
            mac_requirements: gameDetails.mac_requirements || {},
          };
        } catch (err) {
          console.error(
            `Failed to fetch details for appid ${game.appid}:`,
            err.message
          );
          return null;
        }
      });

      const chunkResults = (await Promise.all(promises)).filter(Boolean);
      processedGames.push(...chunkResults);

      // Add delay between chunks to respect rate limits
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }

    // Update cache
    gameCache.processedGames = processedGames;
    gameCache.lastFetched = Date.now();

    res.status(200).json(processedGames);
  } catch (err) {
    console.error("Error fetching games:", err.message);
    res
      .status(500)
      .json({ message: "Failed to fetch games", error: err.message });
  }
});

// updateCommunityGamesInDB();
// updateGamesInDB();
// updateSearchGamesInDB();


let storeSectionsCache = null;
let storeSectionsPending = null;
let storeSectionWaiters = null;
let lastStoreRefreshFailure = null;
const STORE_SECTIONS_CACHE_MS = 30 * 1000;
const STORE_REFRESH_RETRY_MS = 30 * 1000;
const storeSnapshotPath = process.env.STORE_SECTIONS_CACHE_FILE || path.join(__dirname, "../.store-cache/sections.json");
const storeSnapshotEnabled = process.env.STORE_SECTIONS_CACHE_DISABLED !== "1";
let storeSnapshotWritePending = Promise.resolve();
const storeFields = "steam_appid name description release_date release_coming_soon genres categories type header_image background background_raw capsule_image portrait_image hero_image";
const storeSectionIds = ["trending", "new", "action", "rpg", "multiplayer", "adventure", "strategy"];

// A previous successful build is useful immediately after a backend restart.
try {
  if (!storeSnapshotEnabled) throw Object.assign(new Error("Snapshot disabled"), { code: "ENOENT" });
  const snapshot = JSON.parse(fs.readFileSync(storeSnapshotPath, "utf8"));
  if (snapshot.version === 1 && Number.isFinite(snapshot.time) && snapshot.time <= Date.now() && Array.isArray(snapshot.sections) && snapshot.sections.every((section) => typeof section.id === "string" && Array.isArray(section.games))) {
    storeSectionsCache = { time: snapshot.time, sections: snapshot.sections };
  }
} catch (err) {
  if (err.code !== "ENOENT") console.warn("Could not read store snapshot:", err.message);
}

async function saveStoreSnapshot(snapshot) {
  const temporary = `${storeSnapshotPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsPromises.mkdir(path.dirname(storeSnapshotPath), { recursive: true });
    await fsPromises.writeFile(temporary, JSON.stringify({ version: 1, ...snapshot }));
    await fsPromises.rename(temporary, storeSnapshotPath);
  } catch (err) {
    console.warn("Could not save store snapshot:", err.message);
    await fsPromises.unlink(temporary).catch(() => {});
  }
}

async function loadStoreSections(publishSection) {
    const fields = storeFields;
    const metadataFields = "steam_appid name release_date release_coming_soon genres categories type";
    const [homeResult, searchResult, viewResult] = await Promise.allSettled([
      HomeGame.find().select(fields).lean(),
      SearchGames.find({ type: { $in: ["game", null] } }).select(metadataFields).lean(),
      GameView.find({ views: { $gt: 0 } }).select("steam_appid views").lean(),
    ]);
    if (homeResult.status === "rejected" && searchResult.status === "rejected") throw homeResult.reason;
    if (searchResult.status === "rejected") console.error("Could not load search catalog for store sections:", searchResult.reason?.message);
    if (viewResult.status === "rejected") console.error("Could not load view counts for store sections:", viewResult.reason?.message);
    const sections = buildStoreSections(homeResult.status === "fulfilled" ? homeResult.value : [], searchResult.status === "fulfilled" ? searchResult.value : [], viewResult.status === "fulfilled" ? viewResult.value : []);
    for (const id of storeSectionIds) {
      if (!sections.some((section) => section.id === id)) publishSection(id, null);
    }
    let artworkLoaded = true;
    let next = 0;
    const hydrateNext = async () => {
      while (next < sections.length) {
        const section = sections[next++];
        const ids = [...new Set(section.games.map((game) => Number(game.steam_appid)))];
        if (ids.length && searchResult.status === "fulfilled") {
          try {
            const artwork = await SearchGames.find({ steam_appid: { $in: ids } }).select(fields).lean();
            const artworkById = new Map(artwork.map((game) => [Number(game.steam_appid), game]));
            section.games = section.games.map((game) => {
              const details = artworkById.get(Number(game.steam_appid));
              return details ? { ...details, ...game, portrait_image: game.portrait_image === undefined ? details.portrait_image : game.portrait_image, hero_image: game.hero_image === undefined ? details.hero_image : game.hero_image } : game;
            });
          } catch (err) { artworkLoaded = false; console.error("Could not load store artwork:", err.message); }
        }
        publishSection(section.id, section);
      }
    };
    // Bound concurrent artwork queries; all visitors share this single build.
    await Promise.all(Array.from({ length: Math.min(3, sections.length) }, hydrateNext));
    return { sections, cacheable: artworkLoaded && homeResult.status === "fulfilled" && searchResult.status === "fulfilled" && viewResult.status === "fulfilled" };
}

function refreshStoreSections() {
  if (!storeSectionsPending) {
    const waiters = new Map(storeSectionIds.map((id) => {
      let resolve;
      const promise = new Promise((done) => { resolve = done; });
      return [id, { promise, resolve }];
    }));
    storeSectionWaiters = waiters;
    const publishSection = (id, section, error = null) => waiters.get(id)?.resolve({ section, error });
    storeSectionsPending = loadStoreSections(publishSection).then((result) => {
      if (result.cacheable) {
        storeSectionsCache = { sections: result.sections, time: Date.now() };
        lastStoreRefreshFailure = null;
        if (storeSnapshotEnabled) {
          const snapshot = storeSectionsCache;
          storeSnapshotWritePending = storeSnapshotWritePending.then(() => saveStoreSnapshot(snapshot));
        }
      } else lastStoreRefreshFailure = Date.now();
      return result;
    }).catch((err) => {
      lastStoreRefreshFailure = Date.now();
      for (const id of storeSectionIds) publishSection(id, null, err);
      throw err;
    }).finally(() => { storeSectionsPending = null; storeSectionWaiters = null; });
  }
  return storeSectionsPending;
}

// Called when MongoDB connects so the first visitor need not start the rebuild.
router.warmStoreSections = () => {
  if (!storeSectionsCache || Date.now() - storeSectionsCache.time >= STORE_SECTIONS_CACHE_MS) {
    refreshStoreSections().catch((err) => console.warn("Could not warm store sections:", err.message));
  }
};

router.get("/store-sections", async (req, res) => {
  try {
    if (storeSectionsCache) {
      const stale = Date.now() - storeSectionsCache.time >= STORE_SECTIONS_CACHE_MS;
      if (stale && (lastStoreRefreshFailure === null || Date.now() - lastStoreRefreshFailure >= STORE_REFRESH_RETRY_MS)) {
        refreshStoreSections().catch((err) => console.warn("Could not refresh store sections:", err.message));
      }
      return res.json({ sections: storeSectionsCache.sections, refreshing: stale });
    }
    const result = await refreshStoreSections();
    return res.json({ sections: result.sections, refreshing: !result.cacheable });
  } catch (err) {
    console.error("Error building store sections:", err.message);
    res.status(500).json({ message: "Could not load store sections." });
  }
});

router.get("/store-sections/trending", async (req, res) => {
  try {
    const views = await GameView.find({ views: { $gt: 0 } }).select("steam_appid views").lean();
    const ids = views.map((view) => Number(view.steam_appid)).filter(Number.isFinite);
    if (!ids.length) return res.json({ sections: [] });
    const [homeGames, searchGames] = await Promise.all([
      HomeGame.find({ steam_appid: { $in: ids } }).select(storeFields).lean(),
      SearchGames.find({ steam_appid: { $in: ids }, type: { $in: ["game", null] } }).select(storeFields).lean(),
    ]);
    const trending = buildStoreSections(homeGames, searchGames, views).find((section) => section.id === "trending");
    return res.json({ sections: trending ? [trending] : [] });
  } catch (err) {
    console.error("Could not load trending games:", err.message);
    return res.status(500).json({ message: "Could not load trending games." });
  }
});

router.get("/store-sections/row/:id", async (req, res) => {
  const id = req.params.id;
  if (!storeSectionIds.includes(id)) return res.status(404).json({ message: "Unknown store section." });
  if (storeSectionsCache) {
    const section = storeSectionsCache.sections.find((item) => item.id === id);
    return res.json({ sections: section ? [section] : [] });
  }
  const pending = refreshStoreSections();
  // A row request may be the first visitor; the shared build can also fail.
  pending.catch(() => {});
  const { section, error } = await storeSectionWaiters.get(id).promise;
  if (error) return res.status(500).json({ message: "Could not load store section." });
  return res.json({ sections: section ? [section] : [] });
});

router.post("/game/:appid/view", async (req, res) => {
  if (!/^[1-9]\d{0,9}$/.test(req.params.appid)) return res.status(400).json({ message: "Invalid appid" });
  const steam_appid = Number(req.params.appid);
  try {
    const [searchGame, homeGame] = await Promise.all([SearchGames.exists({ steam_appid }), HomeGame.exists({ steam_appid })]);
    if (!searchGame && !homeGame) return res.status(404).json({ message: "Game not found" });
    try {
      await GameView.updateOne({ steam_appid }, { $inc: { views: 1 } }, { upsert: true });
    } catch (err) {
      // Concurrent first views can race on the unique app ID index.
      if (err.code !== 11000) throw err;
      await GameView.updateOne({ steam_appid }, { $inc: { views: 1 } });
    }
    res.sendStatus(204);
  } catch (err) {
    console.error("Error recording game view:", err.message);
    res.status(500).json({ message: "Could not record game view." });
  }
});

const compactHomeFields = "steam_appid name title description short_description desc release_date release_coming_soon price steam_base_price steam_storage_required platforms genres categories type category header_image background background_raw capsule_image portrait_image portraitUrl hero_image logos logo logo_image lastUpdated";

router.get("/home/hero", async (req, res) => {
  try {
    const games = await HomeGame.find({ category: "sliders", steam_appid: { $nin: [...excludedGameIds] } })
      .sort({ lastUpdated: -1 })
      .select(compactHomeFields)
      .lean();
    res.json(games);
  } catch (err) {
    console.error("Error fetching hero games:", err.message);
    res.status(500).json({ message: "Could not load featured games." });
  }
});

router.get("/home", async (req, res) => {
  try {
    let query = HomeGame.find({ steam_appid: { $nin: [...excludedGameIds] } }).sort({ lastUpdated: -1 });
    if (req.query.compact === "1") {
      query = query.select(compactHomeFields).lean();
    }
    const games = await query;
    res.status(200).json(games);
  } catch (err) {
    console.error("Error fetching home games:", err.message);
    res
      .status(500)
      .json({ message: "Failed to fetch home games", error: err.message });
  }
});

// Search Steam for games matching query (raw data from Steam)
async function searchSteamRawGames(query, existingAppIds = new Set(), limit = 8) {
  const rawResults = [];
  const seenIds = new Set(existingAppIds);

  // 1. First try Steam Store Search API (instant results from Steam store)
  try {
    const storeRes = await axios.get(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(query)}&l=english&cc=US`,
      {
        timeout: 4000,
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      }
    );
    const items = storeRes.data?.items || [];
    for (const item of items) {
      const id = Number(item.id);
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        rawResults.push({
          appid: id,
          name: item.name,
          header_image: item.tiny_image || `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/header.jpg`,
          capsule_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/capsule_616x353.jpg`,
          portrait_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900.jpg`,
          hero_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/library_hero.jpg`,
          publisher: "Steam Store",
          developer: "Steam",
          price: item.price?.final ? `$${(item.price.final / 100).toFixed(2)}` : "View details",
          genres: ["Steam Game"],
          release_date: "Steam",
          categories: [],
          movies: [],
          website: `https://store.steampowered.com/app/${id}`,
          isRaw: true,
        });
        if (rawResults.length >= limit) break;
      }
    }
  } catch (err) {
    console.warn("Steam Store search failed:", err.message);
  }

  // 2. If needed, also search in gameCache.rawGames if available
  if (rawResults.length < limit && gameCache.rawGames && gameCache.rawGames.length > 0) {
    const lowerQ = query.toLowerCase();
    for (const g of gameCache.rawGames) {
      if (g.name && g.name.toLowerCase().includes(lowerQ) && !seenIds.has(g.appid)) {
        seenIds.add(g.appid);
        rawResults.push({
          appid: g.appid,
          name: g.name,
          header_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/header.jpg`,
          capsule_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/capsule_616x353.jpg`,
          portrait_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/library_600x900.jpg`,
          hero_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${g.appid}/library_hero.jpg`,
          publisher: "Steam Store",
          developer: "Steam",
          price: "View details",
          genres: ["Steam Game"],
          release_date: "Steam",
          categories: [],
          movies: [],
          website: `https://store.steampowered.com/app/${g.appid}`,
          isRaw: true,
        });
        if (rawResults.length >= limit) break;
      }
    }
  }

  return rawResults;
}

const emptyRatingSummary = { averageRating: 0, totalRatings: 0 };

async function getGameRatingSummaries(appids) {
  const groups = await GameComment.aggregate([
    { $match: { steam_appid: { $in: appids } } },
    { $group: { _id: "$steam_appid", averageRating: { $avg: "$rating" }, totalRatings: { $sum: 1 } } },
  ]);
  return new Map(groups.map(({ _id, averageRating, totalRatings }) => [
    _id, { averageRating: Math.round(averageRating * 10) / 10, totalRatings },
  ]));
}

async function withSearchRatings(results, includeRatings) {
  if (includeRatings !== "true" || !results.length) return results;
  const ids = [...new Set(results.map((game) => steamAppId(game.appid)).filter(Boolean))];
  try {
    const ratings = await getGameRatingSummaries(ids);
    return results.map((game) => ({ ...game, ratingSummary: ratings.get(Number(game.appid)) || emptyRatingSummary }));
  } catch (error) {
    console.warn("Could not load search ratings:", error.message);
    return results;
  }
}

router.get("/search", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const limit = parseInt(req.query.limit) || 8; // Default to 8 if not specified

  if (!q) return res.status(200).json([]);

  try {
    // If numeric, search by appid first; otherwise use case-insensitive name match.
    const isNum = /^\d+$/.test(q);
    const filter = isNum
      ? { steam_appid: Number(q) }
      : { name: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } };

    // Use the limit parameter
    const docs = await SearchGames.find(filter)
      .limit(limit)
      .select(
        "steam_appid website name portrait_image hero_image categories release_date publishers developers price genres capsule_image header_image"
      )
      .lean();
      
    const results = docs.map((d) => ({
      appid: d.steam_appid,
      name: d.name,
      portrait_image: d.portrait_image || "/default-game-cover.jpg",
      hero_image : d.hero_image || "/default-game-cover.jpg",
      release_date: d.release_date || "Unknown",
      categories : d.categories || [],
      publisher: d.publishers?.[0]  || "Unknown",
      movies : d.movies || [],
      developer: d.developers?.[0]  || "Unknown",
      price: d.price || "Free",
      genres: d.genres?.map((g) => g) || ["No genre"],
      header_image: d.header_image || "/default-game-cover.jpg",
      capsule_image:
        d.capsule_image || d.header_image || "/default-game-cover.jpg",
      website: d.website || "No website available",
      isRaw: false,
    }));

    // If we have fewer results than the limit, also search Steam raw data so user can find games not yet in MongoDB
    if (results.length < limit) {
      const existingIds = new Set(results.map((r) => Number(r.appid)));
      const rawGames = await searchSteamRawGames(q, existingIds, limit - results.length);
      results.push(...rawGames);
    }

    res.status(200).json(await withSearchRatings(results, req.query.includeRatings));
  } catch (err) {
    console.error("Search DB error:", err.message);
    res
      .status(500)
      .json({ message: "Search failed", error: err.message, games: [] });
  }
});

// Bounded, catalog-only typo suggestions; the normal search remains unchanged.
router.get("/search/suggestions", async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  const prefixes = suggestionPrefixes(query);
  if (!prefixes.length) return res.json([]);
  try {
    const docs = await SearchGames.find({
      type: { $in: ["game", null] },
      $or: prefixes.map((prefix) => ({ name: { $regex: prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" } })),
    }).select("steam_appid name developers publishers genres categories header_image capsule_image")
      .limit(200).lean();
    const ranked = rankSuggestions(query, docs).map((game) => ({ ...game, appid: game.steam_appid }));
    res.json(await withSearchRatings(ranked, req.query.includeRatings));
  } catch (error) {
    console.error("Could not load search suggestions:", error.message);
    res.status(500).json({ message: "Could not load suggestions." });
  }
});

router.get("/search/by-genres", async (req, res) => {
  const genres = (req.query.genres || "").split(",").filter(Boolean);
  const limit = parseInt(req.query.limit) || 10;

  if (genres.length === 0) return res.status(200).json([]);

  try {
    // Create a case-insensitive regex for each genre
    const genreRegexes = genres.map((genre) => new RegExp(genre, "i"));

    // Find games that have at least one matching genre
    const docs = await SearchGames.find({
      genres: { $in: genreRegexes },
    })
      .limit(limit)
      .select("steam_appid website name portrait_image hero_image categories release_date publishers developers price genres capsule_image header_image")
      .lean();

    const results = docs.map((d) => ({
      appid: d.steam_appid,
      name: d.name,
      portrait_image: d.portrait_image || "/default-game-cover.jpg",
      hero_image : d.hero_image || "/default-game-cover.jpg",
      release_date: d.release_date || "Unknown",
      categories : d.categories || [],
      publisher: d.publishers?.[0] || d.publisher || "Unknown",
      movies : d.movies || [],
      developer: d.developers?.[0] || d.developer || "Unknown",
      price: d.price || "Free",
      genres: d.genres?.map((g) => g) || ["No genre"],
      header_image: d.header_image || "/default-game-cover.jpg",
      capsule_image:
        d.capsule_image || d.header_image || "/default-game-cover.jpg",
      website: d.website || "No website available",
    }));

    res.status(200).json(await withSearchRatings(results, req.query.includeRatings));
  } catch (err) {
    console.error("Genre search DB error:", err.message);
    res
      .status(500)
      .json({ message: "Genre search failed", error: err.message, games: [] });
  }
});

 
router.get("/search/advanced" , async (req, res) => {
   const tags = (req.query.tags || "").split(",").filter(Boolean);
   const limit = parseInt(req.query.limit) || 20;

  if (tags.length === 0) return res.status(200).json([]);
   try {
    const allResults = [];
    
    // Har tag ke liye multiple searches
    for (const tag of tags) {
      // Search by name/title
      const nameResults = await SearchGames.find({
        name: { $regex: tag, $options: "i" }
      }).limit(10).lean();

      // Search by genre
      const genreResults = await SearchGames.find({
        genres: { $regex: tag, $options: "i" }
      }).limit(10).lean();

      // Search by publisher
      const publisherResults = await SearchGames.find({
        publishers: { $regex: tag, $options: "i" }
      }).limit(10).lean();

      // Combine with match type
      allResults.push(
        ...nameResults.map(g => ({...g, matchType: "Title Match", matchedTag: tag})),
        ...genreResults.map(g => ({...g, matchType: "Genre Match", matchedTag: tag})),
        ...publisherResults.map(g => ({...g, matchType: "Publisher Match", matchedTag: tag}))
      );
    }

    // Remove duplicates and sort by relevance
    const uniqueResults = [];
    const seenAppIds = new Set();

    allResults.forEach(game => {
      if (!seenAppIds.has(game.steam_appid)) {
        seenAppIds.add(game.steam_appid);
        
        // Count how many tags this game matches
        const tagMatches = tags.filter(tag => 
          game.name?.toLowerCase().includes(tag.toLowerCase()) ||
          game.genres?.some(genre => genre.toLowerCase().includes(tag.toLowerCase())) ||
          game.publishers?.some(pub => pub.toLowerCase().includes(tag.toLowerCase()))
        ).length;

        uniqueResults.push({
          ...game,
          relevanceScore: tagMatches,
          matchedTags: tags.filter(tag => 
            game.name?.toLowerCase().includes(tag.toLowerCase()) ||
            game.genres?.some(genre => genre.toLowerCase().includes(tag.toLowerCase())) ||
            game.publishers?.some(pub => pub.toLowerCase().includes(tag.toLowerCase()))
          )
        });
      }
    });

    // Sort by relevance (more tag matches = higher)
    uniqueResults.sort((a, b) => b.relevanceScore - a.relevanceScore);
    
    const finalResults = uniqueResults.slice(0, limit).map(d => ({
      appid: d.steam_appid,
      name: d.name,
      portrait_image: d.portrait_image || "/default-game-cover.jpg",
      hero_image: d.hero_image || "/default-game-cover.jpg",
      release_date: d.release_date || "Unknown",
      categories: d.categories || [],
      publisher: d.publishers?.[0] || "Unknown",
      developer: d.developers?.[0] || "Unknown",
      price: d.price || "Free",
      genres: d.genres || ["No genre"],
      header_image: d.header_image || "/default-game-cover.jpg",
      capsule_image: d.capsule_image || d.header_image || "/default-game-cover.jpg",
      website: d.website || "No website available",
      matchType: d.matchType,
      relevanceScore: d.relevanceScore,
      matchedTags: d.matchedTags
    }));

    res.status(200).json(await withSearchRatings(finalResults, req.query.includeRatings));
  } catch (err) {
    console.error("Advanced search error:", err.message);
    res.status(500).json({ message: "Advanced search failed", error: err.message });
  }
});

//OLD - if needed
// router.get("/game/:appid", async (req, res) => {
//   const { appid } = req.params;

//   try {
//     const response = await steamAPI.get(
//       `https://store.steampowered.com/api/appdetails?appids=${appid}`
//     );

//     const gameDetails = response.data[appid]?.data;
//     if (!gameDetails) {
//       return res.status(404).json({ message: "Game details not found" });
//     }

//     res.status(200).json(gameDetails);
//   } catch (err) {
//     console.error(`❌ Error fetching details for appid ${appid}:`, err.message);
//     res.status(500).json({ message: "Failed to fetch game details" });
//   }
// });

router.get("/game/:appid/download", async (req, res) => {
  const appId = steamAppId(req.params.appid);
  if (!appId) return res.status(400).json({ message: "Invalid appid" });
  try {
    const result = await getGameDownload(appId, req.app.get("downloadCatalogConfig"));
    res.json(result);
  } catch (error) {
    console.error("Could not load game download:", error.message);
    res.status(503).json({ message: "Download options are unavailable right now." });
  }
});

// Share a cold catalog lookup between concurrent visitors to the same game.
const pendingGameImports = new Map();
function importGameOnce(appid) {
  if (pendingGameImports.has(appid)) return pendingGameImports.get(appid);
  const request = fetchAndSaveGameToDB(appid).finally(() => pendingGameImports.delete(appid));
  pendingGameImports.set(appid, request);
  return request;
}

router.get("/game/:appid", async (req, res) => {
  try {
    const appid = steamAppId(req.params.appid);
    if (!appid) {
      return res.status(400).json({ message: "Invalid appid" });
    }

    const filter = { steam_appid: appid };
    const searchGame = await SearchGames.findOne(filter);
    if (searchGame) return res.json(await fillSteamDisplayFields(searchGame, SearchGames));

    const homeGame = await HomeGame.findOne(filter);
    if (homeGame) return res.json(await fillSteamDisplayFields(homeGame, HomeGame));

    const game = await importGameOnce(appid);

    if (!game) {
      return res.status(404).json({ message: "Game not found" });
    }

    res.json(game); // ✅ send full object
  } catch (err) {
    console.error("Error fetching game by appid:", err.message);
    res.status(500).json({ message: "Server Error" });
  }
});

// Explicit endpoint to import a game by appid
router.post("/import/:appid", async (req, res) => {
  try {
    const appid = parseInt(req.params.appid, 10);
    if (isNaN(appid)) {
      return res.status(400).json({ message: "Invalid appid" });
    }

    let game = await SearchGames.findOne({ steam_appid: appid });
    if (!game) {
      console.log(`[POST /import/:appid] Importing game ${appid} to DB...`);
      game = await fetchAndSaveGameToDB(appid);
    }

    if (!game) {
      return res.status(404).json({ message: "Failed to import game from Steam" });
    }

    res.status(200).json({ success: true, message: "Game imported successfully", game });
  } catch (err) {
    console.error("Error importing game:", err.message);
    res.status(500).json({ message: "Import failed", error: err.message });
  }
});

// Helper to compute overall review stats for a game
async function getOverallRatingStats(appid) {
  const [ratings, distribution] = await Promise.all([
    getGameRatingSummaries([appid]),
    GameComment.aggregate([
      { $match: { steam_appid: appid } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]),
  ]);

  const distMap = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  distribution.forEach((item) => {
    if (item._id >= 1 && item._id <= 5) {
      distMap[item._id] = item.count;
    }
  });

  return { ...(ratings.get(appid) || emptyRatingSummary), distribution: distMap };
}

// ✅ GET /api/games/:appid/reviews - Overall rating and optional personal user review
router.get("/:appid/reviews", async (req, res) => {
  try {
    const appid = parseInt(req.params.appid, 10);
    if (isNaN(appid)) {
      return res.status(400).json({ message: "Invalid appid" });
    }

    const [overall, recentReviews] = await Promise.all([
      getOverallRatingStats(appid),
      GameComment.find({ steam_appid: appid, comment: { $type: "string", $ne: "" } })
        .select("rating comment createdAt updatedAt user_id")
        .sort({ updatedAt: -1 }).limit(5)
        .populate("user_id", "name username").lean(),
    ]);

    // Optional user check from Bearer token
    let userReview = null;
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.split(" ")[1];
      try {
        const decoded = jwt.verify(token, process.env.JWT_KEY);
        if (decoded?.id) {
          const found = await GameComment.findOne({
            user_id: decoded.id,
            steam_appid: appid,
          }).lean();
          if (found) {
            userReview = {
              _id: found._id,
              rating: found.rating,
              comment: found.comment,
              createdAt: found.createdAt,
              updatedAt: found.updatedAt,
            };
          }
        }
      } catch {
        // Token invalid or expired: gracefully ignore for public review view
      }
    }

    res.json({ overall, userReview, recentReviews: recentReviews.map((review) => ({
      id: review._id,
      rating: review.rating,
      comment: review.comment,
      createdAt: review.createdAt,
      updatedAt: review.updatedAt,
      author: review.user_id?.name || review.user_id?.username || "Player",
    })) });
  } catch (err) {
    console.error("Error fetching reviews:", err.message);
    res.status(500).json({ message: "Server error", error: err.message });
  }
});

// ✅ POST /api/games/:appid/review - Upsert personal review and return updated stats
router.post("/:appid/review", verifyToken, async (req, res) => {
  try {
    const appid = parseInt(req.params.appid, 10);
    if (isNaN(appid)) {
      return res.status(400).json({ message: "Invalid appid" });
    }

    const rating = Number(req.body.rating);
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ message: "Rating must be between 1 and 5 stars" });
    }

    const comment = typeof req.body.review === "string"
      ? req.body.review.trim()
      : typeof req.body.comment === "string"
      ? req.body.comment.trim()
      : "";

    const user_id = req.user.id;

    const { value: review, lastErrorObject } = await GameComment.findOneAndUpdate(
      { user_id, steam_appid: appid },
      {
        rating,
        comment,
        is_edited: true,
        updatedAt: new Date(),
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, includeResultMetadata: true }
    );

    const overall = await getOverallRatingStats(appid);

    const io = req.app.get("io");
    if (io && (comment || lastErrorObject?.updatedExisting)) {
      GameComment.findById(review._id)
        .populate("user_id", "name username profilePic")
        .lean()
        .then((populated) => {
          if (!populated) return;
          if (!populated.comment?.trim()) {
            if (lastErrorObject?.updatedExisting) {
              io.emit("communityReviewRemoved", { _id: populated._id, steam_appid: populated.steam_appid });
            }
          } else {
            const u = populated.user_id || {};
            io.emit("newCommunityReview", {
              _id: populated._id,
              steam_appid: populated.steam_appid,
              rating: populated.rating,
              comment: populated.comment,
              likesCount: Array.isArray(populated.likes) ? populated.likes.length : 0,
              dislikesCount: Array.isArray(populated.dislikes) ? populated.dislikes.length : 0,
              score: populated.score || 0,
              createdAt: populated.createdAt,
              updatedAt: populated.updatedAt,
              user: {
                _id: u._id,
                name: u.name,
                username: u.username,
                profilePic: u.profilePic?.data
                  ? {
                      data: u.profilePic.data.toString("base64"),
                      contentType: u.profilePic.contentType,
                    }
                  : null,
              },
            });
          }
        })
        .catch(() => {});
    }

    res.json({
      message: "Review saved successfully",
      userReview: {
        _id: review._id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
      },
      overall,
    });
  } catch (err) {
    console.error("Error saving review:", err.message);
    res.status(500).json({ message: "Server error", error: err.message });
  }
});

// ✅ DELETE /api/games/:appid/review - Remove personal review
router.delete("/:appid/review", verifyToken, async (req, res) => {
  try {
    const appid = parseInt(req.params.appid, 10);
    if (isNaN(appid)) {
      return res.status(400).json({ message: "Invalid appid" });
    }

    await GameComment.findOneAndDelete({ user_id: req.user.id, steam_appid: appid });
    const overall = await getOverallRatingStats(appid);

    res.json({ message: "Review deleted successfully", overall });
  } catch (err) {
    console.error("Error deleting review:", err.message);
    res.status(500).json({ message: "Server error", error: err.message });
  }
});

module.exports = router;
