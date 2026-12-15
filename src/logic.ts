// قواعد اللعبة — دوال نقيّة من غير واجهة

export const CATS = ['اسم', 'حيوان', 'نبات', 'جماد', 'بلاد', 'أكلة', 'مهنة'] as const;
export const LETTERS = ['ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش', 'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];

export const ar = (v: number | string) => String(v).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[+d]);

export const norm = (s: string) =>
  s
    .trim()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');

export type Verdict = 'ok' | 'shared' | 'empty' | 'letter' | 'repeat' | 'wrong';

export interface WordOut {
  verdict: Verdict;
  points: number;
}

export interface RoundOut {
  words: Record<string, WordOut>;
  pts: Record<number, number>;
  base: Record<number, number>;
  bonus: Record<number, { full: boolean; speed: boolean }>;
}

const key = (pid: number, ci: number) => `${pid}:${ci}`;

export function scoreRound(args: {
  answers: Record<number, string[]>;
  players: number[];
  letter: string;
  flagged: Record<string, boolean>;
  used: Record<number, string[]>;
  elapsed: Record<number, number>;
}): RoundOut {
  const { answers, players, letter, flagged, used, elapsed } = args;
  const words: Record<string, WordOut> = {};

  // عدّ الكلمات المتكررة بين اللاعبين في نفس الخانة
  const counts: Record<string, number> = {};
  for (const pid of players) {
    const row = answers[pid] || [];
    CATS.forEach((_, ci) => {
      const n = norm(row[ci] || '');
      if (!n) return;
      const k = `${ci}|${n}`;
      counts[k] = (counts[k] || 0) + 1;
    });
  }

  const base: Record<number, number> = {};
  for (const pid of players) {
    const row = answers[pid] || [];
    const history = new Set((used[pid] || []).map(norm));
    let sum = 0;
    CATS.forEach((_, ci) => {
      const raw = (row[ci] || '').trim();
      const n = norm(raw);
      let verdict: Verdict;
      let points = 0;
      if (!n) verdict = 'empty';
      else if (n[0] !== letter) verdict = 'letter';
      else if (history.has(n)) verdict = 'repeat';
      else if (flagged[key(pid, ci)]) verdict = 'wrong';
      else if ((counts[`${ci}|${n}`] || 0) > 1) {
        verdict = 'shared';
        points = 5;
      } else {
        verdict = 'ok';
        points = 10;
      }
      sum += points;
      words[key(pid, ci)] = { verdict, points };
    });
    base[pid] = sum;
  }

  // بونص الخانة الكاملة، وبونص السرعة لأسرع واحد سلّم وكل خاناته سليمة
  const full: Record<number, boolean> = {};
  for (const pid of players) {
    full[pid] = CATS.every((_, ci) => {
      const w = words[key(pid, ci)];
      return w && (w.verdict === 'ok' || w.verdict === 'shared');
    });
  }
  const sweepers = players.filter((pid) => full[pid]);
  let fastest: number | null = null;
  for (const pid of sweepers) {
    if (fastest === null || (elapsed[pid] ?? 1e9) < (elapsed[fastest] ?? 1e9)) fastest = pid;
  }

  const pts: Record<number, number> = {};
  const bonus: Record<number, { full: boolean; speed: boolean }> = {};
  for (const pid of players) {
    const isSpeed = fastest === pid;
    const b = (full[pid] ? 10 : 0) + (isSpeed ? 5 : 0);
    pts[pid] = base[pid] + b;
    bonus[pid] = { full: !!full[pid], speed: isSpeed };
  }

  return { words, pts, base, bonus };
}

export const verdictLabel: Record<Verdict, string> = {
  ok: 'متفردة',
  shared: 'مكررة',
  empty: 'فاضية',
  letter: 'مش على الحرف',
  repeat: 'استخدمتها قبل كده',
  wrong: 'غلط',
};

export function clock(sec: number) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${ar(m)}:${ar(String(r).padStart(2, '0'))}`;
}
