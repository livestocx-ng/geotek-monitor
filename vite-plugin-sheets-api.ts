import type { Connect, Plugin, PreviewServer, ViteDevServer } from "vite";
import { loadEnv } from "vite";
import { fetchSheetValues, valuesToCsv } from "./server/sheets.mjs";
import { computeKpiMetrics, DEFAULT_METRICS } from "./server/kpi.mjs";
import { computeWaterSites } from "./server/sites.mjs";

function sendJson(res: Connect.ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function getEnv(mode: string, envDir: string) {
  return loadEnv(mode, envDir, "");
}

async function loadSheetValues(env: Record<string, string>) {
  return fetchSheetValues({
    serviceAccountKey: env.GOOGLE_SERVICE_ACCOUNT_KEY,
    spreadsheetUrl: env.GEOTEK_MONITOR_DATA_SET_URL,
  });
}

function attachApiMiddleware(
  middlewares: Connect.Server,
  mode: string,
  envDir: string
) {
  const env = getEnv(mode, envDir);

  middlewares.use(async (req, res, next) => {
    const url = req.url || "";

    try {
      if (url.startsWith("/api/kpi")) {
        try {
          const { values } = await loadSheetValues(env);
          sendJson(res, 200, computeKpiMetrics(values));
        } catch (error) {
          console.error("[vite-plugin-sheets-api:/api/kpi]", error);
          sendJson(res, 200, DEFAULT_METRICS);
        }
        return;
      }

      if (url.startsWith("/api/sites")) {
        const { values } = await loadSheetValues(env);
        sendJson(res, 200, { sites: computeWaterSites(values) });
        return;
      }

      if (url.startsWith("/api/dataset")) {
        const { values } = await loadSheetValues(env);
        const wantsCsv = url.includes("format=csv");
        if (wantsCsv) {
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.end(valuesToCsv(values));
          return;
        }
        sendJson(res, 200, { values });
        return;
      }
    } catch (error) {
      console.error("[vite-plugin-sheets-api]", error);
      sendJson(res, 500, {
        error:
          error instanceof Error ? error.message : "Failed to load dataset",
      });
      return;
    }

    next();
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
