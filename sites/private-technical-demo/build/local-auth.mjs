// Local sign-in stand-in shared by the dev server plugin and the local start
// wrapper. Extracted unchanged in behaviour from the vendored
// @openai/sites-vite-plugin 0.2.0 middleware (see sites-vite-plugin.LICENSE).
// It runs only in a Node process on this machine. It is never imported by the
// Worker and must never be part of a built bundle.
const localUserId = "local_seedy";
const localEmail = "seedy@sites.test";
const localFullName = "Seedy";
const localCookieName = "__sites_local_auth";
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
const localAddresses = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const authPaths = new Set([
  "/signin-with-chatgpt",
  "/signout-with-chatgpt",
  "/callback",
]);

export const LOCAL_AUTH_COOKIE = localCookieName;
export const LOCAL_AUTH_EMAIL = localEmail;

/** Connect-style middleware: (request, response, next). */
export function localAuthMiddleware({ secure = false, pilotPort } = {}) {
  return (request, response, next) => {
    // Strip every raw occurrence, including duplicates with different casing.
    const identityNames = new Set(Object.keys(request.headers));
    for (let i = 0; i < request.rawHeaders.length; i += 2) {
      identityNames.add(request.rawHeaders[i].toLowerCase());
    }
    for (const name of identityNames) {
      if (name.startsWith("oai-authenticated-user-")) removeHeader(request, name);
    }

    let authority;
    let url;
    try {
      const hosts = request.rawHeaders.filter((name, index) =>
        index % 2 === 0 && name.toLowerCase() === "host");
      const host = request.headers.host;
      if (hosts.length !== 1 || typeof host !== "string" ||
          !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i.test(host)) {
        respond(response, 403);
        return;
      }
      authority = new URL(`${secure ? "https" : "http"}://${host}`);
      const target = request.url ?? "/";
      if (!target.startsWith("/") || target.startsWith("//") || target.includes("\\")) {
        respond(response, 403);
        return;
      }
      url = new URL(target, authority);
    } catch {
      respond(response, 403);
      return;
    }

    const hostname = authority.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (
      !localHosts.has(hostname) ||
      !localAddresses.has(request.socket.remoteAddress ?? "") ||
      url.origin !== authority.origin
    ) {
      respond(response, 403);
      return;
    }

    const cookies = (request.headers.cookie ?? "")
      .split(";")
      .map((cookie) => cookie.trim())
      .filter(Boolean);
    const signInCookies = cookies
      .filter((cookie) => cookie.startsWith(`${localCookieName}=`))
      .map((cookie) => cookie.slice(localCookieName.length + 1));
    const applicationCookies = cookies.filter(
      (cookie) => !cookie.startsWith(`${localCookieName}=`),
    );
    if (applicationCookies.length !== cookies.length) {
      removeHeader(request, "cookie");
      if (applicationCookies.length) {
        setHeader(request, "cookie", applicationCookies.join("; "));
      }
    }

    if (url.pathname === "/callback") {
      respond(response, 501);
      return;
    }

    const signIn = url.pathname === "/signin-with-chatgpt";
    const signOut = url.pathname === "/signout-with-chatgpt";
    if (!signIn && !signOut) {
      if (signInCookies.length === 1 && signInCookies[0] === "1") {
        setHeader(request, "oai-authenticated-user-id", localUserId);
        setHeader(request, "oai-authenticated-user-email", localEmail);
        setHeader(request, "oai-authenticated-user-full-name", localFullName);
        setHeader(
          request,
          "oai-authenticated-user-full-name-encoding",
          "percent-encoded-utf-8",
        );
      }
      next();
      return;
    }

    if (
      (request.headers.origin && request.headers.origin !== url.origin) ||
      (request.headers["sec-fetch-site"] !== undefined &&
        !["same-origin", "none"].includes(request.headers["sec-fetch-site"]))
    ) {
      respond(response, 403);
      return;
    }

    if (
      request.headers["next-router-prefetch"] !== undefined ||
      request.headers["x-middleware-prefetch"] === "1" ||
      [request.headers.purpose, request.headers["sec-purpose"]].some(
        (value) =>
          typeof value === "string" &&
          value
            .split(/[;,]/)
            .some((part) => part.trim().toLowerCase() === "prefetch"),
      )
    ) {
      respond(response, 204);
      return;
    }

    if (request.method !== "GET" && (!signOut || request.method !== "POST")) {
      response.setHeader("Allow", signIn ? "GET" : "GET, POST");
      respond(response, 405);
      return;
    }

    response.statusCode = request.method === "POST" ? 303 : 302;
    response.setHeader("Cache-Control", "private, no-store");
    response.setHeader(
      "Location",
      safeReturn(url.searchParams.get("return_to")),
    );
    response.setHeader(
      "Set-Cookie",
      `${localCookieName}=${signIn ? "1" : ""}; Path=/; ${
        signOut ? "Max-Age=0; " : ""
      }HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
    if (signOut && Number.isInteger(pilotPort)) {
      response.appendHeader("Set-Cookie", `local_pilot_team_${pilotPort}=; Path=/pilot; Max-Age=0; HttpOnly; SameSite=Strict`);
    }
    response.end();
  };
}

function removeHeader(request, name) {
  delete request.headers[name];
  for (let index = request.rawHeaders.length - 2; index >= 0; index -= 2) {
    if (request.rawHeaders[index]?.toLowerCase() === name) {
      request.rawHeaders.splice(index, 2);
    }
  }
}

function setHeader(request, name, value) {
  removeHeader(request, name);
  request.headers[name] = value;
  request.rawHeaders.push(name, value);
}

function respond(response, status) {
  response.statusCode = status;
  response.setHeader("Cache-Control", "private, no-store");
  response.end();
}

function safeReturn(value) {
  if (!value?.startsWith("/") || value.startsWith("//")) return "/";

  try {
    const url = new URL(value, "http://localhost");
    if (url.origin !== "http://localhost" || url.pathname.startsWith("//") || authPaths.has(url.pathname)) {
      return "/";
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
