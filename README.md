# api

A small task service. Tasks are stored in Postgres (`DATABASE_URL`). `GET /tasks` is cached in Redis (`REDIS_URL`) for 30 seconds; the cache is invalidated on every POST and PATCH. If Postgres is unreachable, `GET /tasks` serves the last cached list.

A task: `{ "id": 1, "title": "...", "status": "todo|in_progress|done", "created": "timestamp" }`.

Until the databases are connected, data routes and `/health` return 503.

## Endpoints

### GET /
Returns service description and endpoint list.

    curl http://localhost:3000/

### GET /health
Returns `200 {"ok":true}` when ready, otherwise `503`.

    curl http://localhost:3000/health

### GET /tasks
Returns an array of tasks.

    curl http://localhost:3000/tasks

### POST /tasks
Body: `{"title": "string"}`. Creates a task with status `todo`. Returns 201 with the task; 400 on bad input.

    curl -X POST http://localhost:3000/tasks -H 'Content-Type: application/json' -d '{"title":"Write docs"}'

### PATCH /tasks/{id}
Body: `{"status": "todo|in_progress|done"}`. Returns the updated task; 400 for unknown status, 404 if the task is missing.

    curl -X PATCH http://localhost:3000/tasks/1 -H 'Content-Type: application/json' -d '{"status":"done"}'

## Running

    DATABASE_URL=postgres://... REDIS_URL=redis://... npm start
