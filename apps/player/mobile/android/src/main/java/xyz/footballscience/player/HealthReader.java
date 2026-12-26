package xyz.footballscience.player;

import android.health.connect.*;
import android.health.connect.datatypes.*;
import android.os.OutcomeReceiver;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.function.IntConsumer;
import static android.health.connect.datatypes.SleepSessionRecord.StageType.*;

final class HealthReader {
    static final String READ = "android.permission.health.READ_SLEEP";

    static void read(HealthConnectManager manager, Night night, Executor main, IntConsumer done) {
        var range = new TimeInstantRangeFilter.Builder().setStartTime(night.start).setEndTime(night.end).build();
        var origin = new DataOrigin.Builder().setPackageName(Night.OURA).build();
        var request = new ReadRecordsRequestUsingFilters.Builder<>(SleepSessionRecord.class)
            .addDataOrigins(origin).setTimeRangeFilter(range).setPageSize(100).build();
        manager.readRecords(request, main, new OutcomeReceiver<ReadRecordsResponse<SleepSessionRecord>, HealthConnectException>() {
            @Override public void onError(HealthConnectException error) { done.accept(0); }
            @Override public void onResult(ReadRecordsResponse<SleepSessionRecord> records) {
                if (records.getNextPageToken() != -1) { done.accept(0); return; }
                var spans = new ArrayList<Night.Span>();
                for (SleepSessionRecord record : records.getRecords()) {
                    Metadata meta = record.getMetadata();
                    if (!Night.OURA.equals(meta.getDataOrigin().getPackageName()) ||
                        meta.getRecordingMethod() == Metadata.RECORDING_METHOD_MANUAL_ENTRY) continue;
                    // An unstaged session may include awake time. Never infer sleep from time in bed.
                    if (record.getStages().isEmpty() && record.getEndTime().isAfter(night.midnight)) {
                        done.accept(0);
                        return;
                    }
                    for (var stage : record.getStages()) {
                        switch (stage.getType()) {
                            case STAGE_TYPE_SLEEPING, STAGE_TYPE_SLEEPING_LIGHT,
                                 STAGE_TYPE_SLEEPING_DEEP, STAGE_TYPE_SLEEPING_REM ->
                                spans.add(new Night.Span(stage.getStartTime(), stage.getEndTime()));
                        }
                    }
                }
                done.accept(night.minutes(spans));
            }
        });
    }
}
