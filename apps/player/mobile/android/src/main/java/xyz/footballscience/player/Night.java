package xyz.footballscience.player;

import java.time.*;
import java.util.*;

final class Night {
    static final String OURA = "com.ouraring.oura";
    final Instant start, midnight, end;
    record Span(Instant start, Instant end) {}

    Night(String day, ZonedDateTime now) {
        LocalDate morning = now.toLocalDate();
        if (!morning.toString().equals(day)) throw new IllegalArgumentException();
        midnight = morning.atStartOfDay(now.getZone()).toInstant();
        start = morning.minusDays(1).atTime(12, 0).atZone(now.getZone()).toInstant();
        Instant noon = morning.atTime(12, 0).atZone(now.getZone()).toInstant();
        end = now.toInstant().isBefore(noon) ? now.toInstant() : noon;
    }

    // Same conservative eligibility rule as iOS. No time in bed or gaps.
    int minutes(List<Span> samples) {
        var ordered = new ArrayList<>(samples);
        ordered.sort(Comparator.comparing(Span::start));
        long duration = 0;
        Instant last = null;
        int result = 0;
        for (Span span : ordered) {
            if (span.start.isBefore(start) || span.end.isAfter(end) || !span.start.isBefore(span.end)) return 0;
            if (last != null && span.start.isAfter(last.plusSeconds(5400))) {
                if (last.isAfter(midnight) && duration >= 7200000) {
                    if (result > 0) return 0;
                    result = Math.round(duration / 60000f);
                }
                duration = 0;
            }
            Instant from = last == null || last.isBefore(span.start) ? span.start : last;
            if (span.end.isAfter(from)) {
                duration += Duration.between(from, span.end).toMillis();
                last = span.end;
            }
        }
        if (last != null && last.isAfter(midnight) && duration >= 7200000)
            return result > 0 ? 0 : Math.round(duration / 60000f);
        return result;
    }
}
