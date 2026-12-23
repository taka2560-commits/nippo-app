"use client";

import VoiceInputButton from "./VoiceInputButton";
import { addDays, formatShortDate } from "@/lib/dates";
import { newMaterial, updateEntry, type FormMaterial, type ReportFormState } from "@/lib/report-form";
import { sortByUsage, type StorageSettings, type StoredReport } from "@/lib/storage";

export interface BulkState {
    enabled: boolean;
    endDate: string;
    skipWeekends: boolean;
}

interface Props {
    form: ReportFormState;
    setForm: (form: ReportFormState) => void;
    options: StorageSettings;
    reports: StoredReport[];
    date: string;
    bulk: BulkState;
    setBulk: (bulk: BulkState) => void;
    bulkPlan: { targets: string[]; skipped: string[]; tooLong: boolean };
    maxBulkDays: number;
    onSavePreset?: () => void;
    onDelete?: () => void;
}

const field = "h-12 w-full rounded-xl border border-slate-600 bg-slate-800 px-3 text-base text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none";
const label = "mb-1.5 block text-sm font-semibold text-slate-300";

// 毎日は使わない項目：場所と人工・材料・備考・まとめて登録など
export default function ReportDetails({ form, setForm, options, reports, date, bulk, setBulk, bulkPlan, maxBulkDays, onSavePreset, onDelete }: Props) {
    const locations = sortByUsage(options.locationOptions, reports.flatMap((r) => r.workEntries.map((e) => e.location)));
    const materials = sortByUsage(options.materialOptions, reports.flatMap((r) => (r.materials ?? []).map((m) => m.name)));
    const setMaterial = (id: number, patch: Partial<FormMaterial>) =>
        setForm({ ...form, materials: form.materials.map((m) => (m.id === id ? { ...m, ...patch } : m)) });

    return (
        <div className="space-y-5 rounded-2xl border border-slate-700 p-3.5">
            {form.entries.map((e, i) => (
                <div key={e.id} className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2.5">
                    <label>
                        <span className={label}>{form.entries.length > 1 ? `作業${i + 1}の場所` : "場所"}</span>
                        <input
                            value={e.location}
                            onChange={(ev) => setForm(updateEntry(form, e.id, { location: ev.target.value }))}
                            list="location-options"
                            placeholder="A棟 など"
                            className={field}
                        />
                    </label>
                    <label>
                        <span className={label}>人工</span>
                        <select value={e.manDays} onChange={(ev) => setForm(updateEntry(form, e.id, { manDays: ev.target.value }))} className={field}>
                            {!options.manDayOptions.includes(e.manDays) && <option value={e.manDays}>{e.manDays || "未入力"}</option>}
                            {options.manDayOptions.map((o) => (
                                <option key={o} value={o}>{o}</option>
                            ))}
                        </select>
                    </label>
                </div>
            ))}
            <datalist id="location-options">{locations.map((o) => <option key={o} value={o} />)}</datalist>

            <div>
                <span className={label}>材料・リース</span>
                <div className="space-y-2">
                    {form.materials.map((m) => (
                        <div key={m.id} className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] items-center gap-2">
                            <input value={m.name} onChange={(e) => setMaterial(m.id, { name: e.target.value })} list="material-options" placeholder="材料名" aria-label="材料名" className={field} />
                            <input value={m.quantity} onChange={(e) => setMaterial(m.id, { quantity: e.target.value })} type="number" min="1" max="99" aria-label="数量" className={`${field} text-center`} />
                            <button type="button" onClick={() => setForm({ ...form, materials: form.materials.filter((x) => x.id !== m.id) })} className="min-h-11 px-1.5 text-sm font-semibold text-slate-300">
                                外す
                            </button>
                        </div>
                    ))}
                    <button type="button" onClick={() => setForm({ ...form, materials: [...form.materials, newMaterial()] })} className="min-h-11 w-full rounded-xl border border-dashed border-slate-600 text-[15px] font-semibold text-slate-100">
                        材料を足す
                    </button>
                </div>
                <datalist id="material-options">{materials.map((o) => <option key={o} value={o} />)}</datalist>
            </div>

            <div>
                <div className="mb-1.5 flex items-center justify-between">
                    <label htmlFor="remarks" className="text-sm font-semibold text-slate-300">備考</label>
                    <VoiceInputButton onText={(t) => setForm({ ...form, remarks: form.remarks && !form.remarks.endsWith("\n") ? `${form.remarks}\n${t}` : form.remarks + t })} />
                </div>
                <textarea id="remarks" value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} rows={3} placeholder="雨天のため午後中止 など" className={`${field} h-auto resize-none py-2.5`} />
            </div>

            <div>
                <label className="flex min-h-11 items-center gap-3 text-[15px] font-semibold text-slate-100">
                    <input
                        type="checkbox"
                        checked={bulk.enabled}
                        onChange={(e) => setBulk({ ...bulk, enabled: e.target.checked, endDate: bulk.endDate > date ? bulk.endDate : addDays(date, 1) })}
                        className="h-5 w-5 accent-sky-400"
                    />
                    同じ内容をほかの日にも入れる
                </label>
                {bulk.enabled && (
                    <div className="mt-2 space-y-2.5">
                        <label className="flex items-center gap-2 text-[15px] text-slate-200">
                            <span className="shrink-0">{formatShortDate(date)}から</span>
                            <input
                                type="date"
                                value={bulk.endDate}
                                min={addDays(date, 1)}
                                max={addDays(date, maxBulkDays)}
                                onChange={(e) => setBulk({ ...bulk, endDate: e.target.value })}
                                aria-label="終了日"
                                className={`${field} [color-scheme:dark]`}
                            />
                        </label>
                        <label className="flex min-h-11 items-center gap-3 text-[15px] text-slate-200">
                            <input type="checkbox" checked={bulk.skipWeekends} onChange={(e) => setBulk({ ...bulk, skipWeekends: e.target.checked })} className="h-5 w-5 accent-sky-400" />
                            土日を除く
                        </label>
                        <p className="text-sm leading-relaxed text-slate-300">
                            {bulkPlan.tooLong
                                ? `まとめて入れられるのは${maxBulkDays}日先までです。`
                                : bulkPlan.targets.length > 0
                                  ? `一緒に入れる日：${bulkPlan.targets.map(formatShortDate).join("、")}`
                                  : "一緒に入れる日がありません。終了日を選んでください。"}
                            {bulkPlan.skipped.length > 0 && <span className="block">入力済み・休みなので飛ばす日：{bulkPlan.skipped.map(formatShortDate).join("、")}</span>}
                        </p>
                    </div>
                )}
            </div>

            {onSavePreset && (
                <button type="button" onClick={onSavePreset} className="min-h-11 w-full text-left text-[15px] font-semibold text-sky-400">
                    この現場と人を、組み合わせとして登録する
                </button>
            )}
            {onDelete && (
                <button type="button" onClick={onDelete} className="min-h-11 w-full text-left text-[15px] font-semibold text-red-300">
                    この日の日報を削除する
                </button>
            )}
        </div>
    );
}
