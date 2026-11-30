const mongoose = require("mongoose");

const entrySchema = new mongoose.Schema({
  appId: Number,
  title: String,
  titleKey: String,
  url: String,
  host: String,
  kind: { type: String, enum: ["file", "page"] },
}, { _id: false });

// Replace the entries in one write so readers always see a complete catalog.
const catalogSchema = new mongoose.Schema({
  _id: String,
  entries: { type: [entrySchema], default: undefined },
  nextSyncAt: Date,
  syncKey: String,
  syncedAt: Date,
  feedUrl: String,
  etag: String,
  lastModified: String,
  approvedHosts: String,
  entryVersion: Number,
  fromRemote: Boolean,
});

module.exports = mongoose.model("DownloadCatalog", catalogSchema);
