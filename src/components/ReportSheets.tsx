"use client";

import { useMemo, useState } from "react";
import BottomSheet from "./BottomSheet";
import { isSamePerson, siteDisplayName } from "@/lib/monthly-sheet";
import { getSiteContentStats, sortByUsage, type StorageSettings, type StoredReport } from "@/lib/storage";
import { OFFICE_GROUP, normalizeForMatch } from "@/lib/schedule";

const inputClass =
    "h-12 w-full rounded-xl border border-slate-600 bg-slate-800 px-3.5 text-base text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none";
const optionClass =
    "flex min-h-13 w-full items-center justify-between gap-3 rounded-xl bg-slate-800 px-3.5 py-1.5 text-left text-base font-bold text-white active:bg-slate-700";

const groupOf = (value: string) => (value.includes(" - ") ? value.slice(0, value.indexOf(" - ")) : "");

interface SiteProps {
    options: StorageSettings;
    reports: StoredReport[];
    onClose: () => void;
    onPick: (value: string) => void;
    onAdd: (group: string, site: string) => void;
}

// 現場を選ぶ。最近行った順に並べ、一覧にない現場は名前を打ってその場で足せる
export function SiteSheet({ options, reports, onClose, onPick, onAdd }: SiteProps) {
    const [q, setQ] = useState("");
    const groups = options.workSiteGroups.map((g) => g.group);
    const [group, setGroup] = useState(groups.includes(OFFICE_GROUP) ? OFFICE_GROUP : (groups[0] ?? OFFICE_GROUP));

    const sites = useMemo(() => {
        const last = new Map<string, string>();
        for (const r of reports) if (r.reportDate > (last.get(r.workSite) ?? "")) last.set(r.workSite, r.reportDate);
        return options.workSiteGroups
            .flatMap((g) => g.sites.map((s) => `${g.group} - ${s}`))
            .sort((a, b) => (last.get(b) ?? "").localeCompare(last.get(a) ?? ""));
    }, [options.workSiteGroups, reports]);

    const name = q.trim();
    const norm = normalizeForMatch(name);
    const hits = norm ? sites.filter((s) => normalizeForMatch(s).includes(norm)) : sites;
    const exists = sites.some((s) => normalizeForMatch(siteDisplayName(s)) === norm);

    return (
        <BottomSheet title="現場を選ぶ" onClose={onClose}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前を打って探す・新しく足す" aria-label="現場名" className={inputClass} />
            {name && !exists && (
                <div className="space-y-2.5 rounded-xl border border-sky-500/50 p-3">
                    <button type="button" onClick={() => onAdd(group, name)} className="min-h-12 w-full rounded-xl bg-sky-400 px-3 font-extrabold text-slate-900 active:bg-sky-300">
                        「{name}」を追加して使う
                    </button>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm text-slate-300">グループ</span>
                        {Array.from(new Set([...groups, OFFICE_GROUP])).map((g) => (
                            <button
                                key={g}
                                type="button"
                                aria-pressed={g === group}
                                onClick={() => setGroup(g)}
                                className={`min-h-11 rounded-full border px-3.5 text-sm font-semibold ${g === group ? "border-sky-400 text-sky-300" : "border-slate-600 text-slate-300"}`}
                            >
                                {g}
                            </button>
                        ))}
                    </div>
                </div>
            )}
            <div className="space-y-2">
                {hits.map((s) => (
                    <button key={s} type="button" onClick={() => onPick(s)} className={optionClass}>
                        <span className="min-w-0 break-words">{siteDisplayName(s)}</span>
                        <span className="shrink-0 text-sm font-medium text-slate-400">{groupOf(s)}</span>
                    </button>
                ))}
            </div>
        </BottomSheet>
    );
}

interface WorkProps {
    options: StorageSettings;
    reports: StoredReport[];
    workSite: string;
    used: string[]; // もう入れてある作業
    onClose: () => void;
    onPick: (content: string) => void;
}

// 作業を選ぶ。その現場でよくやる作業を先に出し、一覧にない作業は打って入れられる
export function WorkSheet({ options, reports, workSite, used, onClose, onPick }: WorkProps) {
    const [q, setQ] = useState("");
    const { counts, contents } = useMemo(() => {
        const stats = getSiteContentStats(reports, workSite);
        const all = Array.from(new Set([...stats.map((s) => s.content), ...options.workContents]));
        const byAll = sortByUsage(all, reports.flatMap((r) => r.workEntries.map((e) => e.content)));
        const map = new Map(stats.map((s) => [s.content, s.count]));
        return { counts: map, contents: byAll.sort((a, b) => (map.get(b) ?? 0) - (map.get(a) ?? 0)) };
    }, [reports, workSite, options.workContents]);

    const name = q.trim();
    const norm = normalizeForMatch(name);
    const hits = contents.filter((c) => !used.includes(c) && (!norm || normalizeForMatch(c).includes(norm)));

    return (
        <BottomSheet title="作業を選ぶ" onClose={onClose}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="作業を打って探す・そのまま入れる" aria-label="作業内容" className={inputClass} />
            {name && !contents.includes(name) && (
                <button type="button" onClick={() => onPick(name)} className="min-h-12 w-full rounded-xl bg-sky-400 px-3 font-extrabold text-slate-900 active:bg-sky-300">
                    「{name}」を入れる
                </button>
            )}
            <div className="space-y-2">
                {hits.map((c) => (
                    <button key={c} type="button" onClick={() => onPick(c)} className={optionClass}>
                        <span className="min-w-0 break-words">{c}</span>
                        {counts.has(c) && <span className="shrink-0 text-sm font-medium text-slate-400">この現場で{counts.get(c)}日</span>}
                    </button>
                ))}
            </div>
        </BottomSheet>
    );
}

interface PeopleProps {
    roster: string[];
    self: string;
    selected: string[];
    onClose: () => void;
    onChange: (names: string[]) => void;
    onAdd: (name: string) => void;
}

// 一緒に行く人を選ぶ。本人は別に扱うので、一覧には出さない
export function PeopleSheet({ roster, self, selected, onClose, onChange, onAdd }: PeopleProps) {
    const [q, setQ] = useState("");
    const isSelf = (n: string) => !!self && isSamePerson(n, self);
    const names = Array.from(new Set([...roster, ...selected])).filter((n) => !isSelf(n));
    const wide = names.some((n) => n.length > 4);
    const name = q.trim();
    const toggle = (n: string) => onChange(selected.includes(n) ? selected.filter((x) => x !== n) : [...selected, n]);

    return (
        <BottomSheet
            title={self ? "一緒に行く人" : "作業した人"}
            onClose={onClose}
            footer={
                <button type="button" onClick={onClose} className="min-h-14 w-full rounded-2xl bg-sky-400 text-lg font-extrabold text-slate-900 active:bg-sky-300">
                    {selected.length === 0 ? "決定" : selected.every(isSelf) ? "自分だけで決定" : `${selected.length}人で決定`}
                </button>
            }
        >
            <p className="text-sm leading-relaxed text-slate-300">
                {self
                    ? `自分（${self}）${selected.some(isSelf) ? "は入っています。一緒に行く人だけ選びます。" : "は外してあります。"}`
                    : "設定で氏名を登録すると、自分は選ばなくても入ります。"}
            </p>
            <div className={`grid gap-1.5 ${wide ? "grid-cols-3" : "grid-cols-4"}`}>
                {names.map((n) => (
                    <button
                        key={n}
                        type="button"
                        aria-pressed={selected.includes(n)}
                        onClick={() => toggle(n)}
                        className={`min-h-11 rounded-xl border px-0.5 text-[15px] font-semibold ${selected.includes(n) ? "border-sky-400 bg-sky-400 text-slate-900" : "border-slate-600 text-slate-100 active:bg-slate-800"}`}
                    >
                        {n}
                    </button>
                ))}
            </div>
            <div className="flex gap-2">
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="名簿にない人" aria-label="名簿にない人の名前" className={inputClass} />
                <button
                    type="button"
                    disabled={!name}
                    onClick={() => {
                        onAdd(name);
                        setQ("");
                    }}
                    className="min-h-12 shrink-0 rounded-xl border border-slate-600 px-4 font-bold text-slate-100 disabled:opacity-40"
                >
                    足す
                </button>
            </div>
        </BottomSheet>
    );
}
