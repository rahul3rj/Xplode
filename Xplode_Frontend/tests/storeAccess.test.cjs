const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");
const { createRoutesFromElements, matchRoutes, Navigate } = require("react-router-dom");

function loadApp(location = {}) {
  const source = fs.readFileSync(path.join(__dirname, "../src/App.jsx"), "utf8");
  const { code } = transformSync(source, { format: "cjs", loader: "jsx", jsx: "automatic" });
  const module = { exports: {} };
  const guard = () => null;
  new Function("require", "module", "exports", code)((name) => {
    if (name === "react-router-dom") return {
      ...require(name),
      useLocation: () => ({ search: location.search || "", hash: location.hash || "", state: location.state }),
      useParams: () => ({ appid: location.appid || "1245620" }),
    };
    if (name === "./components/ProtectedRoute") return { __esModule: true, default: guard };
    if (name.startsWith(".")) return { __esModule: true, default: () => null };
    return require(name);
  }, module, module.exports);
  const tree = module.exports.default({});
  const routes = createRoutesFromElements(tree.props.children.props.children.props.children);
  return { routes, guard };
}

test("the store, search, game, and launcher routes are public", () => {
  const { routes, guard } = loadApp();
  for (const url of ["/store", "/store/search?q=elden", "/store/game/1245620", "/game/1245620", "/search?q=elden", "/launcher"]) {
    const matched = matchRoutes(routes, url);
    assert.ok(matched, url);
    assert.ok(!matched.some(({ route }) => route.element?.type === guard), url);
  }
  for (const url of ["/chat", "/library", "/community/home", "/settings", "/profile", "/store/unknown"]) {
    const matched = matchRoutes(routes, url);
    assert.ok(matched?.some(({ route }) => route.element?.type === guard), url);
  }
});

test("legacy game and search links retain query, fragment, and route state", () => {
  const state = { initialTags: ["Action"] };
  const { routes } = loadApp({ search: "?q=elden", hash: "#reviews", state });
  for (const [url, target] of [["/game/1245620", "/store/game/1245620?q=elden#reviews"], ["/search", "/store/search?q=elden#reviews"]]) {
    const matches = matchRoutes(routes, url);
    const element = matches.at(-1).route.element;
    const redirect = element.type(element.props);
    assert.equal(redirect.type, Navigate);
    assert.equal(redirect.props.to, target);
    assert.deepEqual(redirect.props.state, state);
    assert.equal(redirect.props.replace, true);
  }
});
