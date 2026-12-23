"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import WeekStrip from "./WeekStrip";
import MissingDays from "./MissingDays";
import ReportDetails, { type BulkState } from "./ReportDetails";
import { PeopleSheet, SiteSheet, WorkSheet } from "./ReportSheets";
import ScheduleImport, { type ScheduleApply } from "./ScheduleImport";
import { addDays, formatShortDate, getMissingWeekdays, isWeekend, todayStr } from "@/lib/dates";
import { googleCalendarUrl } from "@/lib/calendar-link";
import { formatClock, isSamePerson, siteDisplayName } from "@/lib/monthly-sheet";
import { findRowOvertime } from "@/lib/row-overtime";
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
    toDraft,
    toReport,
    totalManDays,
    updateEntry,
    type RecentPattern,
    type ReportFormState,
} from "@/lib/report-form";
import {
    clearDraft,
    deleteReport,
    getBackupReminder,
    getDraft,
    getOffDays,
    getReportByDate,
    getSettings,
    restoreDays,
    saveDraft,
    saveReport,
    saveSettings,
    setOffDays,
    snapshotDays,
    snoozeBackupReminder,
    type DaysSnapshot,
    type StorageSettings,
    type StoredReport,
    type WorkPreset,
} from "@/lib/storage";
import { useOffDays, useReports, useSettings } from "@/lib/use-reports";

// まとめて登録できる最大日数
const MAX_BULK_DAYS = 31;
// 1段に収まる分だけをボタンにする。ほかの時間（0.5時間など）は「ほか」から選ぶ
const HOUR_BUTTONS = ["0", "1.0", "2.0"];

// start：現場を選ぶ前 / form：入力中・直している / saved：保存した直後や入力済み / off：休み
type View = "start" | "form" | "saved" | "off";
type SheetState = { type: "site" | "work" | "people"; flow: boolean; entryId?: number } | null;

interface Editor {
    date: string;
    view: View;
    form: ReportFormState;
    existing: boolean; // 保存済みの日報を直している
    baseline: string; // 「変更なし」とみなす内容。これと違うときだけ下書きを残す
    draftSavedAt: string | null;
    note: string | null;
    more: boolean; // 場所・材料・備考などを開いている
}

interface Undo {
    text: string;
    days: DaysSnapshot;
    editor: Editor;
}

const hasDetails = (form: ReportFormState) =>
    form.materials.length > 0 || !!form.remarks.trim() || form.entries.some((e) => e.location);

// その日を開いたときの状態。書きかけがあれば、保存済みの内容より優先する
const openDate = (date: string, self: string, showSaved = false): Editor => {
    const base = { date, draftSavedAt: null, note: null, more: false };
    const report = getReportByDate(date);
    const saved = report ? formFromReport(report) : null;
    const blank = blankForm(self);

    // 休みの日は、書きかけが残っていても休みとして開く（休みをやめると書きかけに戻る）
    if (!report && getOffDays().includes(date)) {
        return { ...base, view: "off", form: blank, existing: false, baseline: formSignature(blank) };
    }

    const draft = getDraft(date);
    if (draft) {
        const form = formFromDraft(draft);
        return {
            ...base,
            view: "form",
            form,
            existing: !!report,
            baseline: formSignature(saved?.form ?? blank),
            draftSavedAt: draft.savedAt,
            more: hasDetails(form),
        };
    }
    if (saved) {
        return {
            ...base,
            view: showSaved && !saved.movedOvertime ? "saved" : "form",
            form: saved.form,
            existing: true,
            baseline: formSignature(saved.form),
            note: saved.movedOvertime
                ? `作業の枠に入っていた残業 ${saved.movedOvertime}時間 を、残業の欄に移しました。確認して「更新する」を押すと、月報に出るようになります。`
                : saved.differentOvertime
                  ? `以前の「作業1」の枠に、残業 ${saved.differentOvertime}時間 が入っています。下の早出・残業と違うので、正しい時間を選んで「更新する」を押してください。`
                  : null,
            more: hasDetails(saved.form),
        };
    }
    return {
        ...base,
        view: "start",
        form: blank,
        existing: false,
        baseline: formSignature(blank),
    };
};

export default function ReportForm() {
    const settings = useSettings();
    const reports = useReports();
    const offDays = useOffDays();
    const param = useSearchParams().get("date");
    const target = param && /^\d{4}-\d{2}-\d{2}$/.test(param) ? param : null;

    if (!settings || !reports || !offDays) return <div className="min-h-screen bg-slate-950" />;
    return <ReportEditor key={target ?? "today"} target={target} options={settings} reports={reports} offDays={offDays} />;
}

interface Props {
    target: string | null;
    options: StorageSettings;
    reports: StoredReport[];
    offDays: string[];
}

const ghost =
    "min-h-13 w-full rounded-2xl border border-slate-600 px-3 text-[15px] font-semibold text-slate-100 active:bg-slate-800";
const chip = (on: boolean) =>
    `min-h-11 rounded-full border px-3.5 text-[15px] font-semibold ${on ? "border-sky-400 bg-sky-400 text-slate-900" : "border-slate-600 text-slate-100 active:bg-slate-700"}`;

function ReportEditor({ target, options, reports, offDays }: Props) {
    const self = selfNameOf(options.workerNames, options.reporterName);
    const [ed, setEd] = useState<Editor>(() => {
        if (target) return openDate(target, self);
        // 日付の指定がなければ、最後に書きかけた日か、今日を開く
        const draftDate = getDraft()?.reportDate;
        return openDate(draftDate && !getOffDays().includes(draftDate) ? draftDate : todayStr(), self, true);
    });
    const [sheet, setSheet] = useState<SheetState>(null);
    const [undo, setUndo] = useState<Undo | null>(null);
    const [error, setError] = useState("");
    const [bulk, setBulk] = useState<BulkState>({ enabled: false, endDate: "", skipWeekends: false });
    const [backupReminder, setBackupReminder] = useState(getBackupReminder);

    const { date, view, form } = ed;
    const reportDates = useMemo(() => reports.map((r) => r.reportDate), [reports]);
    const signature = formSignature(form);

    // 入力のたびに下書きを残す。保存済みと同じ内容に戻ったら消す
    useEffect(() => {
        if (view !== "form") return;
        if (signature === ed.baseline) clearDraft(date);
        else saveDraft(toDraft(form, date));
        // form の中身の違いは signature に出る
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [view, signature, ed.baseline, date]);

    const recents = useMemo(() => getRecentPatterns(reports, date), [reports, date]);
    const rowOvertimeCount = useMemo(() => findRowOvertime(reports).length, [reports]);
    // 直近1か月の、日報も休みも入っていない平日（新しい順）
    const missing = useMemo(
        () => getMissingWeekdays(addDays(todayStr(), -31), todayStr(), reportDates, offDays).filter((d) => d !== date).reverse(),
        [reportDates, offDays, date]
    );

    const setForm = (next: ReportFormState) => setEd((e) => ({ ...e, form: next }));

    const goTo = (next: string) => {
        setUndo(null);
        setError("");
        setBulk({ enabled: false, endDate: "", skipWeekends: false });
        setEd(openDate(next, self));
        window.scrollTo({ top: 0 });
    };

    const startForm = (next: ReportFormState, extra: Partial<Editor> = {}) => {
        setUndo(null);
        setError("");
        setEd((e) => ({ ...e, view: "form", form: next, draftSavedAt: null, note: null, more: hasDetails(next), ...extra }));
        window.scrollTo({ top: 0 });
    };

    const startFromPattern = (p: RecentPattern) => startForm(formFromPattern(p, self));
    const presetNames = (p: WorkPreset) =>
        self && !p.workerNames.some((n) => isSamePerson(n, self)) ? [self, ...p.workerNames] : p.workerNames;
    const startNew = () => {
        startForm(blankForm(self));
        setSheet({ type: "site", flow: true });
    };
    const startFromPreset = (p: WorkPreset) => {
        startForm(setPeople({ ...blankForm(self), workSite: p.workSite }, presetNames(p)));
        setSheet({ type: "work", flow: false });
    };
    const backToStart = () => {
        clearDraft(date);
        setSheet(null);
        setEd({ ...openDate(date, self), view: "start", form: blankForm(self), existing: false, baseline: formSignature(blankForm(self)) });
    };

    // ---- 現場・作業・人を選ぶシート ----
    const closeSheet = () => {
        // 何も選ばずに閉じたら、現場を選ぶ前の画面に戻る
        if (sheet?.flow && !form.workSite && form.entries.length === 0) backToStart();
        setSheet(null);
    };
    const pickSite = (workSite: string) => {
        setForm({ ...form, workSite });
        setSheet(sheet?.flow ? { type: "work", flow: true } : null);
    };
    const addSite = (group: string, site: string) => {
        const current = getSettings();
        const groups = current.workSiteGroups.map((g) => ({ ...g, sites: [...g.sites] }));
        const hit = groups.find((g) => g.group === group);
        if (hit) hit.sites.push(site);
        else groups.push({ group, sites: [site] });
        saveSettings({ ...current, workSiteGroups: groups });
        pickSite(`${group} - ${site}`);
    };
    const pickWork = (content: string) => {
        setForm(sheet?.entryId ? updateEntry(form, sheet.entryId, { content }) : addEntry(form, content));
        setSheet(sheet?.flow ? { type: "people", flow: true } : null);
    };
    const togglePerson = (name: string) =>
        setForm(
            setPeople(form, form.workerNames.includes(name) ? form.workerNames.filter((n) => n !== name) : [...form.workerNames, name])
        );
    const addPerson = (name: string) => {
        const current = getSettings();
        if (!current.workerNames.includes(name)) saveSettings({ ...current, workerNames: [...current.workerNames, name] });
        if (!form.workerNames.includes(name)) setForm(setPeople(form, [...form.workerNames, name]));
    };

    // ---- まとめて登録 ----
    // 選んだ日の翌日〜終了日のうち、日報も休みも入っていない日
    const bulkPlan = useMemo(() => {
        const plan = { targets: [] as string[], skipped: [] as string[], tooLong: false };
        if (!bulk.enabled || bulk.endDate <= date) return plan;
        if (bulk.endDate > addDays(date, MAX_BULK_DAYS)) return { ...plan, tooLong: true };
        for (let d = addDays(date, 1); d <= bulk.endDate; d = addDays(d, 1)) {
            if (bulk.skipWeekends && isWeekend(d)) continue;
            if (reportDates.includes(d) || offDays.includes(d)) plan.skipped.push(d);
            else plan.targets.push(d);
        }
        return plan;
    }, [bulk, date, reportDates, offDays]);

    // ---- 保存・削除・休み ----
    // 手で入れた作業・場所・材料を、次から選べるように覚える
    const learn = (report: StoredReport) => {
        const current = getSettings();
        const merge = (list: string[], add: string[]) => Array.from(new Set([...list, ...add.filter(Boolean)]));
        const next = {
            ...current,
            workContents: merge(current.workContents, report.workEntries.map((e) => e.content)),
            locationOptions: merge(current.locationOptions, report.workEntries.map((e) => e.location)),
            materialOptions: merge(current.materialOptions, report.materials.map((m) => m.name)),
        };
        if (JSON.stringify(next) !== JSON.stringify(current)) saveSettings(next);
    };

    const lacking = missingFields(form);
    const saveCount = bulkPlan.targets.length + 1;

    const save = () => {
        if (lacking.length > 0) return;
        const before = snapshotDays([date, ...bulkPlan.targets]);
        try {
            const report = toReport(form, date);
            saveReport(report);
            for (const d of bulkPlan.targets) saveReport({ ...report, reportDate: d });
            learn(report);
        } catch {
            setError("保存できませんでした。端末の空き容量を確認して、もう一度お試しください。");
            return;
        }
        clearDraft(date);
        setError("");
        setUndo({
            text: saveCount > 1 ? `${saveCount}日分を保存しました` : ed.existing ? "更新しました" : "保存しました",
            days: before,
            editor: ed,
        });
        setBulk({ enabled: false, endDate: "", skipWeekends: false });
        setEd({ ...ed, view: "saved", existing: true, baseline: signature, draftSavedAt: null, note: null });
        window.scrollTo({ top: 0 });
    };

    const remove = () => {
        const before = snapshotDays([date]);
        deleteReport(date);
        clearDraft(date);
        setUndo({ text: "日報を削除しました", days: before, editor: ed });
        setEd(openDate(date, self));
        window.scrollTo({ top: 0 });
    };

    const markOff = (dates: string[]) => {
        const before = snapshotDays(dates);
        setOffDays(dates, true);
        setUndo({
            text: dates.length > 1 ? `${dates.length}日を休みにしました` : `${formatShortDate(dates[0])}を休みにしました`,
            days: before,
            editor: ed,
        });
        if (dates.includes(date)) setEd(openDate(date, self));
    };

    const runUndo = () => {
        if (!undo) return;
        restoreDays(undo.days);
        setEd(undo.editor);
        setUndo(null);
    };

    // 予定表の読み取り結果を入れる（保存はしない）。閉じてよければ true
    const applySchedule = (d: ScheduleApply): boolean => {
        const existing = !!getReportByDate(d.date);
        if (existing && !confirm("この日はすでに日報があります。予定表の内容に置き換えますか？\n（「更新する」を押すまで保存されません）")) return false;
        const current = getSettings();
        const next = { ...current, workerNames: Array.from(new Set([...current.workerNames, ...d.newWorkers])) };
        if (d.newSite) {
            const { group, site } = d.newSite;
            const groups = current.workSiteGroups.map((g) => ({ ...g, sites: [...g.sites] }));
            const hit = groups.find((g) => g.group === group);
            if (!hit) groups.push({ group, sites: [site] });
            else if (!hit.sites.includes(site)) hit.sites.push(site);
            next.workSiteGroups = groups;
        }
        if (JSON.stringify(next) !== JSON.stringify(current)) saveSettings(next);

        setOffDays([d.date], false);
        const blank = { ...blankForm(self), workSite: d.siteValue };
        const filled = setPeople(d.content ? addEntry(blank, d.content) : blank, d.workerNames);
        startForm(filled, {
            date: d.date,
            existing,
            baseline: "",
            note: `${formatShortDate(d.date)}の予定表から入れました。作業を確認して保存してください。`,
        });
        return true;
    };

    const savePreset = () => {
        const name = prompt("この組み合わせの名前を入力してください", siteDisplayName(form.workSite))?.trim();
        if (!name) return;
        const current = getSettings();
        const exists = current.presets.some((p) => p.name === name);
        if (exists && !confirm(`「${name}」はすでにあります。今の現場と人で上書きしますか？`)) return;
        const preset: WorkPreset = { name, workerNames: [...form.workerNames], workSite: form.workSite };
        saveSettings({
            ...current,
            presets: exists ? current.presets.map((p) => (p.name === name ? preset : p)) : [...current.presets, preset],
        });
        setEd((e) => ({ ...e, note: `「${name}」を登録しました。次から、最初の画面に出ます。` }));
    };

    // ---- 表示 ----
    const isSelf = (n: string) => !!self && isSamePerson(n, self);
    const companions = form.workerNames.filter((n) => !isSelf(n));
    const quickPeople = Array.from(new Set([...companions, ...recentCompanions(reports, self, 4)])).slice(0, Math.max(4, companions.length));
    const early = parseFloat(form.early) || 0;
    const late = parseFloat(form.late) || 0;
    const manDays = totalManDays(form);
    const describePeople = (names: string[]) => {
        const others = names.filter((n) => !isSelf(n));
        return others.length > 0 ? `${others.join("、")}と` : "自分だけ";
    };

    const hourRow = (label: string, value: string, all: string[], onChange: (v: string) => void) => {
        const shown = HOUR_BUTTONS.includes(value) ? HOUR_BUTTONS : [...HOUR_BUTTONS, value];
        return (
            <div className="grid grid-cols-[3.2em_minmax(0,1fr)] items-center gap-2 border-t border-slate-700 px-3.5 py-2">
                <span className="text-sm text-slate-300">{label}</span>
                <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
                    {shown.map((h) => (
                        <button key={h} type="button" aria-pressed={h === value} onClick={() => onChange(h)} className={h === "0" && value === "0" ? "min-h-11 rounded-full border border-slate-400 bg-slate-700 px-3.5 text-[15px] font-semibold text-white" : chip(h === value)}>
                            {h === "0" ? "なし" : `${parseFloat(h)}h`}
                        </button>
                    ))}
                    <select
                        value=""
                        aria-label={`${label}のほかの時間`}
                        onChange={(e) => onChange(e.target.value)}
                        className="min-h-11 w-[3.75rem] appearance-none rounded-full border border-dashed border-slate-600 bg-slate-800 text-center text-[15px] font-semibold text-slate-100"
                    >
                        <option value="" disabled>ほか</option>
                        {all.filter((h) => !shown.includes(h)).map((h) => (
                            <option key={h} value={h}>{parseFloat(h)}時間</option>
                        ))}
                    </select>
                </div>
            </div>
        );
    };

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100">
            <WeekStrip date={date} onChange={goTo} reportDates={reportDates} offDays={offDays} />

            <main className={`mx-auto max-w-lg space-y-3.5 px-3.5 pt-3.5 ${view === "form" ? "pb-32" : undo ? "pb-28" : "pb-20"}`}>
                {/* ---- 現場を選ぶ前 ---- */}
                {view === "start" && (
                    <>
                        <h1 className="text-xl font-extrabold text-white">{formatShortDate(date)}の現場は？</h1>
                        {recents.length > 0 && (
                            <div className="space-y-2.5">
                                {recents.map((p) => (
                                    <button
                                        key={p.key}
                                        type="button"
                                        onClick={() => startFromPattern(p)}
                                        className="flex min-h-17 w-full items-center justify-between gap-3 rounded-2xl bg-slate-800 px-3.5 py-2.5 text-left active:bg-slate-700"
                                    >
                                        <span className="min-w-0">
                                            <b className="block break-words text-lg leading-snug text-white">{siteDisplayName(p.workSite)}</b>
                                            <span className="block text-sm text-slate-300">
                                                {p.contents.join("、")}／{describePeople(p.workerNames)}
                                            </span>
                                        </span>
                                        <span className="shrink-0 text-[13px] text-slate-400">
                                            {p.date === addDays(date, -1) ? "前の日" : formatShortDate(p.date)}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-2.5">
                            <button type="button" onClick={startNew} className={recents.length > 0 ? ghost : `${ghost} col-span-2 border-sky-400 bg-sky-400 text-slate-900`}>
                                {recents.length > 0 ? "別の現場を入れる" : "現場を選んで入力する"}
                            </button>
                            <button type="button" onClick={() => markOff([date])} className={recents.length > 0 ? ghost : `${ghost} col-span-2`}>この日は休み</button>
                        </div>
                    </>
                )}

                {/* ---- 休みの日 ---- */}
                {view === "off" && (
                    <div className="space-y-4 pt-6 text-center">
                        <h1 className="text-xl font-extrabold text-white">{formatShortDate(date)}は休みです</h1>
                        <button
                            type="button"
                            onClick={() => {
                                setOffDays([date], false);
                                goTo(date);
                            }}
                            className={ghost}
                        >
                            休みをやめて、日報を入れる
                        </button>
                    </div>
                )}

                {/* 予定表の写真。読み取り中に休みにしても閉じないよう、2つの画面で同じ場所に置く */}
                {(view === "start" || view === "off") && (
                    <ScheduleImport anchorDate={date} options={options} onApply={applySchedule} onMarkOff={(d) => markOff([d])} offDays={offDays} />
                )}
                {view === "start" && (
                    <>
                        {options.presets.length > 0 && (
                            <section>
                                <h2 className="mb-2 text-sm font-semibold text-slate-300">登録した組み合わせ</h2>
                                <div className="flex flex-wrap gap-2">
                                    {options.presets.map((p) => (
                                        <button key={p.name} type="button" onClick={() => startFromPreset(p)} className={chip(false)}>{p.name}</button>
                                    ))}
                                </div>
                            </section>
                        )}
                        {!self && (
                            <p className="text-sm leading-relaxed text-slate-300">
                                <Link href="/settings" className="font-semibold text-sky-400 underline">設定で氏名を登録</Link>すると、自分を毎回選ばなくて済みます。
                            </p>
                        )}
                    </>
                )}

                {/* ---- 保存した後・入力済み ---- */}
                {view === "saved" && (
                    <div className="space-y-4">
                        <h1 className="text-xl font-extrabold text-white">{formatShortDate(date)}は入力済みです</h1>
                        <div className="rounded-2xl bg-slate-800 px-4 py-3 leading-relaxed">
                            <b className="block text-lg text-white">{siteDisplayName(form.workSite)}</b>
                            <span className="block text-slate-200">{form.entries.map((e) => e.content).join("、")}</span>
                            <span className="block text-sm text-slate-300">
                                {describePeople(form.workerNames)}・{formatClock(8 - early)}～{formatClock(17 + late)}
                            </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
                            <button
                                type="button"
                                onClick={() => {
                                    setUndo(null);
                                    setEd({ ...ed, view: "form" });
                                }}
                                className={ghost}
                            >
                                直す
                            </button>
                            <button type="button" onClick={() => goTo(addDays(date, 1))} className={ghost}>{formatShortDate(addDays(date, 1))}へ</button>
                            <a
                                href={googleCalendarUrl(date, form.workSite, form.entries.map((e) => e.content), form.workerNames)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`${ghost} col-span-2 flex items-center justify-center`}
                            >
                                Googleカレンダーに追加
                            </a>
                        </div>
                    </div>
                )}

                {/* 未入力の日。保存した後は、ここから続けて入れられる */}
                {view !== "form" && <MissingDays days={missing} onOpen={goTo} onMarkOff={markOff} />}

                {/* ---- 入力 ---- */}
                {view === "form" && (
                    <>
                        <h1 className="text-xl font-extrabold text-white">{formatShortDate(date)}の日報{ed.existing && "を直す"}</h1>
                        {ed.draftSavedAt && (
                            <div className="flex items-center justify-between gap-3 text-sm text-slate-300">
                                書きかけの内容を開きました
                                <button
                                    type="button"
                                    onClick={() => {
                                        clearDraft(date);
                                        goTo(date);
                                    }}
                                    className="min-h-11 shrink-0 px-2 font-semibold text-sky-400"
                                >
                                    捨てる
                                </button>
                            </div>
                        )}
                        {ed.note && <p role="status" className="rounded-xl border border-amber-400/50 px-3.5 py-2.5 text-sm leading-relaxed text-amber-100">{ed.note}</p>}

                        <div className="overflow-hidden rounded-2xl bg-slate-800">
                            <FormRow label="現場" value={siteDisplayName(form.workSite)} onClick={() => setSheet({ type: "site", flow: false })} first />
                            {form.entries.map((e, i) => (
                                <FormRow
                                    key={e.id}
                                    label={form.entries.length > 1 ? `作業${i + 1}` : "作業"}
                                    value={e.content}
                                    sub={[e.location, form.entries.length > 1 && `${e.manDays || "0"}人工`].filter(Boolean).join("・")}
                                    onClick={() => setSheet({ type: "work", flow: false, entryId: e.id })}
                                    onRemove={form.entries.length > 1 ? () => setForm(removeEntry(form, e.id)) : undefined}
                                />
                            ))}
                            {form.entries.length === 0 && <FormRow label="作業" value="" onClick={() => setSheet({ type: "work", flow: false })} />}
                            <div className="grid grid-cols-[3.2em_minmax(0,1fr)] items-center gap-2 border-t border-slate-700 px-3.5 py-2">
                                <span className="text-sm text-slate-300">人</span>
                                <div className="flex flex-wrap gap-2">
                                    {self && (
                                        <button
                                            type="button"
                                            aria-pressed={form.workerNames.some(isSelf)}
                                            onClick={() =>
                                                setForm(setPeople(form, form.workerNames.some(isSelf) ? companions : [self, ...form.workerNames]))
                                            }
                                            className={chip(form.workerNames.some(isSelf))}
                                        >
                                            自分
                                        </button>
                                    )}
                                    {quickPeople.map((n) => (
                                        <button key={n} type="button" aria-pressed={form.workerNames.includes(n)} onClick={() => togglePerson(n)} className={chip(form.workerNames.includes(n))}>
                                            {n}
                                        </button>
                                    ))}
                                    <button type="button" onClick={() => setSheet({ type: "people", flow: false })} className={`${chip(false)} border-dashed`}>
                                        ほかの人
                                    </button>
                                </div>
                            </div>
                            {hourRow("早出", form.early, options.earlyStartOptions, (v) => setForm({ ...form, early: v }))}
                            {hourRow("残業", form.late, options.overtimeHoursOptions, (v) => setForm({ ...form, late: v }))}
                        </div>
                        <p className="text-sm text-slate-300">
                            {formatClock(8 - early)}～{formatClock(17 + late)}・{form.workerNames.length}人・{manDays}人工
                            {form.entries.length > 0 && manDays !== form.workerNames.length && (
                                <span className="text-amber-300">（人数と人工が違います）</span>
                            )}
                        </p>

                        <div className="grid grid-cols-2 gap-2.5">
                            <button type="button" onClick={() => setSheet({ type: "work", flow: false })} className={ghost}>作業を足す</button>
                            <button type="button" aria-expanded={ed.more} onClick={() => setEd({ ...ed, more: !ed.more })} className={ghost}>
                                {ed.more ? "その他を閉じる" : "材料・備考・その他"}
                            </button>
                        </div>
                        {ed.more && (
                            <ReportDetails
                                form={form}
                                setForm={setForm}
                                options={options}
                                reports={reports}
                                date={date}
                                bulk={bulk}
                                setBulk={setBulk}
                                bulkPlan={bulkPlan}
                                maxBulkDays={MAX_BULK_DAYS}
                                onSavePreset={form.workSite && form.workerNames.length > 0 ? savePreset : undefined}
                                onDelete={ed.existing ? remove : undefined}
                            />
                        )}
                        {!ed.existing && (
                            <button type="button" onClick={backToStart} className="min-h-11 w-full text-[15px] font-semibold text-sky-400">
                                現場を選び直す
                            </button>
                        )}
                    </>
                )}

                {/* ---- お知らせ（入力の邪魔にならないよう、入力中は出さない） ---- */}
                {view !== "form" && rowOvertimeCount > 0 && (
                    <Link href="/monthly" className="block rounded-2xl border border-amber-400/60 px-3.5 py-3 text-sm leading-relaxed text-amber-100">
                        <b className="block text-[15px]">月報に出ていない残業が{rowOvertimeCount}日あります</b>
                        以前の入力欄に入れた時間です。月報の画面で確認してください。
                    </Link>
                )}
                {view !== "form" && backupReminder.show && (
                    <div className="rounded-2xl border border-slate-600 px-3.5 py-3 text-sm leading-relaxed text-slate-200">
                        <b className="block text-[15px] text-white">バックアップを取っておきましょう</b>
                        {backupReminder.neverBackedUp ? `まだ一度も取っていません（使い始めて${backupReminder.daysSince}日）。` : `前回から${backupReminder.daysSince}日たちました。`}
                        <div className="mt-1 flex gap-4">
                            <Link href="/settings" className="flex min-h-11 items-center font-semibold text-sky-400">バックアップする</Link>
                            <button
                                type="button"
                                onClick={() => {
                                    snoozeBackupReminder(7);
                                    setBackupReminder({ ...backupReminder, show: false });
                                }}
                                className="min-h-11 font-semibold text-slate-300"
                            >
                                7日間は表示しない
                            </button>
                        </div>
                    </div>
                )}
            </main>

            {/* ---- 保存ボタン（いつも画面の下にある） ---- */}
            {view === "form" && (
                <div className="fixed inset-x-0 z-20 border-t border-slate-700 bg-slate-900" style={{ bottom: "calc(3.75rem + env(safe-area-inset-bottom))" }}>
                    <div className="mx-auto max-w-lg px-3.5 py-2.5">
                        {error && <p role="alert" className="mb-2 text-sm font-semibold text-red-300">{error}</p>}
                        <button
                            type="button"
                            onClick={save}
                            disabled={lacking.length > 0}
                            className="min-h-14 w-full rounded-2xl bg-sky-400 text-lg font-extrabold text-slate-900 active:bg-sky-300 disabled:bg-slate-700 disabled:text-slate-300"
                        >
                            {lacking.length > 0 ? `${lacking.join("・")}を選んでください` : saveCount > 1 ? `${saveCount}日分を保存する` : ed.existing ? "更新する" : "保存する"}
                        </button>
                    </div>
                </div>
            )}
            {undo && (
                <div className="fixed inset-x-0 z-20 px-3.5" style={{ bottom: `calc(${view === "form" ? "9.5rem" : "4.5rem"} + env(safe-area-inset-bottom))` }}>
                    <div role="status" className="mx-auto flex max-w-lg items-center justify-between gap-3 rounded-2xl bg-sky-100 py-1 pl-4 pr-1.5 font-bold text-slate-900">
                        {undo.text}
                        <button type="button" onClick={runUndo} className="min-h-11 shrink-0 px-3 text-sky-800 underline">元に戻す</button>
                    </div>
                </div>
            )}

            {sheet?.type === "site" && <SiteSheet options={options} reports={reports} onClose={closeSheet} onPick={pickSite} onAdd={addSite} />}
            {sheet?.type === "work" && (
                <WorkSheet
                    options={options}
                    reports={reports}
                    workSite={form.workSite}
                    used={form.entries.filter((e) => e.id !== sheet.entryId).map((e) => e.content)}
                    onClose={closeSheet}
                    onPick={pickWork}
                />
            )}
            {sheet?.type === "people" && (
                <PeopleSheet
                    roster={options.workerNames}
                    self={self}
                    selected={form.workerNames}
                    onClose={closeSheet}
                    onChange={(names) => setForm(setPeople(form, names))}
                    onAdd={addPerson}
                />
            )}
        </div>
    );
}

interface FormRowProps {
    label: string;
    value: string;
    sub?: string;
    onClick: () => void;
    onRemove?: () => void;
    first?: boolean;
}

function FormRow({ label, value, sub, onClick, onRemove, first }: FormRowProps) {
    return (
        <div className={`grid grid-cols-[3.2em_minmax(0,1fr)_auto] items-center gap-2 px-3.5 py-1.5 ${first ? "" : "border-t border-slate-700"}`}>
            <span className="text-sm text-slate-300">{label}</span>
            <button
                type="button"
                onClick={onClick}
                aria-label={`${label} ${value || "まだです"} ${value ? "直す" : "選ぶ"}`}
                className="flex min-h-12 w-full items-center justify-between gap-2 text-left"
            >
                <span className="min-w-0">
                    <span className={`block break-words text-lg font-bold leading-snug ${value ? "text-white" : "text-amber-300"}`}>{value || "まだです"}</span>
                    {sub && <span className="block text-sm text-slate-300">{sub}</span>}
                </span>
                <span className="shrink-0 text-sm text-sky-400">{value ? "直す" : "選ぶ"}</span>
            </button>
            {onRemove && (
                <button type="button" onClick={onRemove} aria-label={`${label}を外す`} className="min-h-11 px-1 text-sm font-semibold text-slate-300">外す</button>
            )}
        </div>
    );
}
