use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Timelike, Utc};
use jiff::tz::TimeZone;

use super::model::{HabitLogState, HabitRow, QuietHours};

pub const MAX_ATTEMPTS: i64 = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HabitOccurrence {
    pub local_date: String,
    pub local_time: String,
    pub scheduled_for: DateTime<Utc>,
}

pub fn parse_instant(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value.trim())
        .ok()
        .map(|instant| instant.with_timezone(&Utc))
}

pub fn format_instant(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn is_valid_time(value: &str) -> bool {
    parse_time(value).is_some()
}

pub fn parse_time(value: &str) -> Option<(u8, u8)> {
    let bytes = value.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return None;
    }
    if !bytes[..2].iter().all(u8::is_ascii_digit) || !bytes[3..].iter().all(u8::is_ascii_digit) {
        return None;
    }
    let hour = value[0..2].parse::<u8>().ok()?;
    let minute = value[3..5].parse::<u8>().ok()?;
    (hour <= 23 && minute <= 59).then_some((hour, minute))
}

pub fn parse_date(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes[..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..10].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    let year = value[0..4].parse::<i32>().ok()?;
    let month = value[5..7].parse::<u32>().ok()?;
    let day = value[8..10].parse::<u32>().ok()?;
    NaiveDate::from_ymd_opt(year, month, day)
}

pub fn format_date(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

pub fn iso_weekday(date: NaiveDate) -> i16 {
    date.weekday().number_from_monday() as i16
}

pub fn time_zone_for(name: &str) -> TimeZone {
    TimeZone::get(name.trim()).unwrap_or(TimeZone::UTC)
}

/// Converts an IANA local wall-clock date/time into a UTC instant. Uses Temporal-compatible
/// disambiguation: nonexistent gap times move forward, repeated fold times use the earlier one.
pub fn local_to_utc(time_zone: &str, date: &str, time: &str) -> Option<DateTime<Utc>> {
    let date = parse_date(date)?;
    let (hour, minute) = parse_time(time)?;
    let time_zone = time_zone_for(time_zone);
    let civil = jiff::civil::date(date.year() as i16, date.month() as i8, date.day() as i8).at(
        hour as i8,
        minute as i8,
        0,
        0,
    );
    let zoned = time_zone.to_zoned(civil).ok()?;
    DateTime::from_timestamp(zoned.timestamp().as_second(), 0)
}

/// Local calendar date and HH:MM wall-clock time for an instant in the given IANA zone.
pub fn local_parts(now: DateTime<Utc>, time_zone: &str) -> Option<(String, String)> {
    let timestamp = jiff::Timestamp::from_second(now.timestamp()).ok()?;
    let zoned = timestamp.to_zoned(time_zone_for(time_zone));
    let date = zoned.date();
    let time = zoned.time();
    Some((
        format!("{:04}-{:02}-{:02}", date.year(), date.month(), date.day()),
        format!("{:02}:{:02}", time.hour(), time.minute()),
    ))
}

pub fn habit_scheduled_on(habit: &HabitRow, date: NaiveDate) -> bool {
    if let Some(start) = parse_date(&habit.start_date)
        && date < start
    {
        return false;
    }
    if let Some(duration) = habit.duration_days {
        let start = parse_date(&habit.start_date).unwrap_or(date);
        if let Some(end) = start.checked_add_signed(Duration::days(duration.max(1) - 1))
            && date > end
        {
            return false;
        }
    }
    if habit.schedule_type == "daily" {
        return true;
    }
    let weekday = iso_weekday(date);
    let fallback: &[i16] = if habit.schedule_type == "weekdays" {
        &[1, 2, 3, 4, 5]
    } else {
        &[1, 2, 3, 4, 5, 6, 7]
    };
    match habit.weekdays.as_deref() {
        Some(days) if !days.is_empty() => days.contains(&weekday),
        _ => fallback.contains(&weekday),
    }
}

/// Occurrences scheduled for the habit's local today plus the next `days` local dates.
pub fn habit_occurrences(habit: &HabitRow, now: DateTime<Utc>, days: i64) -> Vec<HabitOccurrence> {
    let Some(time) = habit
        .reminder_time
        .as_deref()
        .filter(|value| is_valid_time(value))
        .map(str::to_string)
    else {
        return Vec::new();
    };
    let Some((local_today, _)) = local_parts(now, &habit.time_zone) else {
        return Vec::new();
    };
    let Some(today) = parse_date(&local_today) else {
        return Vec::new();
    };
    let mut occurrences = Vec::new();
    for offset in 0..=days {
        let Some(date) = today.checked_add_signed(Duration::days(offset)) else {
            continue;
        };
        if !habit_scheduled_on(habit, date) {
            continue;
        }
        let date_string = format_date(date);
        if let Some(scheduled_for) = local_to_utc(&habit.time_zone, &date_string, &time) {
            occurrences.push(HabitOccurrence {
                local_date: date_string,
                local_time: time.clone(),
                scheduled_for,
            });
        }
    }
    occurrences
}

pub fn habit_body(habit: &HabitRow) -> String {
    if habit.goal_type == "quantity" && habit.target_quantity > 1 {
        format!("{}：今天的目标是 {} 次", habit.title, habit.target_quantity)
    } else {
        format!("{}：今天记得打卡", habit.title)
    }
}

pub fn habit_log_blocks(target_quantity: i64, log: Option<&HabitLogState>) -> bool {
    match log {
        Some(entry) if entry.status == "skipped" => true,
        Some(entry) if entry.status == "done" => entry.quantity >= target_quantity.max(1),
        _ => false,
    }
}

pub fn local_minutes(now: DateTime<Utc>) -> u32 {
    let local = now.with_timezone(&Local);
    local.hour() * 60 + local.minute()
}

pub fn within_quiet_hours_minutes(now_minutes: u32, quiet: &QuietHours) -> bool {
    if !quiet.enabled {
        return false;
    }
    let (Some((start_hour, start_minute)), Some((end_hour, end_minute))) =
        (parse_time(&quiet.start), parse_time(&quiet.end))
    else {
        return false;
    };
    let start = u32::from(start_hour) * 60 + u32::from(start_minute);
    let end = u32::from(end_hour) * 60 + u32::from(end_minute);
    if start == end {
        return false;
    }
    if start < end {
        now_minutes >= start && now_minutes < end
    } else {
        now_minutes >= start || now_minutes < end
    }
}

/// When `now` falls inside quiet hours, returns the instant the quiet window ends.
pub fn quiet_defer_until(now: DateTime<Utc>, quiet: &QuietHours) -> Option<DateTime<Utc>> {
    if !quiet.enabled {
        return None;
    }
    let now_minutes = local_minutes(now);
    if !within_quiet_hours_minutes(now_minutes, quiet) {
        return None;
    }
    let (start_hour, start_minute) = parse_time(&quiet.start)?;
    let (end_hour, end_minute) = parse_time(&quiet.end)?;
    let start = u32::from(start_hour) * 60 + u32::from(start_minute);
    let end = u32::from(end_hour) * 60 + u32::from(end_minute);
    let delta = if start < end {
        end - now_minutes
    } else if now_minutes >= start {
        24 * 60 - now_minutes + end
    } else {
        end - now_minutes
    };
    Some(now + Duration::minutes(i64::from(delta.max(1))))
}

pub fn retry_backoff_seconds(attempts: i64) -> i64 {
    match attempts {
        0 | 1 => 30,
        2 => 120,
        _ => 600,
    }
}

#[cfg(test)]
mod tests {
    use serde::Deserialize;

    use super::*;

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct TimeZoneCase {
        name: String,
        time_zone: String,
        now_utc: String,
        expected_local_date: String,
        expected_local_time: String,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct LocalToUtcCase {
        name: String,
        time_zone: String,
        local_date: String,
        local_time: String,
        expected_utc: String,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ScheduleCase {
        name: String,
        schedule_type: String,
        weekdays: Option<Vec<i16>>,
        start_date: String,
        duration_days: Option<i64>,
        date: String,
        expected: bool,
    }

    #[derive(Debug, Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Fixture {
        time_zone_cases: Vec<TimeZoneCase>,
        local_to_utc_cases: Vec<LocalToUtcCase>,
        schedule_cases: Vec<ScheduleCase>,
    }

    fn fixture() -> Fixture {
        serde_json::from_str(include_str!("../../../fixtures/habit-time-cases.json"))
            .expect("valid habit time fixture")
    }

    fn habit_row(
        schedule_type: &str,
        weekdays: Option<Vec<i16>>,
        start: &str,
        duration: Option<i64>,
    ) -> HabitRow {
        HabitRow {
            id: "habit".into(),
            title: "Read".into(),
            schedule_type: schedule_type.into(),
            weekdays,
            target_quantity: 1,
            time_zone: "UTC".into(),
            paused_at: None,
            deleted_at: None,
            goal_type: "once".into(),
            start_date: start.into(),
            duration_days: duration,
            reminder_time: Some("20:00".into()),
        }
    }

    #[test]
    fn fixture_time_zone_partitions_match() {
        for case in fixture().time_zone_cases {
            let now = parse_instant(&case.now_utc).unwrap();
            let (date, time) = local_parts(now, &case.time_zone)
                .unwrap_or_else(|| panic!("{}: local parts", case.name));
            assert_eq!(date, case.expected_local_date, "{}: date", case.name);
            assert_eq!(time, case.expected_local_time, "{}: time", case.name);
        }
    }

    #[test]
    fn fixture_local_to_utc_matches_dst_policy() {
        for case in fixture().local_to_utc_cases {
            let actual = local_to_utc(&case.time_zone, &case.local_date, &case.local_time)
                .unwrap_or_else(|| panic!("{}: conversion", case.name));
            let expected = parse_instant(&case.expected_utc).unwrap();
            assert_eq!(actual, expected, "{}", case.name);
        }
    }

    #[test]
    fn fixture_schedule_rules_match() {
        for case in fixture().schedule_cases {
            let habit = habit_row(
                &case.schedule_type,
                case.weekdays.clone(),
                &case.start_date,
                case.duration_days,
            );
            let date = parse_date(&case.date).unwrap();
            assert_eq!(
                habit_scheduled_on(&habit, date),
                case.expected,
                "{}",
                case.name
            );
        }
    }

    #[test]
    fn quiet_hours_handles_cross_midnight_windows() {
        let quiet = QuietHours {
            enabled: true,
            start: "22:00".into(),
            end: "07:00".into(),
            mode: "delay".into(),
        };
        assert!(within_quiet_hours_minutes(23 * 60, &quiet));
        assert!(within_quiet_hours_minutes(6 * 60 + 59, &quiet));
        assert!(!within_quiet_hours_minutes(7 * 60, &quiet));
        assert!(!within_quiet_hours_minutes(12 * 60, &quiet));
        assert!(within_quiet_hours_minutes(22 * 60, &quiet));
    }

    #[test]
    fn quiet_hours_deferral_is_strictly_in_the_future() {
        let now = Utc::now();
        let local = now.with_timezone(&Local);
        let current = local.hour() * 60 + local.minute();
        let start = (current + 24 * 60 - 1) % (24 * 60);
        let end = (current + 1) % (24 * 60);
        let quiet = QuietHours {
            enabled: true,
            start: format!("{:02}:{:02}", start / 60, start % 60),
            end: format!("{:02}:{:02}", end / 60, end % 60),
            mode: "delay".into(),
        };
        let until = quiet_defer_until(now, &quiet).expect("inside quiet hours");
        assert!(until > now);
    }

    #[test]
    fn habit_messages_match_existing_copy() {
        let mut habit = habit_row("daily", None, "2026-01-01", None);
        habit.goal_type = "quantity".into();
        habit.target_quantity = 8;
        habit.title = "喝水".into();
        assert_eq!(habit_body(&habit), "喝水：今天的目标是 8 次");
        habit.goal_type = "once".into();
        habit.target_quantity = 1;
        assert_eq!(habit_body(&habit), "喝水：今天记得打卡");
    }
}
