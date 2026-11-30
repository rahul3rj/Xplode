const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { transformSync } = require("esbuild");

function makeGuard(token) {
  const Navigate = () => null;
  const Outlet = () => null;
  const source = fs.readFileSync(path.join(__dirname, "../src/components/ProtectedRoute.jsx"), "utf8");
  const { code } = transformSync(source, { format: "cjs", loader: "jsx", jsx: "automatic" });
  const module = { exports: {} };
  new Function("require", "module", "exports", code)((name) => {
    if (name === "react-router-dom") return { Navigate, Outlet, useLocation: () => ({ pathname: "/chat", search: "?conversation=abc", hash: "" }), useOutletContext: () => ({ user: "test-user" }) };
    if (name === "../utils/auth") return { useAuthToken: () => token };
    return require(name);
  }, module, module.exports);
  return { guard: module.exports.default, Navigate, Outlet };
}

test("guest direct links go to login and keep the intended destination", () => {
  const { guard, Navigate } = makeGuard(null);
  const result = guard({});
  assert.equal(result.type, Navigate);
  assert.equal(result.props.to, "/login");
  assert.equal(result.props.state.from, "/chat?conversation=abc");
});

test("signed-in users can render protected routes", () => {
  const { guard, Outlet } = makeGuard("valid-session");
  const result = guard({});
  assert.equal(result.type, Outlet);
  assert.deepEqual(result.props.context, { user: "test-user" });
});
