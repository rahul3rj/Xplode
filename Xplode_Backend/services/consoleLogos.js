const axios = require("axios");

const entries = new Map();
const pending = new Map();
const MAX_ENTRIES = 1000;

function validLogoUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && ["cdn.steamgriddb.com", "cdn2.steamgriddb.com"].includes(url.hostname) && !url.port && !url.username && !url.password && /^\/logo\/[a-f0-9]+\.(png|webp)$/i.test(url.pathname) && !url.search && !url.hash;
  } catch { return false; }
}

async function getConsoleLogo(id) {
  const cached = entries.get(id);
  if (cached && cached.expires > Date.now()) return cached.url;
  if (pending.has(id)) return pending.get(id);
  if (!process.env.STEAMGRIDDB_KEY) throw new Error("SteamGridDB is not configured");
  const request = (async () => {
    const { data } = await axios.get(`https://www.steamgriddb.com/api/v2/logos/steam/${id}`, {
      headers: { Authorization: `Bearer ${process.env.STEAMGRIDDB_KEY}` },
      params: { types: "static", mime: "image/png" }, timeout: 5000, maxRedirects: 0,
    });
    const logos = Array.isArray(data?.data) ? data.data : [];
    const url = logos.find((logo) => validLogoUrl(logo.url))?.url || null;
    if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value);
    entries.set(id, { url, expires: Date.now() + (url ? 24 * 3600000 : 3600000) });
    return url;
  })().finally(() => pending.delete(id));
  pending.set(id, request);
  return request;
}

module.exports = { getConsoleLogo, validLogoUrl };
