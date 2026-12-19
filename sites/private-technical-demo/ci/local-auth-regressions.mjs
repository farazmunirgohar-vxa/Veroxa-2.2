import assert from "node:assert/strict";
import test from "node:test";
import { localAuthMiddleware, LOCAL_AUTH_COOKIE } from "../build/local-auth.mjs";

// Exercise the actual middleware without opening a socket, including raw headers.
function request(url, { host = "localhost:8787", headers = {}, raw = [], remote = "127.0.0.1" } = {}) {
  const values = { host, ...headers };
  const req = { method: "GET", url, headers: values, rawHeaders: [...Object.entries(values).flat(), ...raw], socket: { remoteAddress: remote } };
  const result = { statusCode: 200, headers: {}, next: false, setHeader(name, value) { this.headers[name.toLowerCase()] = value; }, end() {} };
  localAuthMiddleware()(req, result, () => { result.next = true; });
  return { ...result, req };
}

test("rejects a redirect that normalizes into a protocol-relative URL", () => {
  for (const path of ["/a/..//example.invalid", "/%2e%2e//example.invalid", "//example.invalid", "/\\example.invalid"]) {
    const got = request("/signin-with-chatgpt?return_to=" + encodeURIComponent(path));
    assert.equal(got.statusCode, 302);
    assert.equal(got.headers.location, "/", path);
  }
});

test("valid local redirect and cookie remain supported", () => {
  const out = request("/signin-with-chatgpt?return_to=%2Fdemo%3Fx%3D1%23part");
  assert.equal(out.headers.location, "/demo?x=1#part");
  assert.match(out.headers["set-cookie"], /HttpOnly; SameSite=Lax/);
});

test("invalid hosts and non-loopback peers cannot reach the local auth or worker", () => {
  for (const host of ["example.invalid", "attacker@localhost:8787", "localhost:8787/path"]) {
    for (const url of ["/", "/signin-with-chatgpt"]) {
      const got = request(url, { host, headers: { cookie: LOCAL_AUTH_COOKIE + "=1" } });
      assert.equal(got.statusCode, 403, host + url);
      assert.equal(got.next, false);
    }
  }
  assert.equal(request("/", { remote: "192.0.2.1" }).statusCode, 403);
  assert.equal(request("/", { raw: ["Host", "other.invalid"] }).statusCode, 403);
});

test("cross-origin sign-in and sign-out are denied, without setting cookies", () => {
  for (const route of ["/signin-with-chatgpt", "/signout-with-chatgpt"]) {
    for (const headers of [{ origin: "http://localhost:9000" }, { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" }]) {
      const got = request(route, { headers });
      assert.equal(got.statusCode, 403);
      assert.equal(got.headers["set-cookie"], undefined);
    }
  }
});

test("client identity header(s) and duplicate auth cookies do not authenticate", () => {
  const got = request("/api/sessions", {
    headers: { "oai-authenticated-user-id": "attacker", cookie: LOCAL_AUTH_COOKIE + "=1; " + LOCAL_AUTH_COOKIE + "=1" },
    raw: ["Oai-Authenticated-User-Id", "second", "Oai-Authenticated-User-Email", "untrusted@example.invalid"],
  });
  assert.equal(got.next, true);
  assert.equal(got.req.headers["oai-authenticated-user-id"], undefined);
  assert.equal(got.req.rawHeaders.some((x,i) => i%2===0 && x.toLowerCase().startsWith("oai-authenticated-user-")), false);
});
