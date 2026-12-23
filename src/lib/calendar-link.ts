import { addDays } from "./dates.ts";

// Googleカレンダーの予定作成画面を開くURL（終日の予定）
export const googleCalendarUrl = (date: string, site: string, contents: string[], workerNames: string[]): string => {
    const compact = (d: string) => d.replace(/-/g, "");
    const workers = workerNames.length > 0 ? `作業員: ${workerNames.join(", ")}\n\n` : "";
    const params = new URLSearchParams({
        action: "TEMPLATE",
        text: `現場: ${site}`,
        dates: `${compact(date)}/${compact(addDays(date, 1))}`,
        details: `${workers}作業内容:\n${contents.join("\n")}`,
    });
    return `https://calendar.google.com/calendar/render?${params}`;
};
