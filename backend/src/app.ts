import cors from "cors";
import express from "express";
import {
  getBestChargingWindow,
  getThreeDayEnergyMix,
  loadGenerationIntervals,
  type GenerationLoader,
} from "./carbonIntensity";
import type { ReservationStore } from "./reservationStore";
import {
  createReservation,
  parseReservationRequest,
  ReservationError,
} from "./reservations";

export function createApp(options: {
  reservations: ReservationStore;
  loadIntervals?: GenerationLoader;
}) {
  const app = express();
  const { reservations, loadIntervals = loadGenerationIntervals } = options;

  app.use(
    cors({
      origin: process.env.FRONTEND_URL ?? "http://localhost:5173",
    }),
  );
  app.use(express.json());

  app.get("/api/chargers", async (_request, response) => {
    try {
      response.json(await reservations.listChargers());
    } catch (error) {
      console.error("Unable to load chargers:", error);
      response.status(500).json({
        error: "Nie udało się pobrać listy ładowarek.",
        code: "CHARGERS_UNAVAILABLE",
      });
    }
  });

  app.get("/api/reservations", async (_request, response) => {
    try {
      response.json(await reservations.listReservations());
    } catch (error) {
      console.error("Unable to load reservations:", error);
      response.status(500).json({
        error: "Nie udało się pobrać listy rezerwacji.",
        code: "RESERVATIONS_UNAVAILABLE",
      });
    }
  });

  app.post("/api/reservations", async (request, response) => {
    try {
      const input = parseReservationRequest(request.body);
      const reservation = await createReservation(reservations, input);
      response.status(201).json(reservation);
    } catch (error) {
      if (error instanceof ReservationError) {
        response.status(error.status).json({
          error: error.message,
          code: error.code,
        });
        return;
      }

      console.error("Unable to create reservation:", error);
      response.status(500).json({
        error: "Nie udało się utworzyć rezerwacji.",
        code: "RESERVATION_CREATION_FAILED",
      });
    }
  });

  app.delete("/api/reservations/:id", async (request, response) => {
    try {
      const deleted = await reservations.deleteReservation(request.params.id);
      if (!deleted) {
        response.status(404).json({
          error: "Rezerwacja nie istnieje.",
          code: "RESERVATION_NOT_FOUND",
        });
        return;
      }

      response.status(204).end();
    } catch (error) {
      console.error("Unable to delete reservation:", error);
      response.status(500).json({
        error: "Nie udało się anulować rezerwacji.",
        code: "RESERVATION_CANCELLATION_FAILED",
      });
    }
  });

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
