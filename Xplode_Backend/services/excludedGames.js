// Steam IDs hidden from automatic store sections; direct search remains available.
const excludedGameIds = new Set([4262460]); // ROB RUN

function isExcludedGame(appid) {
  return excludedGameIds.has(Number(appid));
}

module.exports = { excludedGameIds, isExcludedGame };
