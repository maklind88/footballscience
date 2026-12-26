import Foundation
import HealthKit

final class HealthReader {
    let store = HKHealthStore()
    let sleep = HKCategoryType(.sleepAnalysis)

    func authorize(_ done: @escaping (Bool) -> Void) {
        // Success means the sheet completed. HealthKit hides read denial.
        store.requestAuthorization(toShare: [], read: [sleep]) { success, _ in
            DispatchQueue.main.async { done(success) }
        }
    }

    func read(_ night: Night, done: @escaping (Int?) -> Void) {
        let predicate = HKQuery.predicateForSamples(withStart: night.start, end: night.end)
        let query = HKSampleQuery(sampleType: sleep, predicate: predicate, limit: 4096, sortDescriptors: nil) {
            _, results, error in
            let asleep: Set<Int> = [HKCategoryValueSleepAnalysis.asleepUnspecified, .asleepCore,
                                    .asleepDeep, .asleepREM].map(\.rawValue).reduce(into: []) { $0.insert($1) }
            var minutes: Int?
            if error == nil, let samples = results as? [HKCategorySample], samples.count < 4096 {
                let spans = samples.compactMap { sample -> DateInterval? in
                    guard sample.sourceRevision.source.bundleIdentifier == Night.oura,
                          sample.metadata?[HKMetadataKeyWasUserEntered] as? Bool != true,
                          asleep.contains(sample.value), sample.endDate > sample.startDate else { return nil }
                    return DateInterval(start: sample.startDate, end: sample.endDate)
                }
                minutes = night.minutes(spans)
            }
            let result = minutes
            DispatchQueue.main.async { done(result) }
        }
        store.execute(query)
    }
}
