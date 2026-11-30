const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { MemoryRouter } = require("react-router-dom");

const source = fs.readFileSync(path.join(__dirname, "../src/pages/DetailsPage.jsx"), "utf8");
const { code } = transformSync(source, { format: "cjs", loader: "jsx", jsx: "automatic" });
const moduleRef = { exports: {} };
new Function("require", "module", "exports", code)((name) => {
  if (name.startsWith(".")) return { __esModule: true, default: () => null };
  return require(name);
}, moduleRef, moduleRef.exports);

function renderReview(token) {
  return renderToStaticMarkup(React.createElement(MemoryRouter, null,
    React.createElement(moduleRef.exports.ReviewSection, {
      appid: "1245620", game: { name: "Elden Ring" }, token,
      loginState: { from: "/store/game/1245620#reviews" },
    })));
}

test("guests see the public summary and a login prompt, with no rating controls", () => {
  const html = renderReview(null);
  assert.match(html, /Community ratings/);
  assert.match(html, /No ratings yet/);
  assert.match(html, /href="\/login"/);
  assert.doesNotMatch(html, /role="radio"/);
  assert.doesNotMatch(html, /<textarea/);
});

test("signed-in users have the rating and review controls", () => {
  const html = renderReview("valid-session");
  assert.match(html, /Your rating/);
  assert.equal((html.match(/role="radio"/g) || []).length, 5);
  assert.match(html, /<textarea/);
});
