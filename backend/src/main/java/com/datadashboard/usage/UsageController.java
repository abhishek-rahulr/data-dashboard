package com.datadashboard.usage;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDate;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.json.JsonMapper;

@RestController
class UsageController {
    private final UsageDataset dataset;
    private final JsonMapper mapper;

    UsageController(UsageDataset dataset, JsonMapper mapper) {
        this.dataset = dataset;
        this.mapper = mapper;
    }

    @GetMapping("/api/usage")
    UsageDataset.Response usage(
            @RequestParam(name = "service", required = false) String service,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        try {
            return dataset.usage(service, from, to);
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, exception.getMessage());
        }
    }

    @PostMapping(path = "/api/usage", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    UsageDataset.Response uploadedUsage(
            @RequestParam("file") MultipartFile file,
            @RequestParam(name = "service", required = false) String service,
            @RequestParam(name = "from", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(name = "to", required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        try (InputStream input = file.getInputStream()) {
            return UsageDataset.load(mapper, input).usage(service, from, to);
        } catch (JacksonException | IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid JSON file.", exception);
        } catch (IllegalArgumentException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, exception.getMessage(), exception);
        } catch (ArithmeticException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The total request count is too large.", exception);
        }
    }
}
