import type { Connect, Plugin, PreviewServer, ViteDevServer } from "vite";
import { loadEnv } from "vite";
import { handleApi } from "./server/api.mjs";

const ROUTES = ["kpi", "sites", "insights", "states", "telemetry", "series"] as const;

function attachApiMiddleware(
  middlewares: Connect.Server,
  mode: string,
  envDir: string
) {
  const env = loadEnv(mode, envDir, "");

  middlewares.use(async (req, res, next) => {
    const pathname = (req.url || "").split("?")[0];
    const route = ROUTES.find((name) => pathname === `/api/${name}`);

    if (!route) {
      next();
      return;
    }

    await handleApi(route, req, res, env);
  });
}

export function sheetsApiPlugin(): Plugin {
  return {
    name: "sheets-api",
    configureServer(server: ViteDevServer) {
      attachApiMiddleware(
        server.middlewares,
        server.config.mode,
        server.config.envDir || server.config.root
      );
    },
    configurePreviewServer(server: PreviewServer) {
      attachApiMiddleware(
        server.middlewares,
        "production",
        server.config.envDir || server.config.root
      );
    },
  };
}
