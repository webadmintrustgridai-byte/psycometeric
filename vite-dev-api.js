import { loadEnv } from "vite";

/** Serves files of the api folder during `vite` development, as Vercel does online. */
export function devApi(names) {
  return {
    name: "workspace-dev-api",
    apply: "serve",
    configureServer(server) {
      for (const [key, value] of Object.entries(loadEnv(server.config.mode, server.config.root, ""))) process.env[key] ??= value;
      for (const name of names) {
        server.middlewares.use(`/api/${name}`, async (req, res) => {
          const parts = [];
          for await (const part of req) parts.push(part);
          const handler = (await server.ssrLoadModule(`/api/${name}.js`))[req.method];
          const response = handler
            ? await handler(new Request(`http://${req.headers.host}${req.originalUrl}`, {
                method: req.method,
                headers: Object.entries(req.headers).map(([key, value]) => [key, String(value)]),
                ...(parts.length > 0 ? { body: Buffer.concat(parts) } : {}),
              }))
            : new Response(null, { status: 405 });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => key !== "set-cookie" && res.setHeader(key, value));
          res.setHeader("Set-Cookie", response.headers.getSetCookie());
          res.end(Buffer.from(await response.arrayBuffer()));
        });
      }
    },
  };
}
