import { blogOrigin, serviceOrigin, isBlogPath } from "../blog/urls.mjs";

export function onRequest({ request, next }) {
  const url = new URL(request.url);
  if (url.hostname !== new URL(serviceOrigin).hostname || !isBlogPath(url.pathname) ||
      !["GET", "HEAD"].includes(request.method)) return next();

  const target = new URL(blogOrigin);
  target.pathname = url.pathname;
  target.search = url.search;
  return Response.redirect(target.href, 301);
}
