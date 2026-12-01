const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { getConsoleLogo, validLogoUrl } = require("../services/consoleLogos");

test("only SteamGridDB logo CDN URLs are accepted", () => {
  assert.equal(validLogoUrl("https://cdn2.steamgriddb.com/logo/abcdef012345.png"), true);
  for (const url of ["http://cdn2.steamgriddb.com/logo/abcdef.png", "https://cdn2.steamgriddb.com.evil.test/logo/a.png", "https://cdn2.steamgriddb.com/logo/../secret.png", "https://cdn2.steamgriddb.com/logo/a.png?x=1", "https://cdn2.steamgriddb.com/logo/a.svg"]) assert.equal(validLogoUrl(url), false);
});

test("logo lookups share concurrent requests and cache the result", async () => {
  const original = axios.get;
  const originalKey = process.env.STEAMGRIDDB_KEY;
  let count = 0;
  process.env.STEAMGRIDDB_KEY = "test-only";
  axios.get = async () => { count++; return { data: { data: [{ url: "https://evil.test/logo/a.png" }, { url: "https://cdn2.steamgriddb.com/logo/abc123.png" }] } }; };
  try {
    const results = await Promise.all([getConsoleLogo("987654321"), getConsoleLogo("987654321")]);
    assert.deepEqual(results, ["https://cdn2.steamgriddb.com/logo/abc123.png", "https://cdn2.steamgriddb.com/logo/abc123.png"]);
    assert.equal(await getConsoleLogo("987654321"), results[0]);
    assert.equal(count, 1);
  } finally { axios.get = original; if (originalKey === undefined) delete process.env.STEAMGRIDDB_KEY; else process.env.STEAMGRIDDB_KEY = originalKey; }
});
