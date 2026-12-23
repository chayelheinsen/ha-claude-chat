import type { IncomingMessage } from "node:http";

export function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export function ingressPrefix(req: IncomingMessage): string {
  const forwarded = headerValue(req.headers["x-forwarded-prefix"]).trim();
  const legacy = headerValue(req.headers["x-ingress-path"]).trim();
  const raw = forwarded || legacy;
  if (!raw) {
    return "";
  }
  const withSlash = raw.startsWith("/") ? raw : `/${raw}`;
  return withSlash.replace(/\/+$/, "");
}

export function stripIngressPrefix(urlPath: string, prefix: string): string {
  if (!prefix) {
    return urlPath || "/";
  }
  if (urlPath === prefix) {
    return "/";
  }
  if (urlPath.startsWith(`${prefix}/`)) {
    return urlPath.slice(prefix.length) || "/";
  }
  return urlPath || "/";
}

export function requestPath(req: IncomingMessage): { prefix: string; path: string; search: string } {
  const host = headerValue(req.headers.host) || "localhost";
  const url = new URL(req.url ?? "/", `http://${host}`);
  const prefix = ingressPrefix(req);
  return {
    prefix,
    path: stripIngressPrefix(url.pathname, prefix),
    search: url.search,
  };
}

export function htmlBaseHref(prefix: string): string {
  if (!prefix) {
    return "/";
  }
  return `${prefix}/`;
}

export function injectBaseHref(html: string, prefix: string): string {
  const href = htmlBaseHref(prefix);
  if (html.includes("<base ")) {
    return html.replace(/<base\s+href="[^"]*"\s*\/?>/i, `<base href="${href}">`);
  }
  return html.replace(/<head>/i, `<head>\n    <base href="${href}">`);
}
