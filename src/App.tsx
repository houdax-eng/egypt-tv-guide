import React, { useEffect, useRef, useState } from 'react';
import { channels, FETCHED_AT, type Channel, type Day, type Entry } from './data';
import { liveChannels } from './live';

// A channel the view can render: either one of the verified grid channels or one
// of the terrestrial channels, which carry no trustworthy grid.
type ViewChannel = {
    id: string | number;
    name: string;
    logo: string;
    trust: string;
    stream: string;
    days: Day[];
};

function clock(iso: string) {
    const h = Number(iso.slice(11, 13));
    const m = iso.slice(14, 16);
    const suffix = h < 12 ? 'ص' : 'م';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return `${h12}:${m} ${suffix}`;
}

function clockPlus(iso: string, minutes: number) {
    const h = Number(iso.slice(11, 13));
    const m = Number(iso.slice(14, 16));
    let total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
    const hh = Math.floor(total / 60);
    const mm = total % 60;
    const suffix = hh < 12 ? 'ص' : 'م';
    const h12 = hh % 12 === 0 ? 12 : hh % 12;
    return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
}

function duration(min: number) {
    if (!min) return '';
    if (min < 60) return `${min} دقيقة`;
    const h = Math.floor(min / 60);
    const m = min % 60;
    if (!m) return h === 1 ? 'ساعة' : h === 2 ? 'ساعتان' : `${h} ساعات`;
    return `${h} س ${m} د`;
}

const norm = (t: string) =>
    t
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .toLowerCase()
        .trim();

const startOf = (e: Entry) => +new Date(e.iso);
const endOf = (e: Entry) => startOf(e) + (e.dur || 30) * 60000;

function dayFor(days: Day[], now: number) {
    for (let i = 0; i < days.length; i++) {
        const es = days[i].entries;
        if (!es.length) continue;
        if (now >= startOf(es[0]) && now < endOf(es[es.length - 1])) return i;
    }
    let idx = 0;
    days.forEach((d, i) => {
        if (d.entries.length && startOf(d.entries[0]) <= now) idx = i;
    });
    return idx;
}

function shiftKey(key: string, days: number) {
    if (!key) return key;
    const d = new Date(key + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
}

function rowFor(entries: Entry[], now: number) {
    for (let i = 0; i < entries.length; i++) {
        if (now >= startOf(entries[i]) && now < endOf(entries[i])) return i;
    }
    for (let i = 0; i < entries.length; i++) {
        if (startOf(entries[i]) > now) return i;
    }
    return entries.length - 1;
}

function useNow() {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(id);
    }, []);
    return now;
}

type Reminder = { iso: string; title: string; channel: string; start: string };

function Row({
    entry,
    isNow,
    dim,
    reminded,
    onRemind,
}: {
    entry: Entry;
    isNow: boolean;
    dim: boolean;
    reminded: boolean;
    onRemind: (e: Entry) => void;
}) {
    const body = (
        <>
            <span className="tv-row-time">{clock(entry.iso)}</span>
            <span className="tv-row-main">
                <span className="tv-row-title">{entry.title}</span>
                <span className="tv-row-meta">
                    {entry.kind && <span className="tv-chip">{entry.kind}</span>}
                    {entry.dur > 0 && <span>{duration(entry.dur)}</span>}
                </span>
            </span>
        </>
    );
    return (
        <li className={`tv-row${isNow ? ' is-now' : ''}${dim ? ' is-dim' : ''}`}>
            {entry.work ? (
                <a className="tv-row-body" href={entry.work} target="_blank" rel="noreferrer">
                    {body}
                </a>
            ) : (
                <span className="tv-row-body">{body}</span>
            )}
            <button
                type="button"
                className={reminded ? 'tv-bell is-on' : 'tv-bell'}
                aria-pressed={reminded}
                aria-label={reminded ? 'إلغاء التذكير' : 'ذكّرني قبل البدء'}
                onClick={() => onRemind(entry)}
            >
                {reminded ? 'تم' : 'ذكّرني'}
            </button>
        </li>
    );
}

function Progress({ entry, now }: { entry: Entry; now: number }) {
    const pct = Math.max(0, Math.min(100, ((now - startOf(entry)) / ((entry.dur || 30) * 60000)) * 100));
    return (
        <div className="tv-bar" role="img" aria-label={`مضى ${Math.round(pct)}٪`}>
            <span style={{ width: `${pct}%` }} />
        </div>
    );
}

function ChannelView({
    channel,
    now,
    daySel,
    reminded,
    onRemind,
}: {
    channel: ViewChannel;
    now: number;
    daySel: number;
    reminded: string[];
    onRemind: (e: Entry) => void;
}) {
    const base = channel.days[dayFor(channel.days, now)];
    const baseKey = base && base.entries.length ? base.entries[0].iso.slice(0, 10) : '';
    const targetKey = shiftKey(baseKey, daySel);
    const found = channel.days.findIndex(
        (d) => d.entries.length > 0 && d.entries[0].iso.slice(0, 10) === targetKey
    );
    const active = found >= 0 ? channel.days[found] : null;
    const isToday = daySel === 0;
    const entries = active ? active.entries : [];
    const marked = isToday ? entries.findIndex((e) => now >= startOf(e) && now < endOf(e)) : -1;
    const current = marked >= 0 ? entries[marked] : null;
    const next = isToday ? entries.find((e) => startOf(e) > now) || null : null;
    const rest = isToday ? entries.filter((e) => startOf(e) > now) : entries;
    const listRef = useRef<HTMLUListElement | null>(null);

    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const el = list.querySelector('.is-now') as HTMLElement | null;
        if (!el) return;
        const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        list.scrollTop = Math.max(0, top - 4);
    }, [channel.id, daySel]);

    const trusted = channel.trust !== 'low';

    return (
        <div className="tv-view">
            <div className="tv-hero">
                <p className="tv-chan-name">
                    {channel.logo ? <img className="tv-logo tv-logo-hero" src={channel.logo} alt="" /> : null}
                    {channel.name}
                </p>

                {!isToday ? (
                    active ? (
                        <>
                            <h2 className="tv-hero-title">{active.label}</h2>
                            <p className="tv-hero-time">{daySel === 1 ? 'جدول بكرة' : 'جدول بعده'}</p>
                        </>
                    ) : (
                        <div className="tv-unknown">
                            <p className="tv-unknown-title">لا يوجد جدول لهذا اليوم</p>
                            <p className="tv-unknown-hint">القناة لم تنشر مواعيده بعد.</p>
                        </div>
                    )
                ) : trusted && current ? (
                    <>
                        <p className="tv-eyebrow">الآن</p>
                        <h2 className="tv-hero-title">{current.title}</h2>
                        <p className="tv-hero-time">
                            {clock(current.iso)} – {clockPlus(current.iso, current.dur || 30)}
                            {current.kind ? ` · ${current.kind}` : ''}
                        </p>
                        <Progress entry={current} now={now} />
                        {next && (
                            <div className="tv-next">
                                <span className="tv-next-label">بعدها</span>
                                <span className="tv-next-title">{next.title}</span>
                                <span className="tv-next-time">{clock(next.iso)}</span>
                            </div>
                        )}
                    </>
                ) : trusted ? (
                    <div className="tv-unknown">
                        <p className="tv-unknown-title">{next ? next.title : 'لا يوجد جدول لهذه الساعة'}</p>
                        <p className="tv-unknown-hint">
                            {next ? `التالي الساعة ${clock(next.iso)}` : 'شاهد البث لتعرف ما يُعرض الآن.'}
                        </p>
                    </div>
                ) : !channel.days.length ? (
                    <div className="tv-unknown">
                        <p className="tv-unknown-title">بث مباشر</p>
                        <p className="tv-unknown-hint">القناة لا تنشر جدول برامج، فشاهد البث لتعرف ما يُعرض الآن.</p>
                    </div>
                ) : (
                    <div className="tv-unknown">
                        <p className="tv-unknown-title">جدول غير مؤكد</p>
                        <p className="tv-unknown-hint">
                            القناة لا تنشر مواعيد دقيقة. الجدول تحت من دليل خارجي وقد لا يطابق البث.
                        </p>
                    </div>
                )}

                {channel.stream ? (
                    <a className="tv-watch" href={channel.stream} target="_blank" rel="noreferrer">
                        <span aria-hidden="true">▶</span> شاهد البث
                    </a>
                ) : null}
            </div>

            {rest.length > 0 && (
                <div className="tv-day">
                    <p className="tv-day-label">{!isToday ? 'برامج اليوم' : trusted ? 'بقية اليوم' : 'جدول تقريبي'}</p>
                    <ul className="tv-list" ref={listRef}>
                        {rest.map((e) => (
                            <Row
                                key={e.iso + e.title}
                                entry={e}
                                isNow={false}
                                dim={!trusted}
                                reminded={reminded.includes(e.iso)}
                                onRemind={onRemind}
                            />
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

export function App() {
    const now = useNow();
    const [sel, setSel] = useState(0);
    const [daySel, setDaySel] = useState(0);
    const [q, setQ] = useState('');
    const [country, setCountry] = useState('الكل');
    const [liveSel, setLiveSel] = useState<string | null>(null);
    const live = liveSel ? liveChannels.find((l) => l.id === liveSel) || null : null;
    const channel: ViewChannel = live || channels[sel] || channels[0];

    const countries = ['الكل', ...Array.from(new Set(channels.map((c) => c.country))).filter(Boolean)];
    const nq = norm(q);
    const results = channels
        .map((c, i) => {
            if (country !== 'الكل' && c.country !== country) return null;
            if (!nq) return { c, i, hit: null as Entry | null };
            if (norm(c.name).includes(nq)) return { c, i, hit: null as Entry | null };
            for (const d of c.days) {
                const e = d.entries.find((x) => norm(x.title).includes(nq));
                if (e) return { c, i, hit: e };
            }
            return null;
        })
        .filter(Boolean) as { c: Channel; i: number; hit: Entry | null }[];

    // Reminders are collected here and nowhere else. This is the hook point for
    // delivery: replace the body with the call that sends the reminder (Telegram),
    // keeping the same shape { iso, title, channel, start }.
    const [reminders, setReminders] = useState<Reminder[]>([]);
    const toggleReminder = (e: Entry) => {
        setReminders((prev) =>
            prev.some((r) => r.iso === e.iso)
                ? prev.filter((r) => r.iso !== e.iso)
                : [...prev, { iso: e.iso, title: e.title, channel: channel.name, start: e.iso }]
        );
    };

    return (
        <div className="tv-app">
                <header className="tv-head">
                    <h1>NowOn</h1>
                    <p className="tv-stamp">{clock(FETCHED_AT)}</p>
                </header>

                <section className="tv-live" aria-label="بث مباشر">
                    <p className="tv-live-head">بث مباشر · القنوات الأرضية</p>
                    <ul className="tv-live-list">
                        {liveChannels.map((l) => (
                            <li key={l.id}>
                                <button
                                    type="button"
                                    className={l.id === liveSel ? 'tv-live-card is-on' : 'tv-live-card'}
                                    aria-pressed={l.id === liveSel}
                                    onClick={() => setLiveSel(l.id === liveSel ? null : l.id)}
                                >
                                    {l.logo ? (
                                        <img className="tv-logo tv-live-logo" src={l.logo} alt="" />
                                    ) : (
                                        <span className="tv-live-glyph" aria-hidden="true">
                                            ▶
                                        </span>
                                    )}
                                    <span className="tv-live-name">{l.name}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>

                <div className="tv-search">
                    <input
                        type="search"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="ابحث عن قناة أو برنامج"
                        aria-label="ابحث عن قناة أو برنامج"
                    />
                </div>

                <nav className="tv-countries" aria-label="الدول">
                    {countries.map((c) => (
                        <button
                            key={c}
                            type="button"
                            className={c === country ? 'tv-country is-on' : 'tv-country'}
                            aria-pressed={c === country}
                            onClick={() => setCountry(c)}
                        >
                            {c}
                        </button>
                    ))}
                </nav>

                <div className="tv-picker">
                    <p className="tv-picker-count">
                        {results.length} قناة{country !== 'الكل' ? ` · ${country}` : ''}
                        {nq ? ' · نتائج البحث' : ''}
                    </p>
                    <ul className="tv-picker-list">
                        {results.map(({ c, i, hit }) => (
                            <li key={c.id}>
                                <button
                                    type="button"
                                    className={i === sel ? 'tv-pick is-on' : 'tv-pick'}
                                    aria-pressed={i === sel}
                                    onClick={() => {
                                        setLiveSel(null);
                                        setSel(i);
                                    }}
                                >
                                    {c.logo ? <img className="tv-logo" src={c.logo} alt="" /> : null}
                                    <span className="tv-pick-name">{c.name}</span>
                                    {hit ? (
                                        <span className="tv-pick-hit">
                                            {hit.title} · {clock(hit.iso)}
                                        </span>
                                    ) : (
                                        <span className="tv-pick-country">{c.country}</span>
                                    )}
                                </button>
                            </li>
                        ))}
                    </ul>
                </div>

                {channel.days.length > 0 && (
                <nav className="tv-days" aria-label="الأيام">
                    {['النهارده', 'بكرة', 'بعده'].map((label, i) => (
                        <button
                            key={label}
                            type="button"
                            className={i === daySel ? 'tv-daytab is-on' : 'tv-daytab'}
                            aria-pressed={i === daySel}
                            onClick={() => setDaySel(i)}
                        >
                            {label}
                        </button>
                    ))}
                </nav>
                )}

                <ChannelView
                    key={channel.id}
                    channel={channel}
                    now={now}
                    daySel={daySel}
                    reminded={reminders.map((r) => r.iso)}
                    onRemind={toggleReminder}
                />

                <footer className="tv-foot">
                    المواعيد بتوقيت القاهرة · تحديث {clock(FETCHED_AT)}
                    {reminders.length > 0 && <span className="tv-foot-note"> · التذكيرات غير مفعّلة بعد</span>}
                </footer>
        </div>
    );
}
