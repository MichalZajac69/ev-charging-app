# EV Charging

Monorepo for an electric-vehicle charging application:

- `backend/` — Node.js, TypeScript, Express, Prisma, PostgreSQL
- `frontend/` — React, TypeScript, Vite, Tailwind CSS

## Database setup

1. Create a PostgreSQL database in Neon and copy its connection string.
2. Create `backend/.env` (copy `backend/.env.example`) and paste the URL as the value of `DATABASE_URL`:

   ```env
   DATABASE_URL="postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require"
   ```

   **Paste the Neon URL in `backend/.env`, not in the frontend.** This file is ignored by Git. Keep the URL private.
3. From `backend/`, install dependencies and create the database tables:

   ```sh
   npm install
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

   The seed inserts four example chargers and can be run again safely.

   Carbon Intensity endpoints:

   - `GET http://localhost:3000/api/energy-mix` — UTC daily averages for today and the next two days.
   - `GET http://localhost:3000/api/best-charging-window?hours=3` — cleanest forecast window for 1–6 hours across the next two UTC days.

   Incomplete forecasts include coverage counts; an unavailable upstream API or a forecast with no complete window returns HTTP 503 rather than HTTP 500. Invalid charging durations return HTTP 400.
   The backend allows the Vite origin `http://localhost:5173` by default; set `FRONTEND_URL` in `backend/.env` to override it.

   Charger and reservation endpoints:

   - `GET http://localhost:3000/api/chargers` — chargers ordered by name.
   - `GET http://localhost:3000/api/reservations` — reservations with charger details, ordered by start time.
   - `POST http://localhost:3000/api/reservations` — create a reservation by sending JSON with `chargerId`, an ISO-8601 `startTime` including timezone, and integer `hours` from 1 to 6. Example: `{"chargerId":"<charger-id>","startTime":"2030-05-10T10:00:00.000Z","hours":2}`.
   - `DELETE http://localhost:3000/api/reservations/<reservation-id>` — cancel a reservation.

   PostgreSQL transaction-scoped advisory locks serialize reservation attempts for the same charger before checking for overlap. Conflicting bookings return HTTP 409; a missing charger or reservation returns HTTP 404. Reservation endpoint tests use an in-memory store and do not write to Neon.

## Frontend

From `frontend/`:

```sh
npm install
npm run dev
```

The Vite development server runs on the address printed in the terminal. The optional `VITE_API_URL` setting can be added to `frontend/.env` when configuring the frontend to call the backend.

## Project decisions

- The backend and frontend are separate applications with independent dependencies and build commands, while sharing one repository.
- PostgreSQL persists chargers and reservations. A reservation belongs to one charger and stores explicit start and end timestamps.
- The database connection string is read only by Prisma on the backend; secrets are never placed in frontend environment variables or committed.

## Tests

Backend tests cover energy aggregation and forecast gaps, plus reservation validation, conflict detection, per-charger availability, and cancellation. The reservation tests use an isolated in-memory store so running the suite never creates or deletes Neon data. Run them with `cd backend && npm test`. Frontend flow tests remain to be added as the frontend behavior is implemented.
