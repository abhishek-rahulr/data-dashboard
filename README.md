# Data Dashboard

React dashboard backed by Spring Boot. Requires JDK 21 or newer and Node.js 20 or newer with npm. The first run downloads Maven and project dependencies.

## Run

```sh
./run.sh
```

Open `http://localhost:8080`. The script builds the React app and Spring Boot serves it alongside the API. To run backend tests, use `cd backend && ./mvnw test`.

The service filter and inclusive date range apply to the metrics, daily error-rate chart, and sortable service table. Switch to By date for an individual date, service, and region row with its 95th-percentile latency. The service summary shows the maximum available p95 reading in the selected range. The attention panel compares the last seven days in the dataset with the prior seven using request-weighted error rates. A service needs a reported record for each day and no conflicting records in those windows. The chart shows up to the last 30 calendar days.

The API is available at `/api/usage` and supports a query such as `/api/usage?service=search&from=2026-10-17&to=2026-10-23`. An unknown service or an invalid date range returns HTTP 400.

For frontend development, leave Spring Boot running on port 8080 and run `npm --prefix frontend run dev`. Vite proxies API requests to Spring Boot.

## Use another dataset

In the dashboard, select **Choose JSON file** and pick a file up to 5 MB. Every metric, table row, and filter then uses the selected file. Switching datasets resets the service and date filters. An invalid file leaves the current dataset in place. Use **Use default dataset** to return to the startup data.

The browser keeps the selected file for this page and sends it with each filter request. The server does not store it as an application dataset. Reloading the page restores the default dataset.

To configure a different default dataset at startup:

```sh
USAGE_DATA_FILE=./data/november.json ./run.sh
```

The JSON must be a non-empty array. Each row needs `date` (ISO calendar date), `service`, `region`, `requests`, and `errors`. Counts must be non-negative integers and errors cannot exceed requests. `p95_ms` and `cost_usd` are optional and may be null. The API derives service options and reporting dates from the active file.

## API response

`GET /api/usage` queries the default dataset. `POST /api/usage` accepts a multipart `file` field and applies the same optional query parameters to that file.

- `from` and `to` give the inclusive selected dates. `datasetFrom` and `datasetTo` give the full dataset bounds. `services` contains all dropdown options, even when the results are filtered.
- `totals` and `serviceSummaries` give requests, errors, and error rate. `errorRate` is a fraction and is null when there are no requests.
- `serviceSummaries` gives reported and expected days. A day with at least one retained regional record counts as reported.
- `rows` contains the cleaned daily region records. `dataNotices` lists dropped exact duplicates, excluded conflicting records, missing latency, and negative costs.

## Data decisions

Service names are trimmed and lowercased before grouping by date, service, and region. Exact duplicates count once. When records for a key disagree, the key is excluded from the totals. This applies to the two payments records on October 19. The missing gateway day on October 19 remains a gap in coverage. The two null latencies and the negative cost stay visible in the source rows and do not affect the request and error metrics.

With more time, I would ask for an upstream record ID and revision timestamp so corrections can be resolved reliably.
