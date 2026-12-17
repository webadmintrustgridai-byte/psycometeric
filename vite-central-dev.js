import { loadEnv } from "vite";

/** Serves api/central.js during `vite` development, as Vercel does in production. */
export function centralDevApi() {
  return {
    name: "central-dev-api",
    apply: "serve",
    configureServer(server) {
      Object.assign(process.env, loadEnv(server.config.mode, server.config.root, ""));
      server.middlewares.use("/api/central", async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const { GET, POST } = await server.ssrLoadModule("/api/central.js");
        const response = await (req.method === "GET" ? GET : POST)(
          new Request(`http://${req.headers.host}${req.originalUrl}`, {
            method: req.method,
            headers: Object.entries(req.headers).map(([key, value]) => [key, String(value)]),
            ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
          }),
        );
        res.statusCode = response.status;
        response.headers.forEach((value, key) => {
          if (key !== "set-cookie") res.setHeader(key, value);
        });
        res.setHeader("Set-Cookie", response.headers.getSetCookie());
        res.end(Buffer.from(await response.arrayBuffer()));
      });
    },
  };
}
