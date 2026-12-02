package com.datadashboard.usage;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;

import tools.jackson.databind.json.JsonMapper;

@Configuration(proxyBeanMethods = false)
class UsageConfiguration {
    @Bean
    UsageDataset usageDataset(JsonMapper mapper, @Value("${USAGE_DATA_FILE:}") String file) throws IOException {
        boolean useBundledDataset = file.isBlank();
        String source = useBundledDataset ? "bundled service-usage.json" : file;
        try (InputStream input = useBundledDataset
                ? new ClassPathResource("data/service-usage.json").getInputStream()
                : Files.newInputStream(Path.of(file))) {
            return UsageDataset.load(mapper, input);
        } catch (IOException | RuntimeException exception) {
            throw new IllegalStateException("Cannot load usage data from " + source + ": "
                    + exception.getMessage(), exception);
        }
    }
}
