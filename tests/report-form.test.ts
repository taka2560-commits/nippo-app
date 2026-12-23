import { test, describe } from "node:test";
import assert from "node:assert/strict";
import type { StoredReport } from "../src/lib/storage.ts";
import {
    addEntry,
    blankForm,
    formFromDraft,
    formFromPattern,
    formFromReport,
    formSignature,
    getRecentPatterns,
    missingFields,
    recentCompanions,
    removeEntry,
    selfNameOf,
    setPeople,
    splitManDays,
    toDraft,
    toReport,
    totalManDays,
    updateEntry,
} from "../src/lib/report-form.ts";
import { applyRowOvertime, findRowOvertime } from "../src/lib/row-overtime.ts";

const SELF = "山田 太郎";
const report = (date: string, site: string, content: string, people: string[], extra: Partial<StoredReport> = {}): StoredReport => ({
    reportDate: date,
    workerNames: people,
    workSite: site,
    earlyStart: "0",
    overtimeHours: "0",
    workEntries: [{ location: "", content, manDays: people.length, overtime: 0 }],
    materials: [],
    remarks: "",
    submittedAt: "",
    ...extra,
});

describe("人工の自動計算", () => {
    test("人数ぶんを作業の数で分け、合計は人数と同じになる", () => {
        assert.deepEqual(splitManDays(2, 1), ["2.0"]);
        assert.deepEqual(splitManDays(1, 2), ["0.5", "0.5"]);
        assert.deepEqual(splitManDays(2, 3), ["0.75", "0.75", "0.5"]);
        for (const [n, c] of [[1, 3], [3, 2], [5, 4]]) {
            assert.equal(splitManDays(n, c).reduce((s, v) => s + Number(v), 0), n);
        }
    });

    test("人や作業を変えると計算し直し、手で直した人工は変えない", () => {
        let form = addEntry(blankForm(SELF), "測量");
        assert.equal(totalManDays(form), 1);
        form = setPeople(form, [SELF, "鈴木 一郎"]);
        assert.equal(totalManDays(form), 2);
        form = addEntry(form, "墨出し");
        assert.deepEqual(form.entries.map((e) => e.manDays), ["1.0", "1.0"]);
        const edited = updateEntry(form, form.entries[0].id, { manDays: "1.5" });
        assert.equal(setPeople(edited, [SELF]).entries[0].manDays, "1.5");
        assert.equal(removeEntry(form, form.entries[0].id).entries[0].manDays, "2.0");
    });
});

describe("足りない項目", () => {
    test("現場・作業・人がそろうまで保存できない", () => {
        assert.deepEqual(missingFields(blankForm("")), ["現場", "作業", "人"]);
        const form = addEntry({ ...blankForm(SELF), workSite: "A - B" }, "測量");
        assert.deepEqual(missingFields(form), []);
        assert.deepEqual(missingFields(updateEntry(form, form.entries[0].id, { manDays: "" })), ["人工"]);
    });
});

describe("自分の名前", () => {
    test("名簿の表記に合わせ、なければ氏名をそのまま使う", () => {
        assert.equal(selfNameOf(["山田太郎", "鈴木"], "山田 太郎"), "山田太郎");
        assert.equal(selfNameOf(["鈴木"], "山田 太郎"), "山田 太郎");
        assert.equal(selfNameOf(["鈴木"], " "), "");
    });
});

describe("最近の現場", () => {
    const reports = [
        report("2026-10-05", "A - 駅前", "測量", [SELF]),
        report("2026-10-06", "A - 駅前", "測量", [SELF, "鈴木 一郎"], { overtimeHours: "2.0", remarks: "雨" }),
        report("2026-10-07", "A - 事務所", "図面作成", [SELF]),
        report("2026-10-08", "A - 駅前", "墨出し", [SELF]),
    ];

    test("近い日から、同じ現場・作業は1つにまとめる", () => {
        const got = getRecentPatterns(reports, "2026-10-09");
        assert.deepEqual(got.map((p) => p.date), ["2026-10-08", "2026-10-07", "2026-10-06"]);
        assert.deepEqual(got[2].workerNames, [SELF, "鈴木 一郎"]);
        assert.equal(getRecentPatterns(reports, "2026-10-09", 2).length, 2);
    });

    test("選んだ日そのものは候補に出さない", () => {
        assert.ok(getRecentPatterns(reports, "2026-10-08").every((p) => p.date !== "2026-10-08"));
    });

    test("残業と備考は写さず、自分がいない日報なら自分を足す", () => {
        const p = getRecentPatterns(reports, "2026-10-09")[2];
        const form = formFromPattern(p, SELF);
        assert.deepEqual([form.early, form.late, form.remarks], ["0", "0", ""]);
        assert.equal(totalManDays(form), 2);
        const other = getRecentPatterns([report("2026-10-01", "A - B", "測量", ["鈴木 一郎"])], "2026-10-02")[0];
        const added = formFromPattern(other, SELF);
        assert.deepEqual(added.workerNames, [SELF, "鈴木 一郎"]);
        assert.equal(totalManDays(added), 2);
    });

    test("一緒に行く人の候補は最近の順で、自分は出さない", () => {
        const more = [...reports, report("2026-10-09", "A - B", "測量", ["山田太郎", "佐藤 花子"])];
        assert.deepEqual(recentCompanions(more, SELF, 4), ["佐藤 花子", "鈴木 一郎"]);
    });
});

describe("保存と下書き", () => {
    test("日報を開いて保存し直しても、内容が変わらない", () => {
        const r = report("2026-10-05", "A - B", "測量", [SELF], {
            earlyStart: "0.5",
            overtimeHours: "1.5",
            materials: [{ name: "杭", quantity: 3 }],
            remarks: "メモ",
            workEntries: [{ location: "1F", content: "測量", manDays: 0.25, overtime: 0 }],
        });
        const saved = toReport(formFromReport(r).form, r.reportDate);
        assert.deepEqual({ ...saved, submittedAt: "" }, r);
    });

    test("下書きにして開き直しても同じ内容", () => {
        const form = { ...addEntry({ ...blankForm(SELF), workSite: "A - B" }, "測量"), late: "1.0", remarks: "途中" };
        assert.equal(formSignature(formFromDraft(toDraft(form, "2026-10-05"))), formSignature(form));
    });

    test("以前の画面の下書き（空の作業行・作業ごとの残業）も開ける", () => {
        const form = formFromDraft({
            reportDate: "2026-10-05", workerNames: [SELF], workSite: "", earlyStart: "0", overtimeHours: "0",
            workEntries: [
                { location: "", content: "測量", manDays: "1.0", overtime: "1.5" },
                { location: "", content: "", manDays: "", overtime: "0" },
            ],
            materials: [], remarks: "", savedAt: "",
        });
        assert.equal(form.entries.length, 1);
        assert.equal(form.late, "1.5");
    });
});

describe("月報に出ていなかった、作業ごとの残業", () => {
    const withRow = (row: number, extra: Partial<StoredReport> = {}) =>
        report("2026-10-05", "A - B", "測量", [SELF], { workEntries: [{ location: "", content: "測量", manDays: 1, overtime: row }], ...extra });

    test("早出・残業の欄と食い違う日だけを挙げる", () => {
        assert.equal(findRowOvertime([withRow(0)]).length, 0);
        assert.equal(findRowOvertime([withRow(1, { overtimeHours: "1.0" })]).length, 0); // 両方に同じ時間
        assert.deepEqual(findRowOvertime([withRow(1.5)]), [{ date: "2026-10-05", workSite: "A - B", hours: 1.5, reported: 0 }]);
        assert.equal(findRowOvertime([withRow(2, { overtimeHours: "1.0" })])[0].reported, 1);
    });

    test("残業・早出・載せない、のどれを選んでも一覧から消える", () => {
        const late = applyRowOvertime(withRow(1.5), "late");
        assert.deepEqual([late.overtimeHours, late.earlyStart], ["1.5", "0"]);
        assert.equal(applyRowOvertime(withRow(1), "early").earlyStart, "1.0");
        assert.equal(applyRowOvertime(withRow(1), "ignore").overtimeHours, "0");
        for (const t of ["late", "early", "ignore"] as const) assert.equal(findRowOvertime([applyRowOvertime(withRow(1), t)]).length, 0);
    });

    test("その日を開くと残業の欄に移り、食い違う日は移さずに知らせる", () => {
        const moved = formFromReport(withRow(1.5));
        assert.deepEqual([moved.form.late, moved.movedOvertime, moved.differentOvertime], ["1.5", 1.5, 0]);
        const differ = formFromReport(withRow(2, { overtimeHours: "1.0" }));
        assert.deepEqual([differ.form.late, differ.movedOvertime, differ.differentOvertime], ["1.0", 0, 2]);
    });
});
