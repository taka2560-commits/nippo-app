// 日報の入力内容の組み立て。画面には依存しない。
import type { FormDraft, MaterialItem, StoredReport } from "./storage";
import { isSamePerson } from "./monthly-sheet.ts";
import { rowOvertimeOf, toHourValue } from "./row-overtime.ts";
import { parseDate } from "./dates.ts";

export interface FormEntry {
    id: number;
    content: string;
    location: string;
    manDays: string;
}

export interface FormMaterial {
    id: number;
    name: string;
    quantity: string;
}

export interface ReportFormState {
    workSite: string; // "グループ - 現場"
    workerNames: string[]; // 本人を含む
    early: string;
    late: string;
    entries: FormEntry[]; // 0件のこともある（作業がまだ選ばれていない）
    materials: FormMaterial[];
    remarks: string;
}

let nextId = 1;
const newEntry = (content: string, location = ""): FormEntry => ({ id: nextId++, content, location, manDays: "" });
export const newMaterial = (name = "", quantity = "1"): FormMaterial => ({ id: nextId++, name, quantity });

// ---- 人工 ----

// 人数ぶんの人工を、作業の数で分ける（0.25刻み。割り切れない分は先の作業に足す）
export const splitManDays = (people: number, count: number): string[] => {
    if (count <= 0) return [];
    if (people <= 0) return Array(count).fill("");
    const units = people * 4;
    const base = Math.floor(units / count);
    return Array.from({ length: count }, (_, i) => toHourValue(Math.max(base + (i < units - base * count ? 1 : 0), 1) / 4));
};

const autoFill = (entries: FormEntry[], people: number): FormEntry[] => {
    const split = splitManDays(people, entries.length);
    return entries.map((e, i) => ({ ...e, manDays: split[i] }));
};

// 人工が自動で入れたまま（または未入力）なら true。手で直した人工は、人や作業を変えても上書きしない
const isAuto = (form: ReportFormState): boolean => {
    const split = splitManDays(form.workerNames.length, form.entries.length);
    return form.entries.every((e) => !e.manDays) || form.entries.every((e, i) => Number(e.manDays) === Number(split[i]));
};

const change = (form: ReportFormState, next: Partial<ReportFormState>): ReportFormState => {
    const merged = { ...form, ...next };
    return isAuto(form) ? { ...merged, entries: autoFill(merged.entries, merged.workerNames.length) } : merged;
};

export const setPeople = (form: ReportFormState, workerNames: string[]) => change(form, { workerNames });
export const addEntry = (form: ReportFormState, content: string) =>
    change(form, { entries: [...form.entries, newEntry(content)] });
export const removeEntry = (form: ReportFormState, id: number) =>
    change(form, { entries: form.entries.filter((e) => e.id !== id) });
export const updateEntry = (form: ReportFormState, id: number, patch: Partial<Omit<FormEntry, "id">>): ReportFormState => ({
    ...form,
    entries: form.entries.map((e) => (e.id === id ? { ...e, ...patch } : e)),
});
export const totalManDays = (form: ReportFormState): number =>
    form.entries.reduce((sum, e) => sum + (parseFloat(e.manDays) || 0), 0);

// ---- 本人 ----

// 名簿の中の本人の名前。名簿になければ、設定した氏名をそのまま使う。氏名が未設定なら ""
export const selfNameOf = (roster: string[], reporterName: string): string => {
    const me = reporterName.trim();
    if (!me) return "";
    return roster.find((n) => isSamePerson(n, me)) ?? me;
};

const withSelf = (names: string[], self: string): string[] =>
    !self || names.some((n) => isSamePerson(n, self)) ? names : [self, ...names];

// ---- 作る・読む ----

export const blankForm = (self: string): ReportFormState => ({
    workSite: "",
    workerNames: self ? [self] : [],
    early: "0",
    late: "0",
    entries: [],
    materials: [],
    remarks: "",
});

const quantityOf = (m: MaterialItem) => String(m.quantity || 1);

// 保存済みの日報を開く。以前の画面で「作業ごとの残業」にだけ時間が入っている日は、残業の欄に移して知らせる
export const formFromReport = (
    report: StoredReport
): { form: ReportFormState; movedOvertime: number; differentOvertime: number } => {
    const early = parseFloat(report.earlyStart || "0") || 0;
    const late = parseFloat(report.overtimeHours || "0") || 0;
    const row = rowOvertimeOf(report);
    const movedOvertime = row > 0 && early + late === 0 ? row : 0;
    // 早出・残業の欄にも時間があって食い違う日は、どちらが正しいか分からないので移さずに知らせる
    const differentOvertime = row > 0 && !movedOvertime && row !== early + late ? row : 0;
    return {
        movedOvertime,
        differentOvertime,
        form: {
            workSite: report.workSite || "",
            workerNames: report.workerNames ?? [],
            early: toHourValue(early),
            late: toHourValue(late + movedOvertime),
            entries: (report.workEntries ?? []).map((e) => ({
                ...newEntry(e.content ?? "", e.location ?? ""),
                manDays: e.manDays ? toHourValue(e.manDays) : "",
            })),
            materials: (report.materials ?? []).map((m) => newMaterial(m.name, quantityOf(m))),
            remarks: report.remarks ?? "",
        },
    };
};

export const formFromDraft = (draft: FormDraft): ReportFormState => {
    const early = parseFloat(draft.earlyStart || "0") || 0;
    const late = parseFloat(draft.overtimeHours || "0") || 0;
    const row = draft.workEntries.reduce((sum, e) => sum + (parseFloat(e.overtime || "0") || 0), 0);
    return {
        workSite: draft.workSite ?? "",
        workerNames: draft.workerNames,
        early: toHourValue(early),
        late: toHourValue(late || (early ? 0 : row)),
        // 以前の画面の下書きには、何も書いていない作業の行が入っている
        entries: draft.workEntries
            .filter((e) => e.content || e.location)
            .map((e) => ({ ...newEntry(e.content ?? "", e.location ?? ""), manDays: e.manDays ?? "" })),
        materials: draft.materials.map((m) => newMaterial(m.name ?? "", m.quantity ?? "1")),
        remarks: draft.remarks ?? "",
    };
};

export const toDraft = (form: ReportFormState, reportDate: string): FormDraft => ({
    reportDate,
    workerNames: form.workerNames,
    workSite: form.workSite,
    earlyStart: form.early,
    overtimeHours: form.late,
    workEntries: form.entries.map((e) => ({ location: e.location, content: e.content, manDays: e.manDays, overtime: "0" })),
    materials: form.materials.map((m) => ({ name: m.name, quantity: m.quantity })),
    remarks: form.remarks,
    savedAt: new Date().toISOString(),
});

export const toReport = (form: ReportFormState, reportDate: string): StoredReport => ({
    reportDate,
    workerNames: form.workerNames,
    workSite: form.workSite,
    earlyStart: form.early,
    overtimeHours: form.late,
    workEntries: form.entries.map((e) => ({
        location: e.location.trim(),
        content: e.content.trim(),
        manDays: parseFloat(e.manDays) || 0,
        overtime: 0, // 早出・残業は日報全体の欄にまとめたので、作業ごとの欄は使わない
    })),
    materials: form.materials
        .filter((m) => m.name.trim())
        .map((m) => ({ name: m.name.trim(), quantity: Math.max(1, parseInt(m.quantity, 10) || 1) })),
    remarks: form.remarks,
    submittedAt: new Date().toISOString(),
});

// 入力内容の署名（下書きを残すかどうかの判定用。行の番号は含めない）
export const formSignature = (form: ReportFormState): string =>
    JSON.stringify([
        form.workSite,
        form.workerNames,
        form.early,
        form.late,
        form.entries.map((e) => [e.content, e.location, e.manDays]),
        form.materials.map((m) => [m.name, m.quantity]),
        form.remarks,
    ]);

// 保存するのに足りない項目
export const missingFields = (form: ReportFormState): string[] => {
    const out: string[] = [];
    if (!form.workSite) out.push("現場");
    if (form.entries.length === 0 || form.entries.some((e) => !e.content.trim())) out.push("作業");
    if (form.workerNames.length === 0) out.push("人");
    if (form.entries.some((e) => !(parseFloat(e.manDays) > 0)) && form.workerNames.length > 0) out.push("人工");
    return out;
};

// ---- 最近の現場 ----

export interface RecentPattern {
    key: string;
    date: string; // その内容で最後に入力した日
    workSite: string;
    contents: string[];
    workerNames: string[];
    report: StoredReport;
}

// 現場と作業の組み合わせが違う日報を、選んだ日に近い順に並べる（人は、いちばん近い日のもの）
export const getRecentPatterns = (reports: StoredReport[], date: string, limit = 4): RecentPattern[] => {
    const target = parseDate(date).getTime();
    const distance = (r: StoredReport) => Math.abs(parseDate(r.reportDate).getTime() - target);
    const sorted = reports
        .filter((r) => r.reportDate !== date && r.workSite && (r.workEntries ?? []).some((e) => e.content?.trim()))
        .sort((a, b) => distance(a) - distance(b) || a.reportDate.localeCompare(b.reportDate));
    const out = new Map<string, RecentPattern>();
    for (const r of sorted) {
        const contents = r.workEntries.map((e) => e.content?.trim()).filter(Boolean);
        const key = JSON.stringify([r.workSite, contents]);
        if (!out.has(key)) out.set(key, { key, date: r.reportDate, workSite: r.workSite, contents, workerNames: r.workerNames ?? [], report: r });
        if (out.size >= limit) break;
    }
    return [...out.values()];
};

// 最近の現場から、新しい日の入力内容を作る。早出・残業と備考は日ごとに違うので写さない
export const formFromPattern = (pattern: RecentPattern, self: string): ReportFormState => {
    const { form } = formFromReport(pattern.report);
    const workerNames = withSelf(form.workerNames, self);
    const entries = form.entries.filter((e) => e.content.trim());
    const sameCount = workerNames.length === form.workerNames.length;
    return {
        ...form,
        workerNames,
        early: "0",
        late: "0",
        remarks: "",
        entries: sameCount && entries.every((e) => e.manDays) ? entries : autoFill(entries, workerNames.length),
    };
};

// 本人以外の人を、最近一緒に作業した順に並べる（入力欄にすぐ出しておく候補）
export const recentCompanions = (reports: StoredReport[], self: string, limit: number): string[] => {
    const out: string[] = [];
    for (const r of [...reports].sort((a, b) => b.reportDate.localeCompare(a.reportDate))) {
        for (const n of r.workerNames ?? []) {
            if (!(self && isSamePerson(n, self)) && !out.includes(n)) out.push(n);
            if (out.length >= limit) return out;
        }
    }
    return out;
};
