import type {
  NewReservation,
  ReservationStore,
} from "./reservationStore";

const HOUR_MS = 60 * 60 * 1000;
const ISO_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export class ReservationError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ReservationError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseReservationRequest(value: unknown): NewReservation {
  if (!isRecord(value)) {
    throw new ReservationError(
      400,
      "INVALID_RESERVATION",
      "Dane rezerwacji muszą być przesłane jako obiekt JSON.",
    );
  }

  const { chargerId, startTime, hours } = value;
  if (typeof chargerId !== "string" || chargerId.trim().length === 0) {
    throw new ReservationError(
      400,
      "INVALID_CHARGER_ID",
      "Wybierz prawidłową ładowarkę.",
    );
  }

  if (
    typeof startTime !== "string" ||
    !ISO_DATETIME.test(startTime) ||
    Number.isNaN(Date.parse(startTime))
  ) {
    throw new ReservationError(
      400,
      "INVALID_START_TIME",
      "Podaj prawidłową datę i godzinę rozpoczęcia rezerwacji wraz ze strefą czasową.",
    );
  }

  if (
    typeof hours !== "number" ||
    !Number.isInteger(hours) ||
    hours < 1 ||
    hours > 6
  ) {
    throw new ReservationError(
      400,
      "INVALID_CHARGING_HOURS",
      "Czas ładowania musi wynosić od 1 do 6 pełnych godzin.",
    );
  }

  const start = new Date(startTime);
  return {
    chargerId,
    startTime: start,
    endTime: new Date(start.getTime() + hours * HOUR_MS),
  };
}

export async function createReservation(
  store: ReservationStore,
  reservation: NewReservation,
  now: () => Date = () => new Date(),
) {
  if (reservation.startTime.getTime() < now().getTime()) {
    throw new ReservationError(
      400,
      "RESERVATION_IN_PAST",
      "Rezerwacja nie może rozpoczynać się w przeszłości.",
    );
  }

  return store.transaction(async (transaction) => {
    await transaction.lockCharger(reservation.chargerId);

    if (!(await transaction.chargerExists(reservation.chargerId))) {
      throw new ReservationError(
        404,
        "CHARGER_NOT_FOUND",
        "Wybrana ładowarka nie istnieje.",
      );
    }

    if (reservation.startTime.getTime() < now().getTime()) {
      throw new ReservationError(
        400,
        "RESERVATION_IN_PAST",
        "Rezerwacja nie może rozpoczynać się w przeszłości.",
      );
    }

    if (await transaction.hasOverlap(reservation)) {
      throw new ReservationError(
        409,
        "CHARGER_UNAVAILABLE",
        "Wybrana ładowarka jest już zajęta w tym terminie.",
      );
    }

    return transaction.createReservation(reservation);
  });
}
