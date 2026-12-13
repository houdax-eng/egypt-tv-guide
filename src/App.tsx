import React, { useEffect, useRef, useState } from 'react';
import { type Channel, type Day, type Entry } from './data';
import { coverage, cairoToday, useSchedule } from './schedule';
import { rememberTab, restoreTab, useAppUpdate } from './updates';
import { useApkUpdate, checkLatest, openUrl, reasonText, openApkPage, lastFailure, versionLine } from './version';
import { MENU } from './menu';
import {
    refreshSatTv,
    sattvAvailable,
    satTvWaitMinutes,
    readLastCrash,
    type SatTvState,
} from './sattv';
import {
    addReminder,
    cancelReminder,
    loadReminders,
    primeNativePush,
    primeReminders,
    reminderFor,
    remindersSupported,
    resultMessage,
    type Reminder,
} from './reminders';
import { liveChannels } from './live';
import { ramadanSeries, type RamadanSeries } from './ramadan';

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
    const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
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

function useNow() {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(id);
    }, []);
    return now;
}

function onAir(channel: Channel, now: number): Entry | null {
    const day = channel.days[dayFor(channel.days, now)];
    if (!day) return null;
    return day.entries.find((e) => now >= startOf(e) && now < endOf(e)) || null;
}

type ViewChannel = {
    id: string | number;
    name: string;
    logo: string;
    trust: string;
    stream: string;
    days: Day[];
};

type Tab = 'home' | 'channels' | 'terrestrial' | 'ramadan' | 'favs';

const AR_DATE = new Intl.DateTimeFormat('ar-EG', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Cairo',
});

// A date a reader can take in at a glance: «السبت ١٣ ديسمبر». A raw ISO date gets
// scrambled by bidi in an RTL line, so one never goes on screen.
function longDate(day: string) {
    const t = day ? +new Date(day + 'T12:00:00+02:00') : NaN;
    if (!Number.isFinite(t)) return 'مش معروف';
    try {
        return AR_DATE.format(new Date(t));
    } catch {
        return 'مش معروف';
    }
}

// «النهارده» / «امبارح» / the date itself, for the update line.
function dayWord(iso: string, now: number) {
    const day = iso.slice(0, 10);
    if (!day) return '';
    if (day === cairoToday(now)) return 'النهارده';
    const t = +new Date(cairoToday(now) + 'T00:00:00+02:00');
    const d = +new Date(day + 'T00:00:00+02:00');
    const diff = Math.round((t - d) / 86400000);
    if (diff === 1) return 'امبارح';
    return day;
}

const FAV_KEY = 'nowon.favs.v1';

function loadFavs(): number[] {
    try {
        const raw = window.localStorage.getItem(FAV_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'number') : [];
    } catch {
        return [];
    }
}

function Row({
    entry,
    dim,
    remind,
    onRemind,
}: {
    entry: Entry;
    dim: boolean;
    remind: 'idle' | 'busy' | 'done';
    onRemind?: () => void;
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
        <li className={`tv-row${dim ? ' is-dim' : ''}`}>
            {entry.work ? (
                <a className="tv-row-body" href={entry.work} target="_blank" rel="noreferrer">
                    {body}
                </a>
            ) : (
                <span className="tv-row-body">{body}</span>
            )}
            {onRemind && (
                <button
                    type="button"
                    className={remind === 'done' ? 'tv-bell is-on' : 'tv-bell'}
                    aria-pressed={remind === 'done'}
                    aria-label={remind === 'done' ? 'إلغاء التذكير' : 'ذكّرني قبل البدء'}
                    onClick={onRemind}
                    disabled={remind === 'busy'}
                >
                    {remind === 'busy' ? '…' : remind === 'done' ? 'تم' : 'ذكّرني'}
                </button>
            )}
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

function Star({ on, onToggle }: { on: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            className={on ? 'tv-star is-on' : 'tv-star'}
            aria-pressed={on}
            aria-label={on ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
            onClick={onToggle}
        >
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                    d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z"
                    fill={on ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                />
            </svg>
        </button>
    );
}

function ChannelView({
    channel,
    now,
    daySel,
    stale,
    fav,
    onFav,
    reminded,
    busyId,
    onRemind,
}: {
    channel: ViewChannel;
    now: number;
    daySel: number;
    stale: boolean;
    fav: boolean;
    onFav: () => void;
    reminded: Set<string>;
    busyId: string | null;
    onRemind?: (e: Entry) => void;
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
    const trusted = channel.trust !== 'low';

    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const el = list.querySelector('.is-now') as HTMLElement | null;
        if (!el) return;
        const top = el.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop;
        list.scrollTop = Math.max(0, top - 4);
    }, [channel.id, daySel]);

    return (
        <div className="tv-view">
            <div className="tv-hero">
                <p className="tv-chan-name">
                    {channel.logo ? <img className="tv-logo tv-logo-hero" src={channel.logo} alt="" /> : null}
                    {channel.name}
                    {typeof channel.id === 'number' && <Star on={fav} onToggle={onFav} />}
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
                ) : stale ? (
                    <div className="tv-unknown">
                        <p className="tv-unknown-title">الجدول مش محدّث</p>
                        <p className="tv-unknown-hint">
                            اللي تحت آخر جدول نعرفه، ومش بنقولك إيه اللي شغال دلوقتي. افتح البث عشان تعرف.
                        </p>
                    </div>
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
                    <p className="tv-day-label">
                        {stale ? 'آخر جدول معروف' : !isToday ? 'برامج اليوم' : trusted ? 'بقية اليوم' : 'جدول تقريبي'}
                    </p>
                    <ul className="tv-list" ref={listRef}>
                        {rest.map((e) => (
                            <Row
                                key={e.iso + e.title}
                                entry={e}
                                dim={!trusted || stale}
                                remind={
                                    busyId === reminderFor(e.iso, e.title, channel.name).id
                                        ? 'busy'
                                        : reminded.has(reminderFor(e.iso, e.title, channel.name).id)
                                          ? 'done'
                                          : 'idle'
                                }
                                onRemind={
                                    onRemind && !stale ? () => onRemind(e) : undefined
                                }
                            />
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
}

function DetailHead({ title, onBack }: { title: string; onBack: () => void }) {
    return (
        <div className="tv-detail-head">
            <button type="button" className="tv-back" onClick={onBack} aria-label="رجوع">
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
                    <path
                        d="M9 5l7 7-7 7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    />
                </svg>
            </button>
            <span className="tv-detail-title">{title}</span>
        </div>
    );
}

function NowRow({
    channel,
    entry,
    now,
    fav,
    onOpen,
}: {
    channel: Channel;
    entry: Entry;
    now: number;
    fav: boolean;
    onOpen: () => void;
}) {
    const pct = Math.max(0, Math.min(100, ((now - startOf(entry)) / ((entry.dur || 30) * 60000)) * 100));
    return (
        <li className="tv-now-item">
            <button type="button" className="tv-now-btn" onClick={onOpen}>
                <span className="tv-now-top">
                    {channel.logo ? <img className="tv-logo" src={channel.logo} alt="" /> : null}
                    <span className="tv-now-chan">
                        {channel.name}
                        {fav ? ' ★' : ''}
                    </span>
                    <span className="tv-now-time">{clock(entry.iso)}</span>
                </span>
                <span className="tv-now-title">{entry.title}</span>
                <span className="tv-now-bar">
                    <span style={{ width: `${pct}%` }} />
                </span>
            </button>
        </li>
    );
}

function HomeView({
    channels,
    now,
    favs,
    stale,
    onOpen,
}: {
    channels: Channel[];
    now: number;
    favs: number[];
    stale: boolean;
    onOpen: (i: number) => void;
}) {
    const rows = stale
        ? []
        : channels
              .map((c, i) => ({ c, i, e: c.trust === 'low' ? null : onAir(c, now) }))
              .filter((r) => r.e) as { c: Channel; i: number; e: Entry }[];
    rows.sort(
        (a, b) =>
            Number(favs.includes(b.c.id)) - Number(favs.includes(a.c.id)) || startOf(b.e) - startOf(a.e)
    );
    return (
        <div className="tv-home">
            <p className="tv-section">الآن على القنوات</p>
            {stale ? (
                <div className="tv-empty">
                    <p className="tv-empty-title">مفيش جدول محدّث</p>
                    <p className="tv-empty-hint">
                        مش بنعرض «الآن» على جدول قديم. افتح تبويب القنوات تشوف آخر جدول نعرفه، أو البث عشان تعرف اللي شغال.
                    </p>
                </div>
            ) : rows.length ? (
                <ul className="tv-now-list">
                    {rows.map((r) => (
                        <NowRow
                            key={r.c.id}
                            channel={r.c}
                            entry={r.e}
                            now={now}
                            fav={favs.includes(r.c.id)}
                            onOpen={() => onOpen(r.i)}
                        />
                    ))}
                </ul>
            ) : (
                <div className="tv-empty">
                    <p className="tv-empty-title">مفيش برامج جارية دلوقتي</p>
                    <p className="tv-empty-hint">افتح تبويب القنوات واختار قناة.</p>
                </div>
            )}
        </div>
    );
}

function TerrestrialView({ onOpen }: { onOpen: (id: string) => void }) {
    return (
        <div className="tv-home">
            <p className="tv-section">بث مباشر · القنوات الأرضية</p>
            <ul className="tv-terr">
                {liveChannels.map((l) => (
                    <li key={l.id}>
                        <button type="button" className="tv-terr-card" onClick={() => onOpen(l.id)}>
                            {l.logo ? (
                                <img className="tv-logo tv-terr-logo" src={l.logo} alt="" />
                            ) : (
                                <span className="tv-terr-glyph" aria-hidden="true">
                                    ▶
                                </span>
                            )}
                            <span className="tv-terr-name">{l.name}</span>
                        </button>
                    </li>
                ))}
            </ul>
            <p className="tv-terr-hint">
                اختار قناة عشان تفتح البث. القنوات الأرضية مش بتعرض جدول موثوق، فالبث هو اللي يقولك إيه اللي شغال.
            </p>
        </div>
    );
}

// Search inside the Ramadan tab: same folding as the channel search, plus the
// tatweel and the hamza seats, so «ابو الذهب» finds «أبو الذهب» and «الظل» finds
// «الظل — بين عالمين».
const ramNorm = (t: string) =>
    norm(t)
        .replace(/\u0640/g, '')
        .replace(/[ؤئ]/g, (c) => (c === 'ؤ' ? 'و' : 'ي'))
        .replace(/\s+/g, ' ')
        .trim();

function RamadanView({ onOpen }: { onOpen: (id: string) => void }) {
    const [q, setQ] = useState('');
    const nq = ramNorm(q);
    const list = nq
        ? ramadanSeries.filter((s) => {
              if (ramNorm(s.title).includes(nq)) return true;
              return (s.cast || []).some((name) => ramNorm(name).includes(nq));
          })
        : ramadanSeries;
    return (
        <div className="tv-home">
            <p className="tv-section">رمضان</p>
            <div className="tv-search tv-ram-search">
                <input
                    type="search"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="ابحث باسم المسلسل أو باسم بطل"
                    aria-label="ابحث باسم المسلسل أو باسم بطل"
                />
            </div>
            {list.length ? (
                <>
                    <p className="tv-ram-count">
                        {nq ? `${list.length} نتيجة` : `${ramadanSeries.length} مسلسل`}
                    </p>
                    <ul className={list.length === 1 ? 'tv-ramadan is-one' : 'tv-ramadan'}>
                        {list.map((s) => (
                            <li key={s.id}>
                                <button type="button" className="tv-ram-card" onClick={() => onOpen(s.id)}>
                                    <span className="tv-ram-shot">
                                        <img src={s.poster} alt="" loading="lazy" decoding="async" />
                                    </span>
                                    <span className="tv-ram-name">{s.title}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </>
            ) : (
                <div className="tv-empty tv-ram-empty">
                    <p className="tv-empty-title">مفيش نتايج</p>
                </div>
            )}
        </div>
    );
}

// The coming-soon screen a poster opens. Gold on black, app style: the message
// first, then the facts that used to sit on the card, read off the poster itself.
function SeriesView({ series }: { series: RamadanSeries }) {
    const facts: [string, string][] = [];
    if (series.episodes) facts.push(['عدد الحلقات', `${series.episodes} حلقة`]);
    facts.push(...series.facts);
    return (
        <div className="tv-series">
            <div className="tv-series-shot">
                <img src={series.poster} alt={series.title} />
            </div>
            <div className="tv-soon">
                <svg className="tv-soon-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <path d="M15.5 3.5a8.5 8.5 0 1 0 5 12.5 7 7 0 0 1-5-12.5z" fill="currentColor" />
                    <path d="M19 3.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" fill="currentColor" />
                </svg>
                <p className="tv-soon-kicker">قريباً</p>
                <p className="tv-soon-title">رمضان ٢٠٢٧</p>
                <p className="tv-soon-sub">انتظرونا</p>
            </div>
            {facts.length ? (
                <dl className="tv-series-facts">
                    {facts.map(([label, value]) => (
                        <div key={label} className="tv-series-row">
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}
        </div>
    );
}

function FavsView({
    channels,
    now,
    favs,
    onOpen,
}: {
    channels: Channel[];
    now: number;
    favs: number[];
    onOpen: (i: number) => void;
}) {
    const rows = channels
        .map((c, i) => ({ c, i, e: c.trust === 'low' ? null : onAir(c, now) }))
        .filter((r) => favs.includes(r.c.id)) as { c: Channel; i: number; e: Entry | null }[];
    return (
        <div className="tv-home">
            <p className="tv-section">المفضلة</p>
            {rows.length ? (
                <ul className="tv-now-list">
                    {rows.map((r) =>
                        r.e ? (
                            <NowRow
                                key={r.c.id}
                                channel={r.c}
                                entry={r.e}
                                now={now}
                                fav
                                onOpen={() => onOpen(r.i)}
                            />
                        ) : (
                            <li key={r.c.id} className="tv-now-item">
                                <button type="button" className="tv-now-btn" onClick={() => onOpen(r.i)}>
                                    <span className="tv-now-top">
                                        {r.c.logo ? <img className="tv-logo" src={r.c.logo} alt="" /> : null}
                                        <span className="tv-now-chan">{r.c.name} ★</span>
                                    </span>
                                    <span className="tv-now-title tv-now-idle">مفيش برنامج جاري</span>
                                </button>
                            </li>
                        )
                    )}
                </ul>
            ) : (
                <div className="tv-empty">
                    <p className="tv-empty-title">لسه مفيش قنوات في المفضلة</p>
                    <p className="tv-empty-hint">افتح قناة واضغط النجمة عشان تظهر هنا.</p>
                </div>
            )}
        </div>
    );
}

const TABS: { id: Tab; label: string; path: string }[] = [
    { id: 'home', label: 'الرئيسية', path: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z' },
    { id: 'channels', label: 'القنوات', path: 'M4 6h16M4 12h16M4 18h10' },
    { id: 'terrestrial', label: 'الأرضي', path: 'M4 5h16v11H4zM8 20h8M12 16v4' },
    { id: 'ramadan', label: 'رمضان', path: 'M15.5 3.5a8.5 8.5 0 1 0 5 12.5 7 7 0 0 1-5-12.5z' },
    {
        id: 'favs',
        label: 'المفضلة',
        path: 'M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z',
    },
];

function TabBar({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
    return (
        <nav className="tv-tabs" aria-label="التنقل">
            {TABS.map((t) => (
                <button
                    key={t.id}
                    type="button"
                    className={t.id === tab ? 'tv-tab is-on' : 'tv-tab'}
                    aria-current={t.id === tab ? 'page' : undefined}
                    onClick={() => onTab(t.id)}
                >
                    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                        <path
                            d={t.path}
                            fill={t.id === 'favs' && t.id === tab ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                    </svg>
                    <span>{t.label}</span>
                </button>
            ))}
        </nav>
    );
}

export function App() {
    const now = useNow();
    const { data, checking, refresh } = useSchedule();
    const channels = data.channels;
    const cov = coverage(data, now);
    const stale = !cov.covered;
    const update = useAppUpdate();
    const apkUpdate = useApkUpdate();
    const [tab, setTab] = useState<Tab>(() => restoreTab('home') as Tab);
    const [sel, setSel] = useState(0);
    const [daySel, setDaySel] = useState(0);
    const [q, setQ] = useState('');
    const [country, setCountry] = useState('الكل');
    const [favs, setFavs] = useState<number[]>(loadFavs);
    const [menu, setMenu] = useState(false);
    const [menuItem, setMenuItem] = useState<'about' | 'who' | 'sattv' | null>(null);
    const [menuUpdate, setMenuUpdate] = useState<'idle' | 'checking' | 'latest' | 'newer' | 'unknown'>('idle');
    const [sattv, setSattv] = useState<SatTvState>({ phase: 'idle', text: '' });
    // The WebView shows its own progress; this keeps the same words in the panel in case
    // he hides that sheet to tap a Cloudflare check.
    const [sattvCrash, setSattvCrash] = useState(false);
    useEffect(() => {
        void readLastCrash().then((crashed) => {
            if (crashed) setSattvCrash(true);
        });
    }, []);
    const startSattv = () => {
        setSattv({ phase: 'running', text: MENU.sattv.opening, detail: MENU.sattv.openingHint });
        void refreshSatTv((next) => setSattv(next)).then((final) => setSattv(final));
    };
    const channel = channels[sel] || channels[0];
    const [detail, setDetail] = useState<
        { kind: 'channel'; index: number } | { kind: 'live'; id: string } | { kind: 'series'; id: string } | null
    >(null);
    const pushed = useRef(false);
    // The back handler runs outside React, so it reads the current screen from refs.
    const detailRef = useRef<typeof detail>(null);
    const menuRef = useRef(false);
    const exitAt = useRef(0);
    menuRef.current = menu;
    const tabRef = useRef<Tab>(tab);
    detailRef.current = detail;
    tabRef.current = tab;

    // Keep exactly one spare history entry, so back always has somewhere to go inside
    // the app before the phone is allowed to close it.
    const keepSpare = () => {
        try {
            window.history.pushState({ nowon: 1 }, '');
            pushed.current = true;
        } catch {
            pushed.current = false;
        }
    };

    useEffect(() => {
        keepSpare();
        const onPop = () => {
            pushed.current = false;
            if (menuRef.current) {
                setMenu(false);
                keepSpare();
                return;
            }
            if (detailRef.current) {
                setDetail(null);
                keepSpare();
                return;
            }
            if (tabRef.current !== 'home') {
                setTab('home');
                rememberTab('home');
                keepSpare();
                return;
            }
            // At the home screen there is nothing left to go back to: say so, and let the
            // next back leave the app, which is what a phone is expected to do there.
            setNote('اضغط رجوع تاني للخروج.');
        };
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Android's hardware back never reaches the WebView unless something native
    // intercepts it. Capacitor 6's core has no back handling at all, so with no
    // listener the system back finishes the Activity: that is why the app closed from
    // every screen even though web history had a spare entry. @capacitor/app owns the
    // event, and when it is present the screens are driven from here instead.
    useEffect(() => {
        const cap = (window as unknown as {
            Capacitor?: {
                Plugins?: {
                    App?: {
                        addListener?: (name: string, cb: () => void) => unknown;
                        exitApp?: () => Promise<unknown>;
                    };
                };
            };
        }).Capacitor;
        const app = cap?.Plugins?.App;

        const navigateBack = (): boolean => {
            if (menuRef.current) {
                setMenu(false);
                return true;
            }
            if (detailRef.current) {
                setDetail(null);
                return true;
            }
            if (tabRef.current !== 'home') {
                setTab('home');
                rememberTab('home');
                return true;
            }
            return false;
        };

        let lastAt = 0;
        const back = () => {
            const now = Date.now();
            // The native listener and the DOM event both fire for one press.
            if (now - lastAt < 250) return;
            lastAt = now;
            if (navigateBack()) {
                exitAt.current = 0;
                return;
            }
            if (now - exitAt.current < 2000) {
                exitAt.current = 0;
                if (app && typeof app.exitApp === 'function') {
                    app.exitApp().catch(() => {});
                }
                return;
            }
            exitAt.current = now;
            setNote('اضغط رجوع تاني للخروج.');
        };

        let remove: (() => void) | null = null;
        if (app && typeof app.addListener === 'function') {
            try {
                const handle = app.addListener('backButton', back) as
                    | { remove?: () => void; then?: (cb: (h: { remove?: () => void }) => void) => unknown }
                    | undefined;
                if (handle && typeof handle.then === 'function') {
                    handle.then((h) => {
                        if (h && typeof h.remove === 'function') remove = () => h.remove!();
                    });
                } else if (handle && typeof handle.remove === 'function') {
                    remove = () => handle.remove!();
                }
            } catch {
                /* the document event below still fires once a listener exists */
            }
        }
        document.addEventListener('backbutton', back);
        return () => {
            document.removeEventListener('backbutton', back);
            if (remove) remove();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const openDetail = (d: { kind: 'channel'; index: number } | { kind: 'live'; id: string } | { kind: 'series'; id: string }) => {
        setDetail(d);
        try {
            window.scrollTo({ top: 0 });
        } catch {
            /* older WebViews */
        }
        if (!pushed.current) keepSpare();
    };

    const closeDetail = () => {
        if (pushed.current) {
            window.history.back();
            return;
        }
        setDetail(null);
    };

    useEffect(() => {
        try {
            window.localStorage.setItem(FAV_KEY, JSON.stringify(favs));
        } catch {
            /* private mode: favourites just do not persist */
        }
    }, [favs]);

    const changeTab = (t: Tab) => {
        if (detail) setDetail(null);
        setTab(t);
        rememberTab(t);
        try {
            window.scrollTo({ top: 0 });
        } catch {
            /* older WebViews */
        }
    };

    const toggleFav = (id: number) =>
        setFavs((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    const openChannel = (i: number) => {
        setSel(i);
        setDaySel(0);
        setTab('channels');
        openDetail({ kind: 'channel', index: i });
    };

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

    const sourceNote = data.source === 'network' ? '' : data.source === 'cache' ? ' · من الذاكرة' : ' · نسخة التطبيق';

    // Only offer the button where a push can actually arrive (the site in a browser, not
    // the WebView inside the APK).
    const canRemind = remindersSupported();
    const [reminders, setReminders] = useState<Reminder[]>(loadReminders);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);

    // The push key and the service worker are fetched at launch so the tap itself does
    // no slow work: Safari only shows the permission prompt inside the gesture.
    useEffect(() => {
        primeReminders();
        primeNativePush();
    }, []);

    useEffect(() => {
        if (!note) return;
        const t = window.setTimeout(() => setNote(null), 8000);
        return () => window.clearTimeout(t);
    }, [note]);

    const onRemind = async (entry: Entry) => {
        const r = reminderFor(entry.iso, entry.title, channel.name);
        if (reminders.some((x) => x.id === r.id)) {
            await cancelReminder(r);
            setReminders(loadReminders());
            setNote('اتشال التذكير.');
            return;
        }
        setBusyId(r.id);
        const result = await addReminder(r);
        setBusyId(null);
        setReminders(loadReminders());
        setNote(resultMessage(result));
    };

    const remindedIds = new Set(reminders.map((r) => r.id));

    const liveOpen =
        detail?.kind === 'live' ? liveChannels.find((l) => l.id === detail.id) || null : null;
    const seriesOpen =
        detail?.kind === 'series' ? ramadanSeries.find((s) => s.id === detail.id) || null : null;

    return (
        <div className="tv-app">
            <header className="tv-head">
                <h1>
                    <svg className="tv-mark" viewBox="142 150 228 212" aria-hidden="true" focusable="false">
                        <mask id="nowon-ring-gap" maskUnits="userSpaceOnUse" x="142" y="150" width="228" height="212">
                            <rect x="142" y="150" width="228" height="212" fill="#fff" />
                            <circle cx="256" cy="256" r="60" fill="#000" />
                        </mask>
                        <g mask="url(#nowon-ring-gap)" fill="currentColor">
                            <rect x="142" y="150" width="40" height="212" />
                            <rect x="330" y="150" width="40" height="212" />
                            <polygon points="142,150 188,150 366,362 320,362" />
                        </g>
                        <circle cx="256" cy="256" r="50" fill="none" stroke="#ff3b30" strokeWidth="20" />
                    </svg>
                    <span>NowOn</span>
                </h1>
                <div className="tv-head-end">
                    <p className="tv-stamp">
                        {MENU.head.updated}{' '}
                        {dayWord(data.generatedAt, now) === 'النهارده'
                            ? ''
                            : dayWord(data.generatedAt, now) + ' '}
                        {clock(data.generatedAt)}
                    </p>
                    <button
                        type="button"
                        className="tv-burger"
                        aria-label={MENU.title}
                        aria-expanded={menu}
                        onClick={() => {
                            setMenu(true);
                            setMenuItem(null);
                            setMenuUpdate('idle');
                        }}
                    >
                        <span />
                        <span />
                        <span />
                    </button>
                </div>
            </header>

            {note && (
                <div className="tv-note" role="status">
                    {note}
                </div>
            )}

            {(stale || cov.softOld) && (
                <div className={stale ? 'tv-stale is-hard' : 'tv-stale'} role="status">
                    <p className="tv-stale-title">{stale ? 'الجدول مش محدّث' : 'التحديث قديم'}</p>
                    <p className="tv-stale-hint">
                        {stale
                            ? `آخر يوم عندنا ${longDate(cov.lastDay)}، فمش بنقولك إيه شغال دلوقتي. افتح البث.`
                            : `آخر تحديث ${dayWord(data.generatedAt, now)} الساعة ${clock(data.generatedAt)}. المواعيد ممكن تكون اتغيرت.`}
                    </p>
                    <button type="button" className="tv-stale-btn" onClick={refresh} disabled={checking}>
                        {checking ? 'بيحدّث…' : 'حدّث'}
                    </button>
                </div>
            )}

            {tab === 'home' && <HomeView channels={channels} now={now} favs={favs} stale={stale} onOpen={openChannel} />}

            {tab === 'channels' && detail?.kind === 'channel' && (
                <>
                    <DetailHead title={channel.name} onBack={closeDetail} />

                    <nav className="tv-days" aria-label="الأيام">
                        {['النهارده', 'بكرة', 'بعده'].map((label, i) => {
                            const first = channel.days[dayFor(channel.days, now)];
                            const key = first && first.entries.length
                                ? shiftKey(first.entries[0].iso.slice(0, 10), i)
                                : '';
                            const has = i === 0 || channel.days.some(
                                (d) => d.entries.length > 0 && d.entries[0].iso.slice(0, 10) === key
                            );
                            if (!has) return null;
                            return (
                                <button
                                    key={label}
                                    type="button"
                                    className={i === daySel ? 'tv-daytab is-on' : 'tv-daytab'}
                                    aria-pressed={i === daySel}
                                    onClick={() => setDaySel(i)}
                                >
                                    {label}
                                </button>
                            );
                        })}
                    </nav>

                    <ChannelView
                        key={channel.id}
                        channel={channel}
                        now={now}
                        daySel={daySel}
                        stale={stale}
                        fav={favs.includes(channel.id)}
                        onFav={() => toggleFav(channel.id)}
                        reminded={remindedIds}
                        busyId={busyId}
                        onRemind={canRemind ? onRemind : undefined}
                    />
                </>
            )}

            {tab === 'channels' && detail?.kind !== 'channel' && (
                <>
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
                                    <button type="button" className="tv-pick" onClick={() => openChannel(i)}>
                                        {c.logo ? <img className="tv-logo" src={c.logo} alt="" /> : null}
                                        <span className="tv-pick-name">
                                            {c.name}
                                            {favs.includes(c.id) ? ' ★' : ''}
                                        </span>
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
                </>
            )}

            {tab === 'terrestrial' && liveOpen && (
                <>
                    <DetailHead title={liveOpen.name} onBack={closeDetail} />
                    <ChannelView
                        key={liveOpen.id}
                        channel={liveOpen}
                        now={now}
                        daySel={0}
                        stale={stale}
                        fav={false}
                        onFav={() => {}}
                        reminded={remindedIds}
                        busyId={busyId}
                    />
                </>
            )}

            {tab === 'terrestrial' && !liveOpen && (
                <TerrestrialView onOpen={(id) => openDetail({ kind: 'live', id })} />
            )}

            {tab === 'ramadan' && seriesOpen && (
                <>
                    <DetailHead title={seriesOpen.title} onBack={closeDetail} />
                    <SeriesView key={seriesOpen.id} series={seriesOpen} />
                </>
            )}

            {tab === 'ramadan' && !seriesOpen && (
                <RamadanView onOpen={(id) => openDetail({ kind: 'series', id })} />
            )}

            {tab === 'favs' && <FavsView channels={channels} now={now} favs={favs} onOpen={openChannel} />}

            <footer className="tv-foot">
                المواعيد بتوقيت القاهرة · آخر تحديث {dayWord(data.generatedAt, now)} {clock(data.generatedAt)}
                {sourceNote && <span className="tv-foot-note">{sourceNote}</span>}
            </footer>

            {apkUpdate.latest && (
                <div className="tv-update" role="status">
                    <span className="tv-update-text">
                        {apkUpdate.phase === 'downloading'
                            ? `${MENU.update.downloading} ${apkUpdate.progress}%`
                            : apkUpdate.phase === 'installing'
                              ? MENU.update.installing
                              : apkUpdate.phase === 'needsPermission'
                                ? MENU.update.needsPermission
                                : apkUpdate.phase === 'failed'
                                  ? `${MENU.update.failed} ${reasonText(apkUpdate.reason)}`
                                  : MENU.update.barNew}
                    </span>
                    <button
                        type="button"
                        className="tv-update-btn"
                        onClick={apkUpdate.install}
                        disabled={apkUpdate.phase === 'downloading' || apkUpdate.phase === 'installing'}
                    >
                        {apkUpdate.phase === 'downloading'
                            ? `${apkUpdate.progress}%`
                            : apkUpdate.phase === 'failed'
                              ? MENU.update.barRetry
                              : apkUpdate.phase === 'needsPermission'
                                ? MENU.update.barAllow
                                : MENU.update.barDownload}
                    </button>
                    {apkUpdate.phase === 'failed' && (
                        <button type="button" className="tv-update-btn" onClick={openApkPage}>
                            {MENU.update.barOpenLink}
                        </button>
                    )}
                    <button
                        type="button"
                        className="tv-update-x"
                        onClick={apkUpdate.dismiss}
                        aria-label="إخفاء"
                    >
                        ✕
                    </button>
                </div>
            )}

            {update.ready && (
                <div className="tv-update" role="status">
                    <span className="tv-update-text">فيه نسخة جديدة جاهزة</span>
                    <button
                        type="button"
                        className="tv-update-btn"
                        onClick={update.apply}
                        disabled={update.applying}
                    >
                        {update.applying ? 'بيتحدّث…' : 'تحديث'}
                    </button>
                </div>
            )}

            {menu && (
                <div className="tv-menu-wrap" role="dialog" aria-modal="true" aria-label={MENU.title}>
                    <button
                        type="button"
                        className="tv-menu-scrim"
                        aria-label="إغلاق"
                        onClick={() => setMenu(false)}
                    />
                    <div className="tv-menu">
                        <div className="tv-menu-top">
                            <span>{MENU.title}</span>
                            <button
                                type="button"
                                className="tv-menu-x"
                                aria-label="إغلاق"
                                onClick={() => setMenu(false)}
                            >
                                ✕
                            </button>
                        </div>

                        <button
                            type="button"
                            className="tv-menu-row"
                            aria-expanded={menuItem === 'about'}
                            onClick={() => setMenuItem(menuItem === 'about' ? null : 'about')}
                        >
                            {MENU.about.title}
                        </button>
                        {menuItem === 'about' && <p className="tv-menu-body">{MENU.about.body}</p>}

                        <button
                            type="button"
                            className="tv-menu-row"
                            aria-expanded={menuItem === 'who'}
                            onClick={() => setMenuItem(menuItem === 'who' ? null : 'who')}
                        >
                            {MENU.who.title}
                        </button>
                        {menuItem === 'who' && <p className="tv-menu-body">{MENU.who.body}</p>}

                        <button
                            type="button"
                            className="tv-menu-row"
                            onClick={() => {
                                openUrl(MENU.contact.url);
                                setMenu(false);
                            }}
                        >
                            {MENU.contact.title}
                        </button>

                        <button
                            type="button"
                            className="tv-menu-row"
                            aria-expanded={menuItem === 'update'}
                            onClick={() => {
                                // A tap only opens the panel and re-checks. It never starts
                                // a download, never opens the installer and never reloads:
                                // the only button that does any of that is inside the panel.
                                setMenuItem(menuItem === 'update' ? null : 'update');
                                setMenuUpdate('checking');
                                checkLatest().then((state) => setMenuUpdate(state));
                            }}
                        >
                            {MENU.update.title}
                            {apkUpdate.phase === 'downloading' && (
                                <span className="tv-menu-hint">
                                    {MENU.update.downloading} {apkUpdate.progress}%
                                </span>
                            )}
                            {apkUpdate.phase === 'installing' && (
                                <span className="tv-menu-hint">{MENU.update.installing}</span>
                            )}
                            {apkUpdate.phase === 'needsPermission' && (
                                <span className="tv-menu-hint">{MENU.update.needsPermission}</span>
                            )}
                            {apkUpdate.phase === 'failed' && (
                                <span className="tv-menu-hint">
                                    {MENU.update.failed} {reasonText(apkUpdate.reason)}
                                </span>
                            )}
                            {apkUpdate.phase !== 'failed' && lastFailure() && (
                                <span className="tv-menu-hint">
                                    {MENU.update.lastFail} {reasonText(lastFailure())}
                                </span>
                            )}
                            {apkUpdate.phase === 'idle' && menuUpdate === 'checking' && (
                                <span className="tv-menu-hint">{MENU.update.checking}</span>
                            )}
                            {apkUpdate.phase === 'idle' && menuUpdate === 'latest' && (
                                <span className="tv-menu-hint">{MENU.update.latest}</span>
                            )}
                            {apkUpdate.phase === 'idle' && menuUpdate === 'newer' && (
                                <span className="tv-menu-hint">{MENU.update.newer}</span>
                            )}
                            <span className="tv-menu-hint">
                                {versionLine().newer
                                    ? `${MENU.update.youHave} ${versionLine().mine} · ${MENU.update.available} ${versionLine().newer}`
                                    : `${MENU.update.versionOn} ${versionLine().mine}`}
                            </span>
                        </button>
                        {menuItem === 'update' && (
                            <div className="tv-menu-body">
                                {apkUpdate.latest || menuUpdate === 'newer' ? (
                                    <>
                                        <p>{MENU.update.body}</p>
                                        <button
                                            type="button"
                                            className="tv-stale-btn"
                                            disabled={
                                                apkUpdate.phase === 'downloading' ||
                                                apkUpdate.phase === 'installing'
                                            }
                                            onClick={() => void apkUpdate.install()}
                                        >
                                            {apkUpdate.phase === 'downloading'
                                                ? `${MENU.update.downloading} ${apkUpdate.progress}%`
                                                : MENU.update.start}
                                        </button>
                                    </>
                                ) : (
                                    <p>{MENU.update.upToDate}</p>
                                )}
                                {apkUpdate.phase === 'failed' && (
                                    <p className="tv-menu-hint">
                                        {MENU.update.failed} {reasonText(apkUpdate.reason)}
                                    </p>
                                )}
                                {lastFailure() && apkUpdate.phase !== 'failed' && (
                                    <p className="tv-menu-hint">
                                        {MENU.update.lastFail} {reasonText(lastFailure())}
                                    </p>
                                )}
                                <p className="tv-menu-hint">
                                    <button type="button" className="tv-stale-btn" onClick={openApkPage}>
                                        {MENU.update.barOpenLink}
                                    </button>
                                </p>
                            </div>
                        )}

                        {sattvAvailable() && (
                            <button
                                type="button"
                                className="tv-menu-row"
                                disabled={sattv.phase === 'running' || sattv.phase === 'uploading'}
                                onClick={() => {
                                    // One tap does the whole thing: no page opens and there is
                                    // nothing for him to understand. The row says what is
                                    // happening and what happened.
                                    if (sattv.phase === 'running' || sattv.phase === 'uploading') return;
                                    startSattv();
                                }}
                            >
                                {MENU.sattv.title}
                                {sattv.phase !== 'idle' && (
                                    <span className="tv-menu-hint">{sattv.text}</span>
                                )}
                                {sattv.detail && sattv.phase !== 'idle' && (
                                    <span className="tv-menu-hint">{sattv.detail}</span>
                                )}
                                {sattv.phase === 'idle' && satTvWaitMinutes() > 0 && (
                                    <span className="tv-menu-hint">
                                        {MENU.sattv.slowDown}{' '}
                                        {MENU.sattv.tryIn.replace('{min}', String(satTvWaitMinutes()))}
                                    </span>
                                )}
                                {sattv.phase === 'idle' && sattvCrash && (
                                    <span className="tv-menu-hint">{MENU.sattv.crashed}</span>
                                )}
                            </button>
                        )}
                    </div>
                </div>
            )}

            <TabBar tab={tab} onTab={changeTab} />
        </div>
    );
}
