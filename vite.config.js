import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

/* The sample data exists only for the parity build, which compares the app with the approved prototype.
   Every other build swaps both seed files for empty states, so no sample row can reach a real visitor. */
function noSampleData(enabled) {
  const swap = {
    [fileURLToPath(new URL("./src/apps/creator/data/seed.js", import.meta.url))]: fileURLToPath(
      new URL("./src/apps/creator/data/empty.js", import.meta.url),
    ),
    [fileURLToPath(new URL("./src/apps/brand/seed.js", import.meta.url))]: fileURLToPath(
      new URL("./src/apps/brand/empty.js", import.meta.url),
    ),
  };
  const norm = p => p.replace(/\\/g, "/").toLowerCase();
  const table = new Map(Object.entries(swap).map(([k, v]) => [norm(k), v]));
  return {
    name: "linkloom-no-sample-data",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!enabled || !/seed(\.js)?$/.test(source)) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      const to = r && table.get(norm(r.id));
      return to ?? null;
    },
  };
}

/* The dashboards and the sign-in page call the API as soon as their script runs. Opening the connection while the
   script is still downloading takes the DNS and TLS setup off that first request. */
function apiPreconnect(origin) {
  return {
    name: "linkloom-api-preconnect",
    transformIndexHtml(_html, ctx) {
      if (!origin || /(^|\/)index\.html$/.test(ctx.filename.replace(/\\/g, "/"))) return;
      return [
        { tag: "link", attrs: { rel: "preconnect", href: origin, crossorigin: true }, injectTo: "head" },
      ]; // after the Google tag, which Google wants first in <head>
    },
  };
}

/* Clean addresses (/signin, /brand, /app), as Vercel serves them with "cleanUrls" in vercel.json: the local dev and
   preview servers map them to the .html pages the same way, so the app's links work everywhere. */
const PAGES = ["signin", "brand", "app"];
/* The dashboards' screens as addresses (/home, /job/k1): the same list as vercel.json. ?as=brand or ?as=creator on
   the link, else the ll_app cookie (shared/addr.js), says which dashboard; without either, the creator one. */
const SCREENS = new Set(
  "active bid bids campaign campaigns cart chat creator creators earnings forgot home job jobs kyc login messages payments pitches post profile reports reset saved setup signup support work".split(
    " ",
  ),
);
function cleanUrls() {
  const rewrite = (req, _res, next) => {
    const [path, q = ""] = req.url.split("?");
    const name = path.replace(/^\/|\/$/g, "");
    const first = name.split("/")[0];
    if (PAGES.includes(name)) req.url = `/${name}.html${q ? "?" + q : ""}`;
    else if (first === "brand" && name.includes("/"))
      req.url = `/app.html${q ? "?" + q : ""}`; // a creator's brand page
    else if (SCREENS.has(first)) {
      /* a link from another page says which dashboard (?as=brand / ?as=creator); else the ll_app cookie */
      const as = new URLSearchParams(q).get("as");
      const brand = as ? as === "brand" : /(?:^|;\s*)ll_app=brand(?:;|$)/.test(req.headers.cookie || "");
      req.url = `/${brand ? "brand" : "app"}.html${q ? "?" + q : ""}`;
    }
    next();
  };
  return {
    name: "linkloom-clean-urls",
    configureServer: server => void server.middlewares.use(rewrite),
    configurePreviewServer: server => void server.middlewares.use(rewrite),
  };
}

const BACKEND = "https://collab-api-ewju.onrender.com";

/* Same as the /api rewrite in vercel.json, for `vite` and `vite preview` with VITE_API_BASE_URL=/api. */
const apiProxy = {
  "/api": { target: BACKEND, changeOrigin: true, rewrite: p => p.replace(/^\/api/, "") },
};

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const parity = !!(env.VITE_TEST_HOOKS || process.env.VITE_TEST_HOOKS);
  const base = (env.VITE_API_BASE_URL || BACKEND).replace(/\/+$/, "");
  return {
    /* absolute: pages live at nested addresses (/job/k1), where "./assets" would point at /job/assets */
    base: "/",
    plugins: [
      react(),
      cleanUrls(),
      noSampleData(!parity),
      /* a same-site base ("/api") needs no preconnect: the page's own connection is reused */
      apiPreconnect(parity || base.startsWith("/") ? "" : base),
    ],
    server: { proxy: apiProxy },
    preview: { proxy: apiProxy },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    build: {
      target: "es2022",
      cssTarget: "chrome120",
      sourcemap: true,
      /* Two documents on purpose: the landing page and the dashboard define the same global classes differently. */
      rollupOptions: {
        input: {
          landing: fileURLToPath(new URL("./index.html", import.meta.url)),
          app: fileURLToPath(new URL("./app.html", import.meta.url)),
          brand: fileURLToPath(new URL("./brand.html", import.meta.url)),
          signin: fileURLToPath(new URL("./signin.html", import.meta.url)),
        },
      },
    },
  };
});
