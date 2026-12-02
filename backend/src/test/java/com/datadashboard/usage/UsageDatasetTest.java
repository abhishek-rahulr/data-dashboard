package com.datadashboard.usage;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.json.JsonMapper;

class UsageDatasetTest {
    @Test
    void removesDuplicatesAndExcludesConflictingRecordsAfterNormalizingServiceNames() {
        UsageDataset dataset = load("""
                [
                  {"date":"2026-10-12","service":"payments","region":"ap-south-1","requests":100,"errors":4},
                  {"date":"2026-10-12","service":"payments","region":"ap-south-1","requests":100,"errors":4},
                  {"date":"2026-10-13","service":"payments","region":"ap-south-1","requests":80,"errors":2},
                  {"date":"2026-10-13","service":"Payments","region":"ap-south-1","requests":900,"errors":5}
                ]
                """);

        UsageDataset.Response response = dataset.usage(null, null, null);

        assertThat(response.services()).containsExactly("payments");
        assertThat(response.rows()).hasSize(1);
        assertThat(response.totals().requests()).isEqualTo(100);
        assertThat(response.serviceSummaries()).singleElement().satisfies(summary -> {
            assertThat(summary.reportedDays()).isEqualTo(1);
            assertThat(summary.expectedDays()).isEqualTo(2);
        });
        assertThat(response.dataNotices()).extracting(UsageDataset.Notice::code)
                .contains("duplicate", "conflicting_records");
    }

    @Test
    void filtersByServiceAndDividesTotalErrorsByTotalRequests() {
        UsageDataset dataset = load("""
                [
                  {"date":"2026-10-12","service":"search","region":"us-east-1","requests":10,"errors":5},
                  {"date":"2026-10-12","service":"search","region":"us-west-2","requests":90,"errors":0},
                  {"date":"2026-10-12","service":"auth","region":"us-east-1","requests":70,"errors":7}
                ]
                """);

        UsageDataset.Response response = dataset.usage(" Search ", null, null);

        assertThat(response.services()).containsExactly("auth", "search");
        assertThat(response.selectedService()).isEqualTo("search");
        assertThat(response.totals()).isEqualTo(new UsageDataset.Metrics(100, 5, 0.05));
        assertThat(response.rows()).extracting(UsageDataset.Row::service).containsOnly("search");
        assertThat(response.serviceSummaries()).singleElement()
                .satisfies(summary -> assertThat(summary.reportedDays()).isEqualTo(1));
    }

    @Test
    void narrowsMetricsAndLatencyToAnInclusiveDateRange() {
        UsageDataset dataset = load("""
                [
                  {"date":"2026-10-12","service":"search","region":"eu-west-1","requests":10,"errors":1,"p95_ms":900},
                  {"date":"2026-10-13","service":"search","region":"us-east-1","requests":20,"errors":2,"p95_ms":180},
                  {"date":"2026-10-13","service":"search","region":"us-west-2","requests":40,"errors":4,"p95_ms":null}
                ]
                """);
        LocalDate day = LocalDate.parse("2026-10-13");

        UsageDataset.Response response = dataset.usage("search", day, day);

        assertThat(response.from()).isEqualTo(day);
        assertThat(response.to()).isEqualTo(day);
        assertThat(response.datasetFrom()).isEqualTo(day.minusDays(1));
        assertThat(response.rows()).hasSize(2);
        assertThat(response.totals()).isEqualTo(new UsageDataset.Metrics(60, 6, 0.1));
        assertThat(response.serviceSummaries()).singleElement().satisfies(summary -> {
            assertThat(summary.regions()).containsExactly("us-east-1", "us-west-2");
            assertThat(summary.peakP95Ms()).isEqualTo(180);
            assertThat(summary.expectedDays()).isEqualTo(1);
        });
        assertThatThrownBy(() -> dataset.usage(null, day, day.minusDays(1)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    private static UsageDataset load(String json) {
        return UsageDataset.load(JsonMapper.builder().build(),
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)));
    }
}
