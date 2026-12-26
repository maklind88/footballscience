package xyz.footballscience.player;

import java.time.*;
import java.util.*;

class NightTest {
    static final ZonedDateTime now = ZonedDateTime.parse("2026-03-08T11:00-04:00[America/New_York]");
    static final Night n = new Night("2026-03-08", now);
    static Night.Span span(int a, int b) {
        return new Night.Span(n.midnight.plusSeconds(a * 60L), n.midnight.plusSeconds(b * 60L));
    }
    public static void main(String[] args) {
        try { new Night("2026-03-07", now); throw new AssertionError(); } catch (IllegalArgumentException expected) {}
        assert n.start.equals(Instant.parse("2026-03-07T17:00:00Z"));
        assert n.minutes(List.of()) == 0;
        assert n.minutes(List.of(span(0,60))) == 0;
        assert n.minutes(List.of(span(-300,-120))) == 0;
        assert n.minutes(List.of(span(-120,120),span(260,400))) == 0;
        assert n.minutes(List.of(span(-120,700))) == 0;
        assert n.minutes(List.of(span(0,200),span(-120,100),span(210,300),span(0,200))) == 410;
    }
}
