import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CATS, LETTERS, ar, clock, norm, scoreRound, verdictLabel } from './logic';
import { net, inApp } from './net';

type Phase = 'setup' | 'room' | 'letter' | 'handover' | 'write' | 'waiting' | 'reveal' | 'round' | 'final';

interface P {
    id: number;
    name: string;
    color: string;
}

const COLORS = ['#2f6fbf', '#cf4a35', '#2f7d5a', '#b06a12', '#7a4fa8', '#1f7f8c'];
const mkPlayers = (n: number): P[] => Array.from({ length: n }, (_, i) => ({ id: i, name: `لاعب ${ar(i + 1)}`, color: COLORS[i % COLORS.length] }));
const blankRow = () => Array(CATS.length).fill('') as string[];

export function App() {
    const [phase, setPhase] = useState<Phase>('setup');
    const [players, setPlayers] = useState<P[]>(mkPlayers(3));
    const [rounds, setRounds] = useState(5);
    const [duration, setDuration] = useState(90);
    const [round, setRound] = useState(0);
    const [letter, setLetter] = useState('م');
    const [turn, setTurn] = useState(0);
    const [answers, setAnswers] = useState<Record<number, string[]>>({});
    const [elapsed, setElapsed] = useState<Record<number, number>>({});
    const [flagged, setFlagged] = useState<Record<string, boolean>>({});
    const [scores, setScores] = useState<Record<number, number>>({});
    const [used, setUsed] = useState<Record<number, string[]>>({});
    const [remaining, setRemaining] = useState(90);
    const [count, setCount] = useState(3);
    const [roundPts, setRoundPts] = useState<Record<number, number>>({});
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
    const [mode, setMode] = useState<'local' | 'net'>('local');
    const [role, setRole] = useState<'host' | 'client' | null>(null);
    const [myId, setMyId] = useState(0);
    const [roomName, setRoomName] = useState('غرفة محمد');
    const [roomList, setRoomList] = useState<{ room: string; ip: string; port: number; players: number }[]>([]);
    const [netNote, setNetNote] = useState('');
    const [rowsIn, setRowsIn] = useState<Record<number, boolean>>({});
    const S = useRef<any>({});
    S.current = { mode, role, myId, players, answers, elapsed, letter, duration, round, rounds, remaining, used };

    const live = useRef({ phase, turn, remaining, duration, players });
    live.current = { phase, turn, remaining, duration, players };

    function submitTurn() {
        if (mode === 'net') {
            const st = S.current;
            const words = st.answers[st.myId] || [];
            const ms = st.duration - Math.max(0, st.remaining);
            setElapsed((e) => ({ ...e, [st.myId]: ms }));
            setRowsIn((r) => ({ ...r, [st.myId]: true }));
            if (st.role === 'client') net.send({ t: 'row', id: st.myId, words, ms });
            setPhase('waiting');
            return;
        }
        const { turn: t, remaining: r, duration: d, players: ps } = live.current;
        const p = ps[t];
        if (!p) return;
        setElapsed((e) => ({ ...e, [p.id]: d - Math.max(0, r) }));
        if (t + 1 < ps.length) {
            setTurn(t + 1);
            setRemaining(d);
            setPhase('handover');
        } else {
            setPhase('reveal');
        }
    }

    function asPlayers(list: any[]): P[] {
        return (list || []).map((p: any) => ({ id: Number(p.id), name: String(p.name || 'لاعب'), color: COLORS[Number(p.id) % COLORS.length] }));
    }

    function finishRound() {
        const st = S.current;
        const res = scoreRound({ answers: st.answers, players: st.players.map((p: P) => p.id), letter: st.letter, flagged: {}, used: st.used, elapsed: st.elapsed });
        setRoundPts(res.pts);
        net.send({ t: 'reveal', answers: st.answers, elapsed: st.elapsed });
        setPhase('reveal');
    }

    async function createRoom() {
        setNetNote('');
        try {
            const r = await net.host(roomName);
            net.myId = '0';
            setRole('host');
            setMyId(0);
            setPlayers([{ id: 0, name: roomName || 'لاعب ١', color: COLORS[0] }]);
            setNetNote(inApp() ? `الغرفة شغالة · ${r.ip || ''}` : 'وضع تجربة على نفس الجهاز');
            setPhase('room');
        } catch (e: any) {
            setNetNote('مش قادر أعمل غرفة: ' + String(e?.message || e));
        }
    }

    async function findRooms() {
        setNetNote('بندوّر…');
        try {
            const list = await net.discover(4000);
            setRoomList(list);
            setNetNote(list.length ? '' : 'مفيش غرف ظاهرة — اتأكد إن صاحب الغرفة فاتح اللعبة على نفس الشبكة');
        } catch (e: any) {
            setNetNote('مش قادر أدوّر: ' + String(e?.message || e));
        }
    }

    async function joinRoom(r: { ip: string; port: number; room: string }) {
        try {
            setRole('client');
            await net.join(r.ip, r.port);
            net.send({ t: 'hi', name: roomName || 'لاعب' });
            setNetNote('داخل الغرفة…');
        } catch (e: any) {
            setNetNote('مش قادر أدخل: ' + String(e?.message || e));
        }
    }

    function startNetRound(nextRound: number) {
        const pool = LETTERS.filter((l) => l !== letter);
        const l = pool[Math.floor(Math.random() * pool.length)];
        const blank: Record<number, string[]> = {};
        players.forEach((p) => (blank[p.id] = blankRow()));
        setLetter(l);
        setAnswers(blank);
        setElapsed({});
        setFlagged({});
        setRowsIn({});
        setRemaining(duration);
        setRound(nextRound);
        setTurn(Math.max(0, players.findIndex((p) => p.id === myId)));
        net.send({ t: 'round', letter: l, duration, round: nextRound, rounds, players: players.map((p) => ({ id: p.id, name: p.name })) });
        setPhase('write');
    }

    useEffect(() => {
        const off = net.on((m: any) => {
            const st = S.current;
            if (m.t === 'hi' && st.role === 'host') {
                const id = st.players.length;
                const next = [...st.players, { id, name: String(m.name || 'لاعب'), color: COLORS[id % COLORS.length] }];
                setPlayers(next);
                net.send({ t: 'room', players: next.map((p: P) => ({ id: p.id, name: p.name })), you: id });
                setNetNote(`${m.name} دخل الغرفة`);
            }
            if (m.t === 'room' && st.role === 'client') {
                setPlayers(asPlayers(m.players));
                if (typeof m.you === 'number') setMyId(Number(m.you));
                setPhase('room');
            }
            if (m.t === 'round') {
                const list = asPlayers(m.players);
                setPlayers(list);
                setLetter(String(m.letter));
                setDuration(Number(m.duration));
                setRound(Number(m.round));
                setRounds(Number(m.rounds));
                const blank: Record<number, string[]> = {};
                list.forEach((p) => (blank[p.id] = blankRow()));
                setAnswers(blank);
                setElapsed({});
                setFlagged({});
                setRowsIn({});
                setRemaining(Number(m.duration));
                setTurn(Math.max(0, list.findIndex((p) => p.id === st.myId)));
                setPhase('write');
            }
            if (m.t === 'row' && st.role === 'host') {
                setAnswers((a) => ({ ...a, [m.id]: m.words }));
                setElapsed((e) => ({ ...e, [m.id]: Number(m.ms || 0) }));
                setRowsIn((r) => ({ ...r, [m.id]: true }));
            }
            if (m.t === 'reveal') {
                setAnswers(m.answers || {});
                setElapsed(m.elapsed || {});
                setPhase('reveal');
            }
            if (m.t === 'roundpts') {
                setScores(m.scores || {});
                setRoundPts(m.roundPts || {});
                setRound(Number(m.round));
                setPhase('round');
            }
            if (m.t === 'final') {
                setScores(m.scores || {});
                setRoundPts(m.roundPts || {});
                setPhase('final');
            }
        });
        return off;
    }, []);

    useEffect(() => {
        if (mode !== 'net' || role !== 'host' || phase !== 'waiting') return;
        const ids = players.map((p) => p.id);
        if (!ids.length) return;
        if (ids.every((id) => rowsIn[id])) {
            const t = setTimeout(finishRound, 80);
            return () => clearTimeout(t);
        }
    }, [rowsIn, phase, mode, role, players]);

    useEffect(() => {
        if (phase !== 'write') return;
        if (remaining <= 0) {
            submitTurn();
            return;
        }
        const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
        return () => clearTimeout(t);
    }, [phase, remaining]);

    useEffect(() => {
        if (phase !== 'letter') return;
        if (count <= 0) {
            setTurn(0);
            setRemaining(duration);
            setPhase('handover');
            return;
        }
        const t = setTimeout(() => setCount((c) => c - 1), 700);
        return () => clearTimeout(t);
    }, [phase, count, duration]);

    function startRound() {
        const pool = LETTERS.filter((l) => l !== letter);
        const l = pool[Math.floor(Math.random() * pool.length)];
        const blank: Record<number, string[]> = {};
        players.forEach((p) => (blank[p.id] = blankRow()));
        setLetter(l);
        setAnswers(blank);
        setElapsed({});
        setFlagged({});
        setCount(3);
        setTurn(0);
        setRemaining(duration);
        setPhase('letter');
    }

    const result = useMemo(
        () => scoreRound({ answers, players: players.map((p) => p.id), letter, flagged, used, elapsed }),
        [answers, players, letter, flagged, used, elapsed],
    );

    function toggleFlag(pid: number, ci: number) {
        const w = result.words[`${pid}:${ci}`];
        if (!w || w.verdict === 'empty' || w.verdict === 'letter' || w.verdict === 'repeat') return;
        setFlagged((f) => ({ ...f, [`${pid}:${ci}`]: !f[`${pid}:${ci}`] }));
    }

    function commit() {
        const next = { ...scores };
        players.forEach((p) => (next[p.id] = (next[p.id] || 0) + (result.pts[p.id] || 0)));
        setScores(next);
        setRoundPts(result.pts);
        const u = { ...used };
        players.forEach((p) => {
            const set = new Set(u[p.id] || []);
            (answers[p.id] || []).forEach((w) => {
                const n = norm(w);
                if (n && n[0] === letter) set.add(n);
            });
            u[p.id] = [...set];
        });
        setUsed(u);
        const last = round + 1 >= rounds;
        if (mode === 'net') {
            net.send(last ? { t: 'final', scores: next, roundPts: result.pts } : { t: 'roundpts', scores: next, roundPts: result.pts, round: round + 1 });
        }
        setPhase(last ? 'final' : 'round');
    }

    function reset() {
        if (mode === 'net') {
            setScores({});
            setRoundPts({});
            setRound(0);
            setPhase('room');
            return;
        }
        setScores({});
        setUsed({});
        setRound(0);
        setRoundPts({});
        setAnswers({});
        setPhase('setup');
    }

    function addPlayer() {
        const id = Math.max(-1, ...players.map((p) => p.id)) + 1;
        setPlayers([...players, { id, name: `لاعب ${ar(players.length + 1)}`, color: COLORS[players.length % COLORS.length] }]);
    }

    const me = players[turn];
    const myRow = me ? answers[me.id] || blankRow() : blankRow();

    let body: React.ReactNode = null;

    if (phase === 'setup') {
        body = (
            <div className="k-setup">
                <div className="k-brand">
                    <div className="k-logo">اسم حيوان نبات جماد</div>
                    <div className="k-sub">كشكول · من ٢ لـ٦ على موبايل واحد</div>
                </div>

                <div className="k-secrow">
                    <div className="k-sec">الطريقة</div>
                    <div className="k-seg">
                        <button className={'k-segb' + (mode === 'local' ? ' on' : '')} onClick={() => { setMode('local'); net.stop(); setRole(null); setPhase('setup'); }}>
                            موبايل واحد
                        </button>
                        <button className={'k-segb' + (mode === 'net' ? ' on' : '')} onClick={() => setMode('net')}>
                            هوت سبوت
                        </button>
                    </div>
                </div>

                {mode === 'net' ? (
                    <div className="k-names">
                        <div className="k-namerow">
                            <span className="k-dot" style={{ background: COLORS[0] }} />
                            <input className="k-nameinput" value={roomName} maxLength={16} onChange={(e) => setRoomName(e.target.value)} placeholder="اسمك أو اسم الغرفة" />
                        </div>
                        <div className="k-seg" style={{ marginRight: 0 }}>
                            <button className="k-segb on" onClick={createRoom}>اعمل غرفة</button>
                            <button className="k-segb" onClick={findRooms}>دوّر على غرفة</button>
                        </div>
                        {roomList.length ? (
                            <div className="k-names">
                                {roomList.map((r, i) => (
                                    <button className="k-add" key={i} onClick={() => joinRoom(r)}>
                                        {r.room} · {ar(r.players)} لاعبين
                                    </button>
                                ))}
                            </div>
                        ) : null}
                        {netNote ? <div className="k-rules">{netNote}</div> : null}
                        {!inApp() ? <div className="k-rules">الهوت سبوت بيشتغل جوه التطبيق بس — في المتصفح ده وضع تجربة.</div> : null}
                    </div>
                ) : null}

                {mode === 'local' ? <div className="k-sec">اللاعبين</div> : null}
                {mode === 'local' ? <div className="k-names">
                    {players.map((p) => (
                        <div className="k-namerow" key={p.id}>
                            <span className="k-dot" style={{ background: p.color }} />
                            <input
                                className="k-nameinput"
                                value={p.name}
                                maxLength={12}
                                onChange={(e) => setPlayers(players.map((q) => (q.id === p.id ? { ...q, name: e.target.value } : q)))}
                            />
                            {players.length > 2 ? (
                                <button className="k-mini" onClick={() => setPlayers(players.filter((q) => q.id !== p.id))} aria-label="شيل اللاعب">
                                    ×
                                </button>
                            ) : null}
                        </div>
                    ))}
                </div> : null}
                {mode === 'local' && players.length < 6 ? (
                    <button className="k-add" onClick={addPlayer}>
                        + ضيف لاعب
                    </button>
                ) : null}

                <div className="k-secrow">
                    <div className="k-sec">اللفات</div>
                    <div className="k-seg">
                        {[3, 5, 7].map((n) => (
                            <button key={n} className={'k-segb' + (rounds === n ? ' on' : '')} onClick={() => setRounds(n)}>
                                {ar(n)}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="k-secrow">
                    <div className="k-sec">الوقت</div>
                    <div className="k-seg">
                        {[60, 90, 120].map((n) => (
                            <button key={n} className={'k-segb' + (duration === n ? ' on' : '')} onClick={() => setDuration(n)}>
                                {n === 120 ? 'دقيقتين' : `${ar(n)} ث`}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="k-catsline">الخانات: {CATS.join(' · ')}</div>
                <div className="k-rules">متفردة ١٠ · مكررة ٥ · غلط ٠ · خانة كاملة +١٠ · أسرع واحد +٥</div>

                {mode === 'local' ? (
                    <button className="k-btn k-btn-big" onClick={() => { setRound(0); setScores({}); setUsed({}); startRound(); }}>
                        يلا نبدأ
                    </button>
                ) : null}
            </div>
        );
    } else if (phase === 'room') {
        body = (
            <div className="k-setup">
                <div className="k-brand">
                    <div className="k-logo">{role === 'host' ? 'الغرفة' : 'استنى صاحب الغرفة'}</div>
                    <div className="k-sub">{roomName}</div>
                </div>
                <div className="k-sec">اللاعبين ({ar(players.length)})</div>
                <div className="k-names">
                    {players.map((p) => (
                        <div className="k-namerow" key={p.id}>
                            <span className="k-dot" style={{ background: p.color }} />
                            <span className="k-nameinput" style={{ paddingTop: 2 }}>{p.name}</span>
                        </div>
                    ))}
                </div>
                {netNote ? <div className="k-rules">{netNote}</div> : null}
                <div className="k-rules">{role === 'host' ? 'خلي الباقي يدخلوا من «دوّر على غرفة»' : 'لما الكل يدخل، صاحب الغرفة بيبدأ'}</div>
                {role === 'host' ? (
                    <button className="k-btn k-btn-big" disabled={players.length < 2} onClick={() => { setRound(0); setScores({}); setUsed({}); startNetRound(0); }}>
                        {players.length < 2 ? 'مستنيين لاعب تاني' : 'يلا نبدأ'}
                    </button>
                ) : null}
                <button className="k-add" onClick={() => { net.stop(); setRole(null); setPhase('setup'); }}>
                    خروج
                </button>
            </div>
        );
    } else if (phase === 'waiting') {
        body = (
            <div className="k-setup">
                <div className="k-brand">
                    <div className="k-logo">تم التسليم</div>
                    <div className="k-sub">مستنيين باقي اللاعبين…</div>
                </div>
                <div className="k-names">
                    {players.map((p) => (
                        <div className="k-namerow" key={p.id}>
                            <span className="k-dot" style={{ background: rowsIn[p.id] ? '#2f7d5a' : '#ded2b4' }} />
                            <span className="k-nameinput" style={{ paddingTop: 2 }}>{p.name}</span>
                            <span className="k-sec">{rowsIn[p.id] ? 'سلّم' : 'لسه'}</span>
                        </div>
                    ))}
                </div>
            </div>
        );
    } else if (phase === 'letter') {
        body = (
            <div className="k-boardwrap">
                <div className="k-board">
                    <div className="k-boardtop">
                        اللفة {ar(round + 1)} من {ar(rounds)}
                    </div>
                    <div className="k-chalklabel">الحرف</div>
                    <div className="k-glyph">{letter}</div>
                    <div className="k-count">{count > 0 ? ar(count) : '·'}</div>
                    <div className="k-boardfoot">استعدوا…</div>
                </div>
            </div>
        );
    } else if (phase === 'handover') {
        body = (
            <div className="k-hand">
                <div className="k-handtop">
                    اللفة {ar(round + 1)} من {ar(rounds)}
                </div>
                <div className="k-handcard">
                    <span className="k-dot k-dot-big" style={{ background: me?.color }} />
                    <div className="k-handname">خد الموبايل يا {me?.name}</div>
                    <div className="k-handhint">
                        حرف «{letter}» · {ar(CATS.length)} خانات · {clock(duration)}
                    </div>
                    <button className="k-btn" onClick={() => setPhase('write')}>
                        يلا نكتب
                    </button>
                </div>
                <div className="k-handfoot">اكتب لوحدك — الباقي ميشوفوش</div>
            </div>
        );
    } else if (phase === 'write') {
        body = (
            <div className="k-write">
                <header className="k-wtop">
                    <div className="k-lettercard">
                        <span className="k-lc-label">الحرف</span>
                        <span className="k-lc-glyph">{letter}</span>
                    </div>
                    <div className="k-wmid">
                        <div className="k-round">
                            اللفة {ar(round + 1)} من {ar(rounds)}
                        </div>
                        <div className="k-hint">{me?.name} · كلمة واحدة في كل خانة</div>
                    </div>
                    <div className="k-timer">
                        <div className="k-tnum">{clock(remaining)}</div>
                        <div className="k-tbar">
                            <i style={{ width: `${Math.max(0, Math.min(100, (remaining / duration) * 100))}%` }} />
                        </div>
                    </div>
                </header>

                <div className="k-rows">
                    {CATS.map((cat, ci) => (
                        <label className={'k-row' + (myRow[ci] && myRow[ci].trim() ? ' filled' : '')} key={cat}>
                            <span className="k-cat">{cat}</span>
                            <input
                                ref={(el) => {
                                    inputRefs.current[ci] = el;
                                }}
                                className="k-in"
                                value={myRow[ci] || ''}
                                placeholder="اكتب هنا"
                                onChange={(e) => {
                                    const v = e.target.value;
                                    setAnswers((a) => ({ ...a, [me.id]: myRow.map((w, i) => (i === ci ? v : w)) }));
                                }}
                                onKeyDown={(e) => {
                                    if (e.key !== 'Enter') return;
                                    e.preventDefault();
                                    const nx = inputRefs.current.slice(ci + 1).find((x) => x);
                                    if (nx) nx.focus();
                                    else (e.target as HTMLInputElement).blur();
                                }}
                            />
                            {myRow[ci] && myRow[ci].trim() ? <span className="k-tick">✓</span> : null}
                        </label>
                    ))}
                </div>

                <footer className="k-foot">
                    <div className="k-prog">
                        {ar(myRow.filter((w) => w.trim()).length)} من {ar(CATS.length)} خانات
                    </div>
                    <button className="k-btn" onClick={submitTurn}>
                        سلّم
                    </button>
                </footer>
            </div>
        );
    } else if (phase === 'reveal') {
        body = (
            <div className="k-reveal">
                <div className="k-rhead">
                    <div className="k-rtitle">الكشف — حرف «{letter}»</div>
                    <div className="k-rhint">اضغطوا على أي كلمة غلط</div>
                </div>
                <div className="k-scroll">
                    {players.map((p) => (
                        <div className="k-pcard" key={p.id}>
                            <div className="k-phead">
                                <span className="k-dot" style={{ background: p.color }} />
                                <span className="k-pname">{p.name}</span>
                                <b className="k-ppts">{ar(result.pts[p.id] || 0)}</b>
                            </div>
                            <div className="k-chips">
                                {CATS.map((cat, ci) => {
                                    const w = result.words[`${p.id}:${ci}`];
                                    const txt = ((answers[p.id] || [])[ci] || '').trim();
                                    const locked = !w || w.verdict === 'empty' || w.verdict === 'letter' || w.verdict === 'repeat';
                                    return (
                                        <button
                                            key={cat}
                                            className={'k-chip v-' + (w ? w.verdict : 'empty')}
                                            onClick={() => toggleFlag(p.id, ci)}
                                            disabled={locked}
                                            title={w ? verdictLabel[w.verdict] : ''}
                                        >
                                            <span className="k-chipcat">{cat}</span>
                                            <span className="k-chipword">{txt || '—'}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
                <footer className="k-foot">
                    <div className="k-prog">اضغطوا لتصحيح أي كلمة</div>
                    <button className="k-btn" onClick={commit}>
                        كمّل للنقاط
                    </button>
                </footer>
            </div>
        );
    } else if (phase === 'round') {
        body = (
            <div className="k-roundview">
                <div className="k-rtitle">نقاط اللفة {ar(round + 1)}</div>
                <div className="k-scroll">
                    {players.map((p) => {
                        const b = result.bonus[p.id];
                        return (
                            <div className="k-scorerow" key={p.id}>
                                <span className="k-dot" style={{ background: p.color }} />
                                <span className="k-sname">{p.name}</span>
                                <span className="k-sadd">+{ar(roundPts[p.id] || 0)}</span>
                                <b className="k-stotal">{ar(scores[p.id] || 0)}</b>
                                <span className="k-sbonus">{b && b.full ? 'كاملة ' : ''}{b && b.speed ? 'أسرع' : ''}</span>
                            </div>
                        );
                    })}
                </div>
                <footer className="k-foot">
                    <div className="k-prog">
                        فاضل {ar(Math.max(0, rounds - round - 1))} لفات
                    </div>
                    {mode === 'net' && role !== 'host' ? (
                        <div className="k-prog">مستنيين صاحب الغرفة يبدأ اللفة الجاية</div>
                    ) : (
                        <button className="k-btn" onClick={() => { if (mode === 'net') startNetRound(round + 1); else { setRound(round + 1); startRound(); } }}>
                            اللفة الجاية
                        </button>
                    )}
                </footer>
            </div>
        );
    } else {
        const sorted = [...players].sort((a, b) => (scores[b.id] || 0) - (scores[a.id] || 0));
        const win = sorted[0];
        const top = Math.max(1, scores[win?.id] || 1);
        body = (
            <div className="k-final">
                <div className="k-stamp">النتيجة النهائية</div>
                <div className="k-winner">{win?.name} كسب</div>
                <div className="k-wpts">{ar(scores[win?.id] || 0)} نقطة</div>
                <div className="k-scroll">
                    {sorted.map((p, i) => (
                        <div className="k-standrow" key={p.id}>
                            <span className="k-srank">{ar(i + 1)}</span>
                            <span className="k-sname">{p.name}</span>
                            <span className="k-sbar">
                                <i style={{ width: `${((scores[p.id] || 0) / top) * 100}%`, background: p.color }} />
                            </span>
                            <b className="k-stotal">{ar(scores[p.id] || 0)}</b>
                        </div>
                    ))}
                </div>
                <footer className="k-foot">
                    <div className="k-prog">
                        {ar(rounds)} لفات · {ar(players.length)} لاعبين
                    </div>
                    <button className="k-btn" onClick={reset}>
                        العبوا تاني
                    </button>
                </footer>
            </div>
        );
    }

    return (
        <div className="k-app">
            <div className="k-phone">{body}</div>
        </div>
    );
}
