import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CATS, LETTERS, ar, clock, judge, verdictLabel } from './logic';
import type { RowIn, Verdict } from './logic';
import { net, inApp } from './net';
import { sfx } from './sfx';

type Phase = 'setup' | 'room' | 'play' | 'waiting' | 'result';

interface P {
    id: number;
    name: string;
    color: string;
}

const COLORS = ['#2f6fbf', '#cf4a35', '#2f7d5a', '#b06a12', '#7a4fa8', '#1f7f8c'];
const blankRow = () => Array(CATS.length).fill('') as string[];
const asPlayers = (list: any[]): P[] =>
    (list || []).map((p: any) => ({ id: Number(p.id), name: String(p.name || 'لاعب'), color: COLORS[Number(p.id) % COLORS.length] }));

export function App() {
    const [phase, setPhase] = useState<Phase>('setup');
    const [role, setRole] = useState<'host' | 'client' | null>(null);
    const [myId, setMyId] = useState(0);
    const [myName, setMyName] = useState('لاعب');
    const [players, setPlayers] = useState<P[]>([]);
    const [roomList, setRoomList] = useState<{ room: string; ip: string; port: number; players: number }[]>([]);
    const [note, setNote] = useState('');

    const [letter, setLetter] = useState('م');
    const [minutes, setMinutes] = useState(3);
    const [left, setLeft] = useState(180);
    const [words, setWords] = useState<string[]>(blankRow());
    const [doneIds, setDoneIds] = useState<Record<number, boolean>>({});
    const [rows, setRows] = useState<RowIn[]>([]);
    const [busBy, setBusBy] = useState<string>('');

    const S = useRef<any>({});
    S.current = { phase, role, myId, players, words, letter, minutes, left, rows, doneIds };

    // ------- الشبكة -------
    useEffect(() => {
        const off = net.on((m: any) => {
            const st = S.current;
            if (m.t === 'hi' && st.role === 'host') {
                const id = st.players.length;
                const next = [...st.players, { id, name: String(m.name || 'لاعب'), color: COLORS[id % COLORS.length] }];
                setPlayers(next);
                net.send({ t: 'room', players: next.map((p: P) => ({ id: p.id, name: p.name })), you: id });
                sfx('join');
            }
            if (m.t === 'room' && st.role === 'client') {
                setPlayers(asPlayers(m.players));
                if (typeof m.you === 'number') setMyId(Number(m.you));
                setPhase('room');
            }
            if (m.t === 'start') {
                const list = asPlayers(m.players);
                setPlayers(list);
                setLetter(String(m.letter));
                setMinutes(Number(m.minutes));
                setLeft(Number(m.seconds));
                setWords(blankRow());
                setDoneIds({});
                setRows([]);
                setBusBy('');
                setPhase('play');
                sfx('start');
            }
            if (m.t === 'done' && st.role === 'host') {
                setDoneIds((d) => ({ ...d, [m.id]: true }));
                setRows((r) => {
                    const others = r.filter((x) => x.id !== m.id);
                    return [...others, { id: Number(m.id), name: String(m.name || ''), words: m.words || blankRow(), done: true, ms: Number(m.ms || 0) }];
                });
                sfx('join');
            }
            if (m.t === 'bus' && st.role === 'host') {
                endGame(String(m.name || 'لاعب'));
            }
            if (m.t === 'result') {
                setRows(m.rows || []);
                setLetter(String(m.letter || st.letter));
                setBusBy(String(m.by || ''));
                setPhase('result');
                sfx('end');
            }
        });
        return off;
    }, []);

    // ------- تايمر اللعبة (صاحب الغرفة هو الساعة) -------
    useEffect(() => {
        if (phase !== 'play') return;
        if (left <= 0) {
            if (role === 'host') endGame('');
            return;
        }
        const t = setTimeout(() => {
            setLeft((x) => x - 1);
            if (left <= 11) sfx('tick');
        }, 1000);
        return () => clearTimeout(t);
    }, [phase, left]);

    function myDone() {
        const st = S.current;
        return !!st.doneIds[st.myId];
    }

    async function createRoom() {
        setNote('');
        try {
            const r = await net.host('غرفة ' + myName);
            net.myId = '0';
            setRole('host');
            setMyId(0);
            setPlayers([{ id: 0, name: myName, color: COLORS[0] }]);
            setNote(inApp() ? `الغرفة شغالة · ${r.ip || ''}` : 'وضع تجربة على نفس الجهاز');
            setPhase('room');
        } catch (e: any) {
            setNote('مش قادر أعمل غرفة: ' + String(e?.message || e));
        }
    }

    async function findRooms() {
        setNote('بندوّر…');
        try {
            const list = await net.discover(4000);
            setRoomList(list);
            setNote(list.length ? '' : 'مفيش غرف ظاهرة — اتأكد إن صاحب الغرفة فاتح اللعبة على نفس الشبكة');
        } catch (e: any) {
            setNote('مش قادر أدوّر: ' + String(e?.message || e));
        }
    }

    async function joinRoom(r: { ip: string; port: number }) {
        try {
            setRole('client');
            await net.join(r.ip, r.port);
            net.send({ t: 'hi', name: myName });
            setNote('داخل الغرفة…');
        } catch (e: any) {
            setNote('مش قادر أدخل: ' + String(e?.message || e));
        }
    }

    function hostStart() {
        const pool = LETTERS.filter((l) => l !== letter);
        const l = pool[Math.floor(Math.random() * pool.length)];
        const secs = minutes * 60;
        setLetter(l);
        setLeft(secs);
        setWords(blankRow());
        setDoneIds({});
        setRows([]);
        setBusBy('');
        setPhase('play');
        net.send({ t: 'start', letter: l, minutes, seconds: secs, players: players.map((p) => ({ id: p.id, name: p.name })) });
        sfx('start');
    }

    function sendDone(bus: boolean) {
        const st = S.current;
        const ms = st.minutes * 60 - Math.max(0, st.left);
        setDoneIds((d) => ({ ...d, [st.myId]: true }));
        setRows((r) => {
            const others = r.filter((x) => x.id !== st.myId);
            return [...others, { id: st.myId, name: st.players.find((p: P) => p.id === st.myId)?.name || '', words: st.words, done: true, ms }];
        });
        net.send({ t: 'done', id: st.myId, name: st.players.find((p: P) => p.id === st.myId)?.name || '', words: st.words, ms });
        sfx('submit');
        if (bus && st.role === 'host') endGame(st.players.find((p: P) => p.id === st.myId)?.name || '');
        if (bus && st.role === 'client') net.send({ t: 'bus', name: st.players.find((p: P) => p.id === st.myId)?.name || '' });
        if (!bus) setPhase('waiting');
    }

    function endGame(by: string) {
        const st = S.current;
        const list: RowIn[] = st.players.map((p: P) => {
            const found = (st.rows as RowIn[]).find((r) => r.id === p.id);
            return found || { id: p.id, name: p.name, words: p.id === st.myId ? st.words : blankRow(), done: false, ms: 0 };
        });
        setRows(list);
        setBusBy(by);
        setPhase('result');
        net.send({ t: 'result', rows: list, letter: st.letter, by });
        sfx('end');
    }

    const judgement = useMemo(() => judge(rows, letter), [rows, letter]);

    // ------- الشاشات -------
    let body: React.ReactNode = null;

    if (phase === 'setup') {
        body = (
            <div className="k-setup">
                <div className="k-brand">
                    <div className="k-logo">اسم حيوان نبات جماد</div>
                    <div className="k-sub">كل واحد على موبايله · هوت سبوت</div>
                </div>
                <div className="k-namerow">
                    <span className="k-dot" style={{ background: COLORS[0] }} />
                    <input className="k-nameinput" value={myName} maxLength={12} onChange={(e) => setMyName(e.target.value)} placeholder="اسمك" />
                </div>
                <div className="k-secrow">
                    <div className="k-sec">وقت اللعبة</div>
                    <div className="k-seg">
                        {[2, 3, 5].map((n) => (
                            <button key={n} className={'k-segb' + (minutes === n ? ' on' : '')} onClick={() => setMinutes(n)}>
                                {ar(n)} دقايق
                            </button>
                        ))}
                    </div>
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
                {note ? <div className="k-rules">{note}</div> : null}
                <div className="k-catsline">الخانات: {CATS.join(' · ')}</div>
                <div className="k-rules">الكمبيوتر هو اللي بيصحح · الكلمة اللي مش في القاموس بتاخد صفر ومكتوب جنبها «مش معروفة»</div>
                {!inApp() ? <div className="k-rules">الهوت سبوت بيشتغل جوه التطبيق بس — في المتصفح ده وضع تجربة.</div> : null}
            </div>
        );
    } else if (phase === 'room') {
        body = (
            <div className="k-setup">
                <div className="k-brand">
                    <div className="k-logo">{role === 'host' ? 'الغرفة' : 'استنى صاحب الغرفة'}</div>
                    <div className="k-sub">{ar(players.length)} لاعبين</div>
                </div>
                <div className="k-names">
                    {players.map((p) => (
                        <div className="k-namerow" key={p.id}>
                            <span className="k-dot" style={{ background: p.color }} />
                            <span className="k-nameinput" style={{ paddingTop: 2 }}>{p.name}</span>
                        </div>
                    ))}
                </div>
                {note ? <div className="k-rules">{note}</div> : null}
                {role === 'host' ? (
                    <button className="k-btn k-btn-big" disabled={players.length < 2} onClick={hostStart}>
                        {players.length < 2 ? 'مستنيين لاعب تاني' : 'يلا نبدأ'}
                    </button>
                ) : (
                    <div className="k-rules">لما الكل يدخل، صاحب الغرفة بيبدأ</div>
                )}
                <button className="k-add" onClick={() => { net.stop(); setRole(null); setPhase('setup'); setPlayers([]); }}>خروج</button>
            </div>
        );
    } else if (phase === 'play' || phase === 'waiting') {
        const mine = myDone();
        body = (
            <div className="k-write">
                <header className="k-wtop">
                    <div className="k-lettercard">
                        <span className="k-lc-label">الحرف</span>
                        <span className="k-lc-glyph">{letter}</span>
                    </div>
                    <div className="k-wmid">
                        <div className="k-round">وقت اللعبة</div>
                        <div className="k-hint">{players.find((p) => p.id === myId)?.name || myName}</div>
                    </div>
                    <div className="k-timer">
                        <div className={'k-tnum' + (left <= 10 ? ' k-pulse' : '')}>{clock(left)}</div>
                        <div className="k-tbar"><i style={{ width: `${Math.max(0, Math.min(100, (left / (minutes * 60)) * 100))}%` }} /></div>
                    </div>
                </header>
                <div className="k-rows">
                    {CATS.map((cat, ci) => (
                        <label className={'k-row' + (words[ci] && words[ci].trim() ? ' filled' : '')} key={cat}>
                            <span className="k-cat">{cat}</span>
                            <input
                                className="k-in"
                                value={words[ci] || ''}
                                disabled={mine}
                                placeholder="اكتب هنا"
                                onChange={(e) => setWords((w) => w.map((x, i) => (i === ci ? e.target.value : x)))}
                            />
                            {words[ci] && words[ci].trim() ? <span className="k-tick">✓</span> : null}
                        </label>
                    ))}
                </div>
                <footer className="k-foot">
                    {phase === 'waiting' ? (
                        <div className="k-prog">تم التسليم — مستنيين باقي اللاعبين أو الوقت يخلص</div>
                    ) : (
                        <div className="k-prog">{ar(words.filter((w) => w.trim()).length)} من {ar(CATS.length)} خانات</div>
                    )}
                    <button className="k-btn k-btn-bus" disabled={mine} onClick={() => sendDone(true)}>
                        أتوبيس كومبليت
                    </button>
                </footer>
            </div>
        );
    } else {
        const sorted = [...judgement.rows].sort((a, b) => b.total - a.total);
        body = (
            <div className="k-final">
                <div className="k-stamp">النتيجة</div>
                {busBy ? <div className="k-winner">{busBy} قال أتوبيس كومبليت</div> : <div className="k-winner">الوقت خلص</div>}
                <div className="k-wpts">حرف «{letter}»</div>
                <div className="k-scroll">
                    {sorted.map((r) => (
                        <div className="k-pcard k-pop" key={r.id}>
                            <div className="k-phead">
                                <span className="k-dot" style={{ background: COLORS[r.id % COLORS.length] }} />
                                <span className="k-pname">{r.name}</span>
                                <b className="k-ppts">{ar(r.total)}</b>
                            </div>
                            <div className="k-chips">
                                {CATS.map((cat, ci) => {
                                    const w = r.words[ci];
                                    if (!w || w.verdict === 'empty') return null;
                                    return (
                                        <span className={'k-chip k-v-' + w.verdict} key={ci}>
                                            <span className="k-chipcat">{cat}</span>
                                            <span className="k-chipword">{w.word}</span>
                                            <span className="k-chipcat">{verdictLabel[w.verdict]}{w.pts ? ` ${ar(w.pts)}` : ''}</span>
                                        </span>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
                <footer className="k-foot">
                    <button className="k-btn" onClick={() => { setRows([]); setWords(blankRow()); setDoneIds({}); setPhase(role === 'host' ? 'room' : 'room'); }}>
                        تاني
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
