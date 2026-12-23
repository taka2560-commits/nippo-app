// 以前の入力画面には残業の欄が2か所あり、作業ごとの欄に入れた時間は月報（PDF・Excel）に出ていなかった。
// その時間が残っている日を探して、早出・残業の欄へ移すための処理。
import type { StoredReport } from "./storage";

const num = (v: unknown): number => {
    const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
    return isNaN(n) || n < 0 ? 0 : n;
};

// 時間の数値を、選択肢と同じ書き方にする（1 → "1.0"、0.5 → "0.5"、0 → "0"）
export const toHourValue = (n: number): string => (n <= 0 ? "0" : Number.isInteger(n) ? n.toFixed(1) : String(n));

export const rowOvertimeOf = (report: StoredReport): number =>
    (report.workEntries ?? []).reduce((sum, e) => sum + num(e.overtime), 0);

export interface RowOvertime {
    date: string;
    workSite: string;
    hours: number; // 作業ごとの欄に入っている時間（月報に出ていない）
    reported: number; // 早出・残業の欄に入っている時間（月報に出ている）
}

// 作業ごとの欄の時間が、早出・残業の欄に反映されていない日
export const findRowOvertime = (reports: StoredReport[]): RowOvertime[] =>
    reports
        .map((r) => ({
            date: r.reportDate,
            workSite: r.workSite,
            hours: rowOvertimeOf(r),
            reported: num(r.earlyStart) + num(r.overtimeHours),
        }))
        .filter((x) => x.hours > 0 && x.hours !== x.reported)
        .sort((a, b) => a.date.localeCompare(b.date));

// 残業（late）か早出（early）の欄に足す。ignore は月報に載せないと決めた場合。どれも作業ごとの欄は空にする
export const applyRowOvertime = (report: StoredReport, target: "late" | "early" | "ignore"): StoredReport => {
    const hours = rowOvertimeOf(report);
    return {
        ...report,
        overtimeHours: target === "late" ? toHourValue(num(report.overtimeHours) + hours) : report.overtimeHours,
        earlyStart: target === "early" ? toHourValue(num(report.earlyStart) + hours) : report.earlyStart,
        workEntries: (report.workEntries ?? []).map((e) => ({ ...e, overtime: 0 })),
    };
};
