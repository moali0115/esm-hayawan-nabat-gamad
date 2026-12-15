import { CATS, known, norm } from './words';
export { CATS, norm };

export const LETTERS = 'ابتثجحخدذرزسشصضطظعغفقكلمنهوي'.split('');

export const ar = (v: number | string) => String(v).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

export const clock = (s: number) => {
    const m = Math.floor(Math.max(0, s) / 60);
    const r = Math.max(0, s) % 60;
    return `${ar(m)}:${ar(String(r).padStart(2, '0'))}`;
};

export type Verdict = 'ok' | 'shared' | 'empty' | 'letter' | 'repeat' | 'unknown';

export interface RowIn {
    id: number;
    name: string;
    words: string[];
    done: boolean;
    ms: number;
}

export interface JudgedWord {
    word: string;
    verdict: Verdict;
    pts: number;
}

export interface JudgedRow {
    id: number;
    name: string;
    words: JudgedWord[];
    total: number;
}

export interface Judgement {
    rows: JudgedRow[];
    best: number;
}

const PTS: Record<Verdict, number> = { ok: 10, shared: 5, empty: 0, letter: 0, repeat: 0, unknown: 0 };

// الكمبيوتر هو الحكم: الحرف، التكرار، الفراغ، وقاموس كل خانة.
export function judge(rows: RowIn[], letter: string): Judgement {
    const L = norm(letter);
    const seen: Record<number, Set<string>> = {};
    const counts: Record<string, number> = {};

    rows.forEach((r) => {
        seen[r.id] = new Set();
        r.words.forEach((w, ci) => {
            const n = norm(w);
            if (!n) return;
            if (n[0] !== L) return;
            if (!known(CATS[ci], w)) return;
            if (seen[r.id].has(n)) return;
            seen[r.id].add(n);
            const key = `${ci}:${n}`;
            counts[key] = (counts[key] || 0) + 1;
        });
    });

    const out: JudgedRow[] = rows.map((r) => {
        const mine = new Set<string>();
        const words: JudgedWord[] = r.words.map((w, ci) => {
            const n = norm(w);
            if (!n) return { word: '', verdict: 'empty', pts: 0 };
            if (n[0] !== L) return { word: w, verdict: 'letter', pts: 0 };
            if (mine.has(n)) return { word: w, verdict: 'repeat', pts: 0 };
            mine.add(n);
            if (!known(CATS[ci], w)) return { word: w, verdict: 'unknown', pts: 0 };
            const verdict: Verdict = (counts[`${ci}:${n}`] || 0) > 1 ? 'shared' : 'ok';
            return { word: w, verdict, pts: PTS[verdict] };
        });
        return { id: r.id, name: r.name, words, total: words.reduce((a, x) => a + x.pts, 0) };
    });

    const best = out.reduce((a, r) => Math.max(a, r.total), 0);
    return { rows: out, best };
}

export const verdictLabel: Record<Verdict, string> = {
    ok: 'صح',
    shared: 'مكررة',
    empty: '',
    letter: 'حرف غلط',
    repeat: 'مكررة منك',
    unknown: 'مش معروفة',
};
