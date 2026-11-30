const axios = require("axios");

const steamApi = axios.create({
  baseURL: "https://store.steampowered.com/api",
  timeout: 6000,
  headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
});
const pendingRequests = new Map();
const displayFields = ["steam_base_price", "steam_storage_required"];
const retryAfter = 24 * 60 * 60 * 1000;

function fetchSteamDetails(appid) {
  if (pendingRequests.has(appid)) return pendingRequests.get(appid);
  const request = steamApi.get(`/appdetails?appids=${appid}&cc=IN&l=english`)
    .then(({ data }) => data?.[appid]?.data || null)
    .catch((error) => {
      console.warn(`Steam details fetch failed for ${appid}: ${error.message}`);
      return null;
    })
    .finally(() => pendingRequests.delete(appid));
  pendingRequests.set(appid, request);
  return request;
}

function basePrice({ is_free, price_overview: price }) {
  if (is_free === true) return "Free";
  if (price?.initial_formatted?.trim()) return price.initial_formatted.trim();
  if (price?.final_formatted?.trim() && (price.discount_percent === 0
    || (Number.isInteger(price.initial) && price.initial === price.final))) return price.final_formatted.trim();

  if (Number.isSafeInteger(price?.initial) && price.initial > 0 && /^[A-Z]{3}$/.test(price.currency)) {
    const amount = price.initial / 100;
    return new Intl.NumberFormat("en-IN", {
      style: "currency", currency: price.currency, minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  }
}

function storageRequired(minimum) {
  if (typeof minimum !== "string") return;
  const text = minimum.replace(/<[^>]*>/g, " ").replace(/&(?:nbsp|#160|#xa0);/gi, " ");
  const size = text.match(/\b(?:storage(?: space)?|hard (?:drive|disk)(?: space)?|(?:disk|hdd) space)\s*:\s*(\d+(?:[.,]\d+)?\+?)\s*([KMGT]i?B)\b/i);
  if (size) return `${size[1]} ${size[2]}`;
}

function steamDisplayFields(details) {
  const price = basePrice(details);
  const storage = storageRequired(details.pc_requirements?.minimum);
  return {
    ...(price && { steam_base_price: price }),
    ...(storage && { steam_storage_required: storage }),
  };
}

async function fillSteamDisplayFields(game, model) {
  const missing = displayFields.filter((field) => !game[field]);
  if (!missing.length) return game;

  const stored = steamDisplayFields(game);
  const updates = {};
  for (const field of missing) {
    if (stored[field]) updates[field] = stored[field];
  }

  const checkedAt = game.steam_details_checked_at?.getTime() || 0;
  if (missing.some((field) => !updates[field]) && Date.now() - checkedAt >= retryAfter) {
    const details = await fetchSteamDetails(game.steam_appid);
    if (details) {
      const fetched = steamDisplayFields(details);
      for (const field of missing) {
        if (!updates[field] && fetched[field]) updates[field] = fetched[field];
      }
      updates.steam_details_checked_at = new Date();
    }
  }

  if (!Object.keys(updates).length) return game;
  const filter = { _id: game._id };
  for (const field of Object.keys(updates)) filter[field] = game[field] ?? null;
  try {
    return await model.findOneAndUpdate(filter, { $set: updates }, { new: true })
      || await model.findById(game._id)
      || game;
  } catch (error) {
    console.warn(`Could not save Steam details for ${game.steam_appid}: ${error.message}`);
    return game.set(updates);
  }
}

module.exports = { fetchSteamDetails, steamDisplayFields, fillSteamDisplayFields };
