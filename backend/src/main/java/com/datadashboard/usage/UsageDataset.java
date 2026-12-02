package com.datadashboard.usage;

import java.io.InputStream;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

final class UsageDataset {
    private final LocalDate from;
    private final LocalDate to;
    private final List<String> services;
    private final List<Row> rows;
    private final List<Notice> notices;

    private UsageDataset(LocalDate from, LocalDate to, List<String> services, List<Row> rows, List<Notice> notices) {
        this.from = from;
        this.to = to;
        this.services = services;
        this.rows = rows;
        this.notices = notices;
    }

    static UsageDataset load(JsonMapper mapper, InputStream input) {
        JsonNode document = mapper.reader()
                .with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS, DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS)
                .readTree(input);
        if (!document.isArray() || document.isEmpty()) {
            throw new IllegalArgumentException("Expected a non-empty JSON array of service usage records");
        }

        Map<Key, Set<Row>> groups = new HashMap<>();
        List<Notice> notices = new ArrayList<>();
        TreeSet<LocalDate> dates = new TreeSet<>();
        TreeSet<String> services = new TreeSet<>();
        int rowNumber = 0;
        for (JsonNode node : document) {
            rowNumber++;
            Row row;
            try {
                row = parseRow(node);
            } catch (IllegalArgumentException | DateTimeParseException exception) {
                throw new IllegalArgumentException("Invalid usage record at row " + rowNumber + ": "
                        + exception.getMessage(), exception);
            }
            dates.add(row.date());
            services.add(row.service());
            Key key = new Key(row.date(), row.service(), row.region());
            if (!groups.computeIfAbsent(key, ignored -> new HashSet<>()).add(row)) {
                notices.add(new Notice("duplicate", key.date(), key.service(), key.region()));
            }
        }

        List<Row> rows = new ArrayList<>();
        for (var entry : groups.entrySet()) {
            Key key = entry.getKey();
            if (entry.getValue().size() > 1) {
                notices.add(new Notice("conflicting_records", key.date(), key.service(), key.region()));
                continue;
            }
            Row row = entry.getValue().iterator().next();
            if (row.p95Ms() == null) {
                notices.add(new Notice("missing_latency", key.date(), key.service(), key.region()));
            }
            if (row.costUsd() != null && row.costUsd().signum() < 0) {
                notices.add(new Notice("negative_cost", key.date(), key.service(), key.region()));
            }
            rows.add(row);
        }

        rows.sort(Comparator.comparing(Row::date).thenComparing(Row::service).thenComparing(Row::region));
        notices.sort(Comparator.comparing(Notice::date).thenComparing(Notice::service)
                .thenComparing(Notice::region).thenComparing(Notice::code));
        return new UsageDataset(dates.first(), dates.last(), List.copyOf(services), List.copyOf(rows),
                List.copyOf(notices));
    }

    Response usage(String service, LocalDate requestedFrom, LocalDate requestedTo) {
        LocalDate start = requestedFrom == null ? from : requestedFrom;
        LocalDate end = requestedTo == null ? to : requestedTo;
        if (start.isBefore(from) || end.isAfter(to) || start.isAfter(end)) {
            throw new IllegalArgumentException("Choose an ordered date range within " + from + " and " + to);
        }
        String selected = service == null || service.isBlank() ? null : normalizeService(service);
        if (selected != null && !services.contains(selected)) {
            throw new IllegalArgumentException("Unknown service: " + selected);
        }
        List<Row> matchingRows = rows.stream()
                .filter(row -> selected == null || selected.equals(row.service()))
                .filter(row -> isInRange(row.date(), start, end))
                .toList();
        List<Notice> matchingNotices = notices.stream()
                .filter(notice -> selected == null || selected.equals(notice.service()))
                .filter(notice -> isInRange(notice.date(), start, end))
                .toList();
        long expectedDays = ChronoUnit.DAYS.between(start, end) + 1;
        List<ServiceSummary> summaries = services.stream()
                .filter(name -> selected == null || selected.equals(name))
                .map(name -> {
                    List<Row> serviceRows = matchingRows.stream().filter(row -> name.equals(row.service())).toList();
                    long reportedDays = serviceRows.stream().map(Row::date).distinct().count();
                    List<String> regions = serviceRows.stream().map(Row::region).distinct().sorted().toList();
                    Long peakP95Ms = serviceRows.stream().map(Row::p95Ms).filter(Objects::nonNull)
                            .max(Comparator.naturalOrder()).orElse(null);
                    return new ServiceSummary(name, Metrics.from(serviceRows), reportedDays, expectedDays,
                            regions, peakP95Ms);
                })
                .toList();
        return new Response(start, end, from, to, selected, services, Metrics.from(matchingRows), summaries, matchingRows,
                matchingNotices);
    }

    private static boolean isInRange(LocalDate date, LocalDate start, LocalDate end) {
        return !date.isBefore(start) && !date.isAfter(end);
    }

    private static Row parseRow(JsonNode node) {
        if (!node.isObject()) {
            throw new IllegalArgumentException("expected a JSON object");
        }
        LocalDate date = LocalDate.parse(requiredText(node, "date"));
        String service = normalizeService(requiredText(node, "service"));
        String region = requiredText(node, "region");
        long requests = requiredCount(node, "requests");
        long errors = requiredCount(node, "errors");
        if (errors > requests) {
            throw new IllegalArgumentException("errors cannot exceed requests");
        }
        JsonNode latency = node.path("p95_ms");
        JsonNode cost = node.path("cost_usd");
        Long p95Ms = latency.isNull() || latency.isMissingNode() ? null : requiredCount(node, "p95_ms");
        if (!cost.isNumber() && !cost.isNull() && !cost.isMissingNode()) {
            throw new IllegalArgumentException("cost_usd must be a number or null");
        }
        BigDecimal costUsd = cost.isNumber() ? cost.decimalValue().stripTrailingZeros() : null;
        return new Row(date, service, region, requests, errors, p95Ms, costUsd);
    }

    private static String requiredText(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isString() || value.stringValue().isBlank()) {
            throw new IllegalArgumentException(field + " must be a non-empty string");
        }
        return value.stringValue().strip();
    }

    private static long requiredCount(JsonNode node, String field) {
        JsonNode value = node.path(field);
        if (!value.isIntegralNumber() || !value.canConvertToLong() || value.longValue() < 0) {
            throw new IllegalArgumentException(field + " must be a non-negative integer");
        }
        return value.longValue();
    }

    private static String normalizeService(String service) {
        return service.strip().toLowerCase(Locale.ROOT);
    }

    private record Key(LocalDate date, String service, String region) {}
    record Row(LocalDate date, String service, String region, long requests, long errors, Long p95Ms,
               BigDecimal costUsd) {}
    record Notice(String code, LocalDate date, String service, String region) {}
    record ServiceSummary(String service, Metrics metrics, long reportedDays, long expectedDays,
                          List<String> regions, Long peakP95Ms) {}
    record Response(LocalDate from, LocalDate to, LocalDate datasetFrom, LocalDate datasetTo,
                    String selectedService, List<String> services, Metrics totals,
                    List<ServiceSummary> serviceSummaries, List<Row> rows, List<Notice> dataNotices) {}

    record Metrics(long requests, long errors, Double errorRate) {
        static Metrics from(List<Row> rows) {
            long requests = 0;
            long errors = 0;
            for (Row row : rows) {
                requests = Math.addExact(requests, row.requests());
                errors = Math.addExact(errors, row.errors());
            }
            return new Metrics(requests, errors, requests == 0 ? null : (double) errors / requests);
        }
    }
}
