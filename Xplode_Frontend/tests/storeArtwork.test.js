import { test } from "node:test";
import assert from "node:assert/strict";
import { getStoreArtwork } from "../src/utils/storeArtwork.js";

test("only the requested three games have portrait and wide poster overrides", () => {
  for (const id of [4115450, 4435490, 3357650]) {
    const artwork = getStoreArtwork(id);
    assert.match(artwork.portrait, /^https:\/\/cdn2\.steamgriddb\.com\/grid\//);
    assert.match(artwork.wide, /^https:\/\/cdn2\.steamgriddb\.com\/grid\//);
    assert.notEqual(artwork.portrait, artwork.wide);
  }
  for (const id of [1172470, 1808500, 346110, 2208920, 2807960]) assert.equal(getStoreArtwork(id), null);
});
