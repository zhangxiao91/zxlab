import { blogOrigin, legacyOrigin, isSitePath, isPublicApi } from "../blog/urls.mjs";

export function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname !== new URL(legacyOrigin).hostname || !["GET", "HEAD"].includes(request.method)) return next();

  // Never redirect a signed-in API request across origins.
  const api = isPublicApi(url.pathname);
  if (!api && !isSitePath(url.pathname)) return next();
  const target = new URL(blogOrigin);
  target.pathname = url.pathname;
  target.search = url.search;
  return Response.redirect(target.href, api ? 308 : 301);
}
