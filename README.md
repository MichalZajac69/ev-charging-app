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

No application behavior has been implemented yet, so test suites are not included in this initial scaffold. Add backend tests for reservation validation and overlapping bookings, and frontend tests for the energy and reservation flows as those features are implemented.
