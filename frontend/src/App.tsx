import { useCallback, useEffect, useMemo, useState } from "react";

const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:3000"
).replace(/\/+$/, "");
const SOURCE_COLORS: Record<string, string> = {
  biomass: "#77a77a",
  coal: "#515b57",
  gas: "#d18756",
  hydro: "#65a9bb",
  imports: "#9b8cb6",
  nuclear: "#d4aa4b",
  other: "#a6aaa2",
  solar: "#edc65e",
  wind: "#4b9a78",
};
const SOURCE_LABELS: Record<string, string> = {
  biomass: "Biomasa",
  coal: "Węgiel",
  gas: "Gaz",
  hydro: "Energia wodna",
  imports: "Import",
  nuclear: "Energia jądrowa",
  other: "Pozostałe",
  solar: "Słońce",
  wind: "Wiatr",
};
const DAY_LABELS = ["Dziś", "Jutro", "Pojutrze"];
const LOCAL_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

type EnergyDay = {
  date: string;
  sourceAverages: Record<string, number | null>;
  cleanEnergyPercentage: number | null;
  availableIntervals: number;
  expectedIntervals: number;
  missingIntervals: number;
};

type EnergyMix = {
  timezone: string;
  days: EnergyDay[];
};

type Coverage = {
  availableIntervals: number;
  expectedIntervals: number;
  missingIntervals: number;
};

type ChargingWindow = {
  available: true;
  hours: number;
  startTime: string;
  endTime: string;
  averageCleanEnergyPercentage: number;
  coverage: Coverage;
};

type Charger = {
  id: string;
  name: string;
  location: string;
};

type Reservation = {
  id: string;
  chargerId: string;
  startTime: string;
  endTime: string;
  charger: Charger;
};

type ApiErrorPayload = {
  error?: string;
  code?: string;
};

class RequestError extends Error {
  constructor(
    message: string,
    readonly code?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

async function requestJson<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new RequestError(
      "Nie można połączyć się z serwerem. Sprawdź, czy backend działa.",
    );
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body as ApiErrorPayload | null;
    throw new RequestError(
      translateApiError(error?.code, error?.error) ||
        `Serwer zwrócił błąd (${response.status}).`,
      error?.code,
      response.status,
    );
  }

  return body as T;
}

function translateApiError(code?: string, fallback?: string): string {
  switch (code) {
    case "RESERVATION_IN_PAST":
      return "Rezerwacja nie może rozpoczynać się w przeszłości.";
    case "INVALID_CHARGING_HOURS":
      return "Czas ładowania musi wynosić od 1 do 6 pełnych godzin.";
    case "CHARGER_UNAVAILABLE":
      return "Wybrana ładowarka jest już zajęta w tym terminie. Wybierz inną godzinę lub ładowarkę.";
    case "CHARGER_NOT_FOUND":
      return "Wybrana ładowarka nie istnieje. Odśwież listę i spróbuj ponownie.";
    case "RESERVATION_NOT_FOUND":
      return "Ta rezerwacja nie istnieje lub została już anulowana.";
    case "CARBON_API_UNAVAILABLE":
      return "Dane o miksie energetycznym są chwilowo niedostępne.";
    case "INSUFFICIENT_FORECAST_DATA":
      return "Prognoza nie zawiera pełnego okna ładowania. Spróbuj ponownie później.";
    default:
      return fallback ?? "Wystąpił nieoczekiwany błąd. Spróbuj ponownie.";
  }
}

function formatPercent(value: number | null | undefined): string {
  return value == null
    ? "—"
    : `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(value)}%`;
}

function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: LOCAL_TIME_ZONE,
    timeZoneName: "short",
  }).format(new Date(value));
}

function formatDate(value: string | Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: LOCAL_TIME_ZONE,
  }).format(new Date(value));
}

function formatTime(value: string | Date): string {
  return new Intl.DateTimeFormat("pl-PL", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: LOCAL_TIME_ZONE,
  }).format(new Date(value));
}

function toLocalInputValue(date: Date): string {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return localDate.toISOString().slice(0, 16);
}

function getLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function sourceLabel(source: string): string {
  return (
    SOURCE_LABELS[source] ??
    source.charAt(0).toUpperCase() + source.slice(1)
  );
}

function LogoMark() {
  return (
    <span className="logo-mark" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <path
          d="M29.5 9.5C18.6 9.7 10 14 10 23.2c0 4.4 3.2 7.3 7 7.3 9.4 0 12.5-11.9 12.5-21Z"
          fill="currentColor"
          opacity=".22"
        />
        <path
          d="M12 28c3.4-5.8 8-9.9 14.7-13.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <path
          d="M8 32h24"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          opacity=".45"
        />
      </svg>
    </span>
  );
}

function Spinner({ light = false }: { light?: boolean }) {
  return (
    <span
      className={`spinner${light ? " spinner-light" : ""}`}
      aria-label="Ładowanie"
    />
  );
}

function EnergyCard({
  day,
  index,
  cleanest,
}: {
  day: EnergyDay;
  index: number;
  cleanest: boolean;
}) {
  const chartData = Object.entries(day.sourceAverages)
    .filter((entry): entry is [string, number] => entry[1] !== null && entry[1] > 0)
    .map(([source, value]) => ({ source, value }));
  const chartTotal = chartData.reduce((total, item) => total + item.value, 0);
  let chartOffset = 0;
  const chartGradient = chartData.length
    ? `conic-gradient(${chartData
        .map(({ source, value }) => {
          const start = chartOffset;
          chartOffset += (value / chartTotal) * 100;
          return `${SOURCE_COLORS[source] ?? "#829087"} ${start}% ${chartOffset}%`;
        })
        .join(", ")})`
    : "#eef0ea";
  const chartDescription = chartData
    .map(({ source, value }) => `${sourceLabel(source)} ${formatPercent(value)}`)
    .join(", ");

  return (
    <article className={`energy-card${index === 0 ? " energy-card-today" : ""}`}>
      <div className="energy-card-heading">
        <div>
          <p className="eyebrow">{DAY_LABELS[index] ?? "Prognoza"}</p>
          <h3>{formatDate(`${day.date}T12:00:00`)}</h3>
        </div>
        <div className="day-card-meta">
          {cleanest && <span className="cleanest-badge">✳ Najczystszy</span>}
          <span className="day-index">0{index + 1}</span>
        </div>
      </div>

      <div className="donut-wrap">
        <div
          aria-label={
            chartData.length > 0
              ? `Udział źródeł energii: ${chartDescription}`
              : "Brak danych o źródłach energii"
          }
          className="donut-chart"
          role="img"
          style={{ background: chartGradient }}
        />
        {chartData.length === 0 && (
          <div className="chart-empty">Brak danych</div>
        )}
        <div className="donut-center">
          <span>Czysta energia</span>
          <strong>{formatPercent(day.cleanEnergyPercentage)}</strong>
        </div>
      </div>

      <div className="source-list">
        {Object.entries(day.sourceAverages).map(([source, value]) => (
          <div className="source-item" key={source}>
            <span
              className="source-dot"
              style={{ backgroundColor: SOURCE_COLORS[source] ?? "#829087" }}
            />
            <span className="source-name">{sourceLabel(source)}</span>
            <span className="source-value">{formatPercent(value)}</span>
          </div>
        ))}
      </div>

      {day.missingIntervals > 0 && (
        <p className="data-note">
          <span aria-hidden="true">ⓘ</span>
          Dane częściowe · {day.availableIntervals}/{day.expectedIntervals}{" "}
          przedziałów 30 min
        </p>
      )}
      {day.availableIntervals === 0 && (
        <p className="data-note data-note-warn">
          Brak dostępnych danych dla tego dnia.
        </p>
      )}
    </article>
  );
}

function ReservationSchedule({
  reservations,
  chargers,
}: {
  reservations: Reservation[];
  chargers: Charger[];
}) {
  const days = useMemo(() => {
    const firstDay = new Date();
    firstDay.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(firstDay);
      date.setDate(firstDay.getDate() + index);
      const end = new Date(date);
      end.setDate(end.getDate() + 1);
      const key = getLocalDayKey(date);
      const bookings = reservations.flatMap((reservation) => {
        const startsAt = new Date(reservation.startTime);
        const endsAt = new Date(reservation.endTime);
        if (startsAt >= end || endsAt <= date) return [];

        const visibleStart = new Date(Math.max(startsAt.getTime(), date.getTime()));
        const visibleEnd = new Date(Math.min(endsAt.getTime(), end.getTime()));
        const startHours =
          visibleStart.getHours() + visibleStart.getMinutes() / 60;
        const durationHours =
          (visibleEnd.getTime() - visibleStart.getTime()) / 3_600_000;

        return [
          {
            ...reservation,
            left: (startHours / 24) * 100,
            width: (durationHours / 24) * 100,
            continuesBefore: startsAt < date,
            continuesAfter: endsAt > end,
          },
        ];
      });

      return { date, key, bookings };
    });
  }, [reservations]);

  const visibleDays = days.filter(
    (day) =>
      day.bookings.length > 0 ||
      (reservations.length === 0 && day.key === getLocalDayKey(new Date())),
  );

  return (
    <div className="schedule-card">
      <div className="schedule-heading">
        <div>
          <p className="eyebrow">Plan tygodnia</p>
          <h3>Zajętość ładowarek</h3>
        </div>
        <span className="schedule-horizon">Najbliższe 7 dni</span>
      </div>
      {reservations.length === 0 ? (
        <div className="schedule-empty">
          <span className="empty-calendar-icon" aria-hidden="true">
            ◷
          </span>
          <div>
            <strong>Twój kalendarz jest wolny</strong>
            <p>Dodaj rezerwację, a pokażemy ją na osi czasu.</p>
          </div>
        </div>
      ) : (
        <div className="schedule-days">
          {visibleDays.length === 0 ? (
            <p className="schedule-outside">
              Najbliższe rezerwacje przypadają poza widocznym tygodniem.
            </p>
          ) : (
            visibleDays.map((day) => (
              <div className="schedule-day" key={day.key}>
                <div className="schedule-date">
                  <span>{formatDate(day.date)}</span>
                  <span className="schedule-count">
                    {day.bookings.length}{" "}
                    {day.bookings.length === 1 ? "termin" : "terminy"}
                  </span>
                </div>
                <div className="timeline-scroll">
                  <div className="timeline">
                    <div className="timeline-axis">
                      {[0, 6, 12, 18, 24].map((hour) => (
                        <span
                          key={hour}
                          style={{ left: `${(hour / 24) * 100}%` }}
                        >
                          {String(hour).padStart(2, "0")}
                        </span>
                      ))}
                    </div>
                    {chargers.map((charger) => {
                      const chargerBookings = day.bookings.filter(
                        (booking) => booking.chargerId === charger.id,
                      );
                      if (chargerBookings.length === 0) return null;

                      return (
                        <div className="timeline-row" key={charger.id}>
                          <span className="timeline-charger">{charger.name}</span>
                          <div className="timeline-track">
                            {[6, 12, 18].map((hour) => (
                              <span
                                aria-hidden="true"
                                className="timeline-gridline"
                                key={hour}
                                style={{ left: `${(hour / 24) * 100}%` }}
                              />
                            ))}
                            {chargerBookings.map((booking) => (
                              <div
                                className="timeline-booking"
                                key={booking.id}
                                style={{
                                  left: `${booking.left}%`,
                                  width: `${Math.max(booking.width, 1.8)}%`,
                                }}
                                title={`${booking.charger.name}: ${booking.continuesBefore ? "← " : ""}${formatTime(booking.startTime)}–${formatTime(booking.endTime)}${booking.continuesAfter ? " →" : ""}`}
                              >
                                {booking.width > 8 && (
                                  <span>
                                    {booking.continuesBefore ? "← " : ""}
                                    {formatTime(booking.startTime)}–{formatTime(booking.endTime)}
                                    {booking.continuesAfter ? " →" : ""}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
      <p className="schedule-footnote">
        Godziny na osi czasu są wyświetlane w strefie {LOCAL_TIME_ZONE}.
      </p>
    </div>
  );
}

type AppView = "start" | "energia" | "okno" | "rezerwacje";
type Theme = "light" | "dark";

const THEME_STORAGE_KEY = "zielona-trasa-theme";

function getInitialTheme(): Theme {
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "light" || savedTheme === "dark") return savedTheme;
  } catch (error) {
    console.warn("Nie udało się odczytać zapisanego motywu:", error);
  }

  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function getViewFromHash(): AppView {
  const hash = window.location.hash.slice(1);
  return hash === "energia" || hash === "okno" || hash === "rezerwacje"
    ? hash
    : "start";
}

function App() {
  const [activeView, setActiveView] = useState<AppView>(getViewFromHash);
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [energyMix, setEnergyMix] = useState<EnergyMix | null>(null);
  const [energyLoading, setEnergyLoading] = useState(true);
  const [energyError, setEnergyError] = useState("");
  const [chargers, setChargers] = useState<Charger[]>([]);
  const [chargersLoading, setChargersLoading] = useState(true);
  const [chargerError, setChargerError] = useState("");
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [reservationsLoading, setReservationsLoading] = useState(true);
  const [reservationError, setReservationError] = useState("");
  const [reservationSuccess, setReservationSuccess] = useState("");
  const [chargingHours, setChargingHours] = useState(3);
  const [bestWindow, setBestWindow] = useState<ChargingWindow | null>(null);
  const [windowLoading, setWindowLoading] = useState(true);
  const [windowError, setWindowError] = useState("");
  const [selectedCharger, setSelectedCharger] = useState("");
  const [startTime, setStartTime] = useState(() =>
    toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [reservationHours, setReservationHours] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState("");

  const todayCleanShare = energyMix?.days[0]?.cleanEnergyPercentage;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#111a16" : "#f7f8f3");
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.warn("Nie udało się zapisać wybranego motywu:", error);
    }
  }, [theme]);

  useEffect(() => {
    const syncView = () => setActiveView(getViewFromHash());
    window.addEventListener("hashchange", syncView);
    return () => window.removeEventListener("hashchange", syncView);
  }, []);

  const refreshReservations = useCallback(async () => {
    setReservationsLoading(true);
    setReservationError("");
    try {
      setReservations(
        await requestJson<Reservation[]>("/api/reservations"),
      );
    } catch (error) {
      setReservationError(
        error instanceof Error ? error.message : "Nie udało się pobrać rezerwacji.",
      );
    } finally {
      setReservationsLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    requestJson<EnergyMix>("/api/energy-mix")
      .then((result) => {
        if (active) setEnergyMix(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setEnergyError(
            error instanceof Error ? error.message : "Nie udało się pobrać miksu.",
          );
        }
      })
      .finally(() => {
        if (active) setEnergyLoading(false);
      });

    requestJson<Charger[]>("/api/chargers")
      .then((result) => {
        if (active) {
          setChargers(result);
          setSelectedCharger((current) => current || result[0]?.id || "");
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setChargerError(
            error instanceof Error ? error.message : "Nie udało się pobrać ładowarek.",
          );
        }
      })
      .finally(() => {
        if (active) setChargersLoading(false);
      });

    void refreshReservations();
    return () => {
      active = false;
    };
  }, [refreshReservations]);

  useEffect(() => {
    const controller = new AbortController();
    setWindowLoading(true);
    setWindowError("");
    setBestWindow(null);

    requestJson<ChargingWindow>(
      `/api/best-charging-window?hours=${chargingHours}`,
      { signal: controller.signal },
    )
      .then((result) => setBestWindow(result))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setWindowError(
            error instanceof Error
              ? error.message
              : "Nie udało się znaleźć najlepszego okna.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setWindowLoading(false);
      });

    return () => controller.abort();
  }, [chargingHours]);

  const pastReservationCount = useMemo(
    () =>
      reservations.filter(
        (reservation) => new Date(reservation.endTime).getTime() < Date.now(),
      ).length,
    [reservations],
  );
  const cleanestDate = useMemo(() => {
    if (!energyMix) return null;
    return energyMix.days.reduce<EnergyDay | null>((best, day) => {
      if (day.cleanEnergyPercentage === null) return best;
      if (
        !best ||
        best.cleanEnergyPercentage === null ||
        day.cleanEnergyPercentage > best.cleanEnergyPercentage
      ) {
        return day;
      }
      return best;
    }, null)?.date ?? null;
  }, [energyMix]);

  function useBestWindow() {
    if (!bestWindow) return;
    setSelectedCharger((current) => current || chargers[0]?.id || "");
    setStartTime(toLocalInputValue(new Date(bestWindow.startTime)));
    setReservationHours(bestWindow.hours);
    setReservationError("");
    setReservationSuccess("");
    setActiveView("rezerwacje");
    window.location.hash = "rezerwacje";
  }

  async function submitReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setReservationError("");
    setReservationSuccess("");

    if (!selectedCharger) {
      setReservationError("Wybierz ładowarkę przed utworzeniem rezerwacji.");
      return;
    }
    if (!startTime || Number.isNaN(new Date(startTime).getTime())) {
      setReservationError("Wybierz prawidłową datę i godzinę rozpoczęcia.");
      return;
    }

    setSubmitting(true);
    try {
      await requestJson<Reservation>("/api/reservations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chargerId: selectedCharger,
          startTime: new Date(startTime).toISOString(),
          hours: reservationHours,
        }),
      });
      setReservationSuccess("Rezerwacja została zapisana.");
      await refreshReservations();
    } catch (error) {
      setReservationError(
        error instanceof Error ? error.message : "Nie udało się utworzyć rezerwacji.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelReservation(id: string) {
    setCancellingId(id);
    setReservationError("");
    setReservationSuccess("");
    try {
      await requestJson<void>(`/api/reservations/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      setReservationSuccess("Rezerwacja została anulowana.");
      await refreshReservations();
    } catch (error) {
      setReservationError(
        error instanceof Error ? error.message : "Nie udało się anulować rezerwacji.",
      );
    } finally {
      setCancellingId("");
    }
  }

  return (
    <div className="app-shell min-h-screen flex flex-col">
      <header className="site-header">
        <a className="brand" href="#start" aria-label="Zielona Trasa — strona główna">
          <LogoMark />
          <span>
            <strong>zielona trasa</strong>
            <small>ładuj świadomie</small>
          </span>
        </a>
        <nav className="main-nav" aria-label="Nawigacja główna">
          <a aria-current={activeView === "start" ? "page" : undefined} href="#start">Start</a>
          <a aria-current={activeView === "energia" ? "page" : undefined} href="#energia">Energia</a>
          <a aria-current={activeView === "okno" ? "page" : undefined} href="#okno">Najlepszy czas</a>
          <a aria-current={activeView === "rezerwacje" ? "page" : undefined} href="#rezerwacje">Rezerwacje</a>
        </nav>
        <div className="header-actions">
          <div className="header-status">
            <span className="status-dot" />
            <span>Wielka Brytania · live</span>
          </div>
          <button
            aria-label="Przełącz tryb kolorów"
            aria-pressed={theme === "dark"}
            className="theme-toggle"
            onClick={() => setTheme((current) => current === "light" ? "dark" : "light")}
            title={`Przełącz na tryb ${theme === "light" ? "ciemny" : "jasny"}`}
            type="button"
          >
            {theme === "light" ? (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <path d="M20.2 15.1A8.4 8.4 0 0 1 8.9 3.8 8.5 8.5 0 1 0 20.2 15.1Z" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7" />
              </svg>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="3.7" stroke="currentColor" strokeWidth="1.7" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
              </svg>
            )}
          </button>
        </div>
      </header>

      <main
        className={`flex-1 ${
          activeView === "start"
            ? "start-main"
            : activeView === "okno"
              ? "window-main"
              : ""
        }`}
      >
        {activeView === "start" && <section className="hero-section">
          <div className="hero-copy">
            <p className="hero-kicker">
              <span className="kicker-line" />
              TWOJA ENERGIA, DOBRY WYBÓR
            </p>
            <h1>
              Każda podróż
              <br />
              może być <em>bardziej zielona.</em>
            </h1>
            <p className="hero-description">
              Sprawdź, skąd płynie prąd i wybierz moment, w którym ładowanie
              zostawi mniejszy ślad.
            </p>
            <div className="hero-clean-pill" aria-live="polite">
              <span className="hero-clean-dot" aria-hidden="true" />
              <span>Dzisiejszy udział czystej energii</span>
              <strong>
                {energyLoading
                  ? "Ładowanie…"
                  : energyError
                    ? "Dane niedostępne"
                    : formatPercent(todayCleanShare)}
              </strong>
            </div>
            <a className="hero-link" href="#energia">
              Zobacz prognozę <span aria-hidden="true">↘</span>
            </a>
          </div>
          <div className="hero-art">
            <div className="hero-orbit hero-orbit-one" />
            <div className="hero-orbit hero-orbit-two" />
            <div className="hero-sun" />
            <div className="hero-leaf hero-leaf-one" />
            <div className="hero-leaf hero-leaf-two" />
            <div className="hero-sprout">
              <span />
              <span />
              <i />
            </div>
            <span className="hero-art-caption">mniej emisji, więcej drogi</span>
          </div>
        </section>}

        {activeView === "energia" && <section className="content-section energy-section" id="energia">
          <div className="section-heading">
            <div>
              <p className="section-kicker">01 / PRZEGLĄD ENERGII</p>
              <h2>Miks, który napędza dzień.</h2>
              <p className="section-description">
                Udział źródeł w brytyjskiej produkcji energii. Każdy wykres
                pokazuje średnią z dostępnych półgodzinnych pomiarów.
              </p>
            </div>
            <div className="live-label">
              <span className="status-dot" />
              Prognoza Carbon Intensity
            </div>
          </div>

          {energyError && (
            <div className="notice notice-error" role="alert">
              <span aria-hidden="true">!</span>
              <div>
                <strong>Nie udało się pobrać miksu energii</strong>
                <p>{energyError}</p>
              </div>
              <button
                className="notice-action"
                onClick={() => window.location.reload()}
                type="button"
              >
                Spróbuj ponownie
              </button>
            </div>
          )}

          <div className="energy-grid">
            {energyLoading
              ? DAY_LABELS.map((label) => (
                  <article className="energy-card loading-card" key={label}>
                    <div className="skeleton skeleton-heading" />
                    <div className="skeleton skeleton-chart" />
                    <div className="skeleton skeleton-lines" />
                  </article>
                ))
              : energyMix?.days.map((day, index) => (
                  <EnergyCard
                    cleanest={day.date === cleanestDate}
                    day={day}
                    index={index}
                    key={day.date}
                  />
                ))}
          </div>
        </section>}

        {activeView === "okno" && <section className="content-section window-section" id="okno">
          <div className="window-intro">
            <p className="section-kicker section-kicker-light">
              02 / INTELIGENTNE ŁADOWANIE
            </p>
            <h2>
              Daj baterii
              <br />
              <em>czystą godzinę.</em>
            </h2>
            <p>
              Porównujemy półgodzinne prognozy z dwóch kolejnych dni i
              znajdujemy najczystszy ciągły przedział.
            </p>
            <div className="window-decoration" aria-hidden="true">
              <span className="window-decoration-ring" />
              <span className="window-decoration-sun" />
              <span className="window-decoration-leaf" />
            </div>
          </div>

          <div className="window-result-card">
            <div className="window-card-top">
              <div>
                <p className="eyebrow">NAJCZYSTSZE OKNO</p>
                <h3>Jak długo ładujesz?</h3>
              </div>
              <span className="window-spark" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path
                    d="m12 2.75 2.1 6.65 6.65 2.1-6.65 2.1L12 20.25l-2.1-6.65-6.65-2.1 6.65-2.1L12 2.75Z"
                    stroke="currentColor"
                    strokeLinejoin="round"
                    strokeWidth="1.5"
                  />
                </svg>
              </span>
            </div>
            <div className="duration-picker" aria-label="Czas ładowania">
              {[1, 2, 3, 4, 5, 6].map((hours) => (
                <button
                  aria-pressed={chargingHours === hours}
                  className={chargingHours === hours ? "duration-active" : ""}
                  key={hours}
                  onClick={() => setChargingHours(hours)}
                  type="button"
                >
                  {hours}
                  <small>h</small>
                </button>
              ))}
            </div>

            {windowLoading ? (
              <div className="window-loading">
                <Spinner />
                <span>Szukamy najczystszego terminu…</span>
              </div>
            ) : windowError ? (
              <div className="window-error" role="alert">
                <span className="window-error-icon">↗</span>
                <div>
                  <strong>Nie znaleziono pełnego okna</strong>
                  <p>{windowError}</p>
                </div>
              </div>
            ) : bestWindow ? (
              <>
                <div className="window-score">
                  <span className="score-orbit" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                      <path
                        d="m12 2.75 2.1 6.65 6.65 2.1-6.65 2.1L12 20.25l-2.1-6.65-6.65-2.1 6.65-2.1L12 2.75Z"
                        stroke="currentColor"
                        strokeLinejoin="round"
                        strokeWidth="1.5"
                      />
                    </svg>
                  </span>
                  <div>
                    <strong>
                      {formatPercent(bestWindow.averageCleanEnergyPercentage)}
                    </strong>
                    <span>czystej energii w tym czasie</span>
                  </div>
                </div>
                <div className="window-times">
                  <div>
                    <span>ROZPOCZĘCIE</span>
                    <strong>{formatDateTime(bestWindow.startTime)}</strong>
                  </div>
                  <span className="time-arrow" aria-hidden="true">→</span>
                  <div>
                    <span>ZAKOŃCZENIE</span>
                    <strong>{formatDateTime(bestWindow.endTime)}</strong>
                  </div>
                </div>
                {bestWindow.coverage.missingIntervals > 0 && (
                  <p className="window-coverage">
                    Prognoza częściowa: {bestWindow.coverage.availableIntervals}/
                    {bestWindow.coverage.expectedIntervals} przedziałów.
                  </p>
                )}
                <button
                  className="button button-lime button-full"
                  disabled={chargers.length === 0}
                  onClick={useBestWindow}
                  type="button"
                >
                  Użyj tego terminu w rezerwacji
                  <span aria-hidden="true">↗</span>
                </button>
              </>
            ) : null}
          </div>
        </section>}

        {activeView === "rezerwacje" && <section className="content-section reservations-section" id="rezerwacje">
          <div className="section-heading reservations-heading">
            <div>
              <p className="section-kicker">03 / TWOJE ŁADOWANIE</p>
              <h2>Zaplanuj postój.</h2>
              <p className="section-description">
                Wybierz ładowarkę i termin. Resztę zapiszemy za Ciebie.
              </p>
            </div>
            <div className="booking-summary">
              <span className="summary-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path
                    d="M7 17 17 7M8 7h9v9"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.8"
                  />
                </svg>
              </span>
              <div>
                <strong>{reservations.length - pastReservationCount}</strong>
                <span>nadchodzące rezerwacje</span>
              </div>
            </div>
          </div>

          {(reservationError || reservationSuccess || chargerError) && (
            <div
              className={`notice ${reservationError || chargerError ? "notice-error" : "notice-success"}`}
              role={reservationError || chargerError ? "alert" : "status"}
            >
              <span aria-hidden="true">
                {reservationError || chargerError ? "!" : "✓"}
              </span>
              <div>
                <strong>
                  {reservationError || chargerError
                    ? "Coś poszło nie tak"
                    : "Gotowe"}
                </strong>
                <p>{reservationError || chargerError || reservationSuccess}</p>
              </div>
              <button
                aria-label="Zamknij komunikat"
                className="notice-close"
                onClick={() => {
                  setReservationError("");
                  setReservationSuccess("");
                  setChargerError("");
                }}
                type="button"
              >
                ×
              </button>
            </div>
          )}

          <div className="booking-grid">
            <form
              className="booking-form"
              id="reservation-form"
              onSubmit={submitReservation}
            >
              <div className="form-heading">
                <span className="form-step">01</span>
                <div>
                  <p className="eyebrow">NOWA REZERWACJA</p>
                  <h3>Znajdź swoje miejsce.</h3>
                </div>
              </div>

              <label className="field-label" htmlFor="charger">
                Ładowarka
              </label>
              <div className="select-wrap">
                <select
                  disabled={chargersLoading || chargers.length === 0}
                  id="charger"
                  onChange={(event) => setSelectedCharger(event.target.value)}
                  required
                  value={selectedCharger}
                >
                  <option value="">
                    {chargersLoading ? "Ładowanie listy…" : "Wybierz ładowarkę"}
                  </option>
                  {chargers.map((charger) => (
                    <option key={charger.id} value={charger.id}>
                      {charger.name} · {charger.location}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true">⌄</span>
              </div>

              <div className="form-row">
                <div>
                  <label className="field-label" htmlFor="start-time">
                    Data i godzina
                  </label>
                  <input
                    id="start-time"
                    min={toLocalInputValue(new Date())}
                    onChange={(event) => setStartTime(event.target.value)}
                    required
                    type="datetime-local"
                    value={startTime}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="duration">
                    Czas ładowania
                  </label>
                  <div className="select-wrap">
                    <select
                      id="duration"
                      onChange={(event) =>
                        setReservationHours(Number(event.target.value))
                      }
                      value={reservationHours}
                    >
                      {[1, 2, 3, 4, 5, 6].map((hours) => (
                        <option key={hours} value={hours}>
                          {hours} {hours === 1 ? "godzina" : "godziny"}
                        </option>
                      ))}
                    </select>
                    <span aria-hidden="true">⌄</span>
                  </div>
                </div>
              </div>

              <div className="form-duration-note">
                <span aria-hidden="true">◷</span>
                Rezerwacja potrwa {reservationHours}{" "}
                {reservationHours === 1 ? "godzinę" : "godziny"} — do{" "}
                {startTime
                  ? formatTime(
                      new Date(
                        new Date(startTime).getTime() +
                          reservationHours * 60 * 60 * 1000,
                      ),
                    )
                  : "—"}
              </div>
              <button
                className="button button-dark button-full"
                disabled={
                  submitting ||
                  chargersLoading ||
                  chargers.length === 0 ||
                  !selectedCharger
                }
                type="submit"
              >
                {submitting ? (
                  <>
                    <Spinner light /> Zapisuję rezerwację…
                  </>
                ) : (
                  <>
                    Potwierdź rezerwację <span aria-hidden="true">↗</span>
                  </>
                )}
              </button>
              <p className="form-footnote">
                Terminy są zapisywane bezpiecznie w bazie i możesz je anulować
                w dowolnym momencie.
              </p>
            </form>

            <div className="reservation-list-card">
              <div className="list-heading">
                <div>
                  <p className="eyebrow">TWOJE TERMINY</p>
                  <h3>Rezerwacje</h3>
                </div>
                <span className="reservation-count">
                  {reservationsLoading ? "…" : reservations.length}
                </span>
              </div>
              {reservationsLoading ? (
                <div className="list-loading">
                  <Spinner />
                  Pobieranie rezerwacji…
                </div>
              ) : reservations.length === 0 ? (
                <div className="reservation-empty">
                  <span aria-hidden="true">⌁</span>
                  <strong>Jeszcze bez postojów</strong>
                  <p>Twoje zapisane ładowania pojawią się właśnie tutaj.</p>
                </div>
              ) : (
                <div className="reservation-list">
                  {reservations.map((reservation) => (
                    <article
                      className="reservation-item"
                      key={reservation.id}
                    >
                      <div className="reservation-date-block">
                        <span>
                          {new Intl.DateTimeFormat("pl-PL", {
                            day: "2-digit",
                            month: "short",
                            timeZone: LOCAL_TIME_ZONE,
                          }).format(new Date(reservation.startTime))}
                        </span>
                        <strong>{formatTime(reservation.startTime)}</strong>
                      </div>
                      <div className="reservation-details">
                        <strong>{reservation.charger.name}</strong>
                        <span>{reservation.charger.location}</span>
                        <small>
                          {formatTime(reservation.startTime)}–{formatTime(reservation.endTime)}
                        </small>
                      </div>
                      <button
                        aria-label={`Anuluj rezerwację: ${reservation.charger.name}, ${formatDateTime(reservation.startTime)}`}
                        className="cancel-button"
                        disabled={cancellingId === reservation.id}
                        onClick={() => void cancelReservation(reservation.id)}
                        type="button"
                      >
                        {cancellingId === reservation.id ? (
                          <Spinner />
                        ) : (
                          "Anuluj"
                        )}
                      </button>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </div>

          <ReservationSchedule
            chargers={chargers}
            reservations={reservations}
          />
        </section>}
      </main>

      {activeView === "start" && (
        <section className="closing-note" aria-label="Nasze motto">
          <span aria-hidden="true">✳</span>
          <p>
            Drobna zmiana godziny.{" "}
            <strong>Duża zmiana dla planety.</strong>
          </p>
        </section>
      )}

      <footer className={`site-footer ${activeView === "start" ? "site-footer-start" : ""}`}>
        <a className="brand brand-footer" href="#start">
          <LogoMark />
          <span>
            <strong>zielona trasa</strong>
            <small>ładuj świadomie</small>
          </span>
        </a>
        <span>Dane miksu energetycznego: Carbon Intensity API</span>
        <span>Wszystkie godziny: {LOCAL_TIME_ZONE}</span>
      </footer>
    </div>
  );
}

export default App;
