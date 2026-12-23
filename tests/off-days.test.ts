import { test, describe, beforeEach, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installBrowserGlobals } from "./helpers.ts";
import type { StoredReport } from "../src/lib/storage.ts";
import { getMissingWeekdays, weekWindow } from "../src/lib/dates.ts";
import { buildMonthlySheet } from "../src/lib/monthly-sheet.ts";

const localStorage = installBrowserGlobals();
const storage = await import("../src/lib/storage.ts");

const report = (date: string, extra: Partial<StoredReport> = {}): StoredReport => ({
    reportDate: date,
    workerNames: ["山田 太郎"],
    workSite: "事務所 - 図面",
    earlyStart: "0",
    overtimeHours: "0",
    workEntries: [{ location: "", content: "図面作成", manDays: 1, overtime: 0 }],
    materials: [],
    remarks: "",
    submittedAt: "2026-10-01T00:00:00.000Z",
    ...extra,
});

beforeEach(() => localStorage.clear());
afterEach(() => mock.timers.reset());

describe("休みの日", () => {
    test("休みにした平日は、未入力に数えない", () => {
        mock.timers.enable({ apis: ["Date"], now: new Date(2026, 9, 14, 9, 0) }); // 10/14（水）
        const from = "2026-10-01", to = "2026-10-31";
        const reports = ["2026-10-07", "2026-10-08"];
        assert.deepEqual(getMissingWeekdays(from, to, reports), ["2026-10-09", "2026-10-12", "2026-10-13"]);
        assert.deepEqual(getMissingWeekdays(from, to, reports, ["2026-10-12"]), ["2026-10-09", "2026-10-13"]);
    });

    test("まとめて休みにでき、やめることもできる。重複せず日付順", () => {
        storage.setOffDays(["2026-10-12", "2026-10-05"], true);
        storage.setOffDays(["2026-10-12"], true);
        assert.deepEqual(storage.getOffDays(), ["2026-10-05", "2026-10-12"]);
        storage.setOffDays(["2026-10-05"], false);
        assert.deepEqual(storage.getOffDays(), ["2026-10-12"]);
    });

    test("日報のある日は休みにならず、日報を入れると休みではなくなる", () => {
        storage.saveReport(report("2026-10-05"));
        storage.setOffDays(["2026-10-05", "2026-10-12"], true);
        assert.deepEqual(storage.getOffDays(), ["2026-10-12"]);
        storage.saveReport(report("2026-10-12"));
        assert.deepEqual(storage.getOffDays(), []);
        assert.equal(storage.getReports().length, 2);
    });

    test("壊れた保存内容は無視する", () => {
        assert.deepEqual(storage.parseOffDays("{"), []);
        assert.deepEqual(storage.parseOffDays('["2026-10-05", 3, "x", "2026-10-05"]'), ["2026-10-05"]);
    });

    test("元に戻す：日報と休みを、変える前の状態に戻す", () => {
        storage.saveReport(report("2026-10-05", { remarks: "前" }));
        storage.setOffDays(["2026-10-12"], true);
        const before = storage.snapshotDays(["2026-10-05", "2026-10-06", "2026-10-12"]);
        storage.saveReport(report("2026-10-05", { remarks: "後" }));
        storage.saveReport(report("2026-10-06"));
        storage.saveReport(report("2026-10-12"));
        storage.saveReport(report("2026-10-20")); // 関係のない日はそのまま
        storage.restoreDays(before);
        assert.deepEqual(storage.getReports().map((r) => r.reportDate).sort(), ["2026-10-05", "2026-10-20"]);
        assert.equal(storage.getReportByDate("2026-10-05")?.remarks, "前");
        assert.deepEqual(storage.getOffDays(), ["2026-10-12"]);
    });
});

describe("休みの日のバックアップ", () => {
    test("書き出して読み込むと、休みも引き継がれる", () => {
        storage.setOffDays(["2026-10-12"], true);
        const text = JSON.stringify(storage.createBackup());
        localStorage.clear();
        storage.restoreBackup(storage.parseBackup(text), "overwrite");
        assert.deepEqual(storage.getOffDays(), ["2026-10-12"]);
    });

    test("追加で読み込むと両方の休みが残り、日報のある日は日報が優先", () => {
        storage.setOffDays(["2026-10-12", "2026-10-13"], true);
        const text = JSON.stringify(storage.createBackup());
        localStorage.clear();
        storage.setOffDays(["2026-10-05"], true);
        storage.saveReport(report("2026-10-13"));
        storage.restoreBackup(storage.parseBackup(text), "merge");
        assert.deepEqual(storage.getOffDays(), ["2026-10-05", "2026-10-12"]);
        assert.ok(storage.getReportByDate("2026-10-13"));
    });

    test("休みの入っていない古いバックアップも読み込める", () => {
        const old: Record<string, unknown> = { ...storage.createBackup() };
        delete old.offDays;
        assert.deepEqual(storage.parseBackup(JSON.stringify(old)).offDays, []);
    });
});

describe("月報での休み", () => {
    const s = buildMonthlySheet([report("2026-10-05")], 2026, 10, { offDays: ["2026-10-12", "2026-10-10"] });
    const row = (d: string) => s.rows.find((r) => r.date === d)!;

    test("休みにした平日は灰色で「休み」、土日は今までどおり空欄", () => {
        assert.deepEqual([row("2026-10-12").greyed, row("2026-10-12").time], [true, "休み"]);
        assert.deepEqual([row("2026-10-10").greyed, row("2026-10-10").time], [true, ""]);
        assert.deepEqual([row("2026-10-06").greyed, row("2026-10-06").time], [false, ""]);
    });

    test("出勤の日数には数えない", () => {
        assert.equal(s.workDays, 1);
    });
});

describe("上に並べる7日間", () => {
    test("今週の日なら今日まで、離れた日ならその日が入る", () => {
        const today = "2026-10-14";
        assert.deepEqual([weekWindow(today, today)[0], weekWindow(today, today)[6]], ["2026-10-08", today]);
        assert.equal(weekWindow("2026-10-08", today)[6], today);
        assert.equal(weekWindow("2026-10-16", today)[6], "2026-10-16");
        assert.ok(weekWindow("2026-09-01", today).includes("2026-09-01"));
    });
});
