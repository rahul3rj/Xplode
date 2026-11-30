// These matching portrait and wide grids are used only for the three games
// whose catalog artwork is incomplete. The rest use their existing artwork.
const selectedPosters = {
  4115450: {
    portrait: "https://cdn2.steamgriddb.com/grid/c2ca23c951caaa036189141224933bb8.png",
    wide: "https://cdn2.steamgriddb.com/grid/8ea7ff4be18fe1959270b411b5e3a079.png",
  },
  4435490: {
    portrait: "https://cdn2.steamgriddb.com/grid/e2f7edb9b36aaae9f1fff80c0cb3d42d.png",
    wide: "https://cdn2.steamgriddb.com/grid/287f9b0ee45a7e61275206688ebc6544.jpg",
  },
  3357650: {
    portrait: "https://cdn2.steamgriddb.com/grid/2c655140a81f8a27d57576e3bf76fb90.png",
    wide: "https://cdn2.steamgriddb.com/grid/96549a39db896a82c45d9a71da2d0b2c.jpg",
  },
};

export function getStoreArtwork(appid) {
  return selectedPosters[Number(appid)] || null;
}
