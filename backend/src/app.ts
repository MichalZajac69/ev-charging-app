import cors from "cors";
import express from "express";
import {
  getBestChargingWindow,
  getThreeDayEnergyMix,
  loadGenerationIntervals,
  type GenerationLoader,
} from "./carbonIntensity";

export function createApp(loadIntervals: GenerationLoader = loadGenerationIntervals) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  app.get("/health", (_request, response) => {
    response.json({ status: "ok" });
  });

  app.get("/api/energy-mix", async (_request, response) => {
    try {
      response.json(await getThreeDayEnergyMix(new Date(), loadIntervals));
    } catch (error) {
      console.error("Unable to load energy mix:", error);
      response.status(503).json({
        error: "Energy mix data is temporarily unavailable.",
        code: "CARBON_API_UNAVAILABLE",
      });
    }
  });

  app.get("/api/best-charging-window", async (request, response) => {
    const rawHours = request.query.hours;
    if (typeof rawHours !== "string" || !/^[1-6]$/.test(rawHours)) {
      response.status(400).json({
        error: "The hours query parameter must be a whole number from 1 to 6.",
        code: "INVALID_CHARGING_HOURS",
      });
      return;
    }

    try {
      const result = await getBestChargingWindow(
        Number(rawHours),
        new Date(),
        loadIntervals,
      );
      if (!result.available) {
        response.status(503).json({
          error: "No complete charging window is available in the forecast.",
          code: "INSUFFICIENT_FORECAST_DATA",
          coverage: result.coverage,
        });
        return;
      }

      response.json(result);
    } catch (error) {
      console.error("Unable to calculate the best charging window:", error);
      response.status(503).json({
        error: "Charging forecast data is temporarily unavailable.",
        code: "CARBON_API_UNAVAILABLE",
      });
    }
  });

  return app;
}
