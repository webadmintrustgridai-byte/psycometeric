/** The parts that every workspace screen is made of. Edit shared/workspaces/ui, then run sync.mjs. */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import "./kit.css";

/* ------------------------------------------------------------------------------- server */

export class ServerError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** Sends one action. The session is in a cookie that this page cannot read. */
export async function call<T>(endpoint: string, action: string, body: object = {}): Promise<T> {
  const csrf = /(?:^|; )trustgrid_csrf=([^;]+)/.exec(document.cookie)?.[1];
  let response: Response;
  let reply: { success?: boolean; message?: string; error?: string; data?: T } | null;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        ...(csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {}),
      },
      body: JSON.stringify({ ...body, action }),
    });
    reply = await response.json().catch(() => null);
  } catch {
    throw new ServerError("The service could not be reached. Check your connection.", 0);
  }
  if (!response.ok || !reply?.success) {
    const message = reply?.message ?? reply?.error ?? "Something went wrong. Please try again.";
    throw new ServerError(message, response.status);
  }
  return reply.data as T;
}

/** Loads one answer and keeps the old one on the screen while it loads again. */
export function useData<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data?: T; error?: ServerError }>({ key: "" });
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const data = await latest.current();
      if (mine === turn.current) setState({ key, data });
    } catch (error) {
      if (mine === turn.current) setState({ key, error: error as ServerError });
    }
  }, [key]);
  useEffect(() => {
    void reload();
  }, [reload]);
  const isCurrent = state.key === key;
  return { data: isCurrent ? state.data : undefined, error: isCurrent ? state.error : undefined, reload };
}

/* ----------------------------------------------------------------------------- address */

/** The open page is in the address after "#", so Back, Reload and links work. */
export function useAddress(first: string, hold?: { current: ((go: () => void) => void) | null }) {
  const read = () => (typeof window === "undefined" ? "" : window.location.hash.slice(1)) || first;
  const [address, setAddress] = useState(first);
  const current = useRef(first);
  useEffect(() => {
    const follow = () => {
      const next = read();
      if (next === current.current) return;
      const open = () => {
        current.current = next;
        window.history.replaceState(window.history.state, "", `#${next}`);
        setAddress(next);
        window.scrollTo(0, 0);
      };
      if (hold?.current) {
        window.history.replaceState(window.history.state, "", `#${current.current}`);
        hold.current(open);
      } else open();
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the first page does not change
  }, []);
  const [page = first, id = ""] = address.split("/");
  return { page, id, go: (next: string) => void (window.location.hash = next) };
}

/* ------------------------------------------------------------------------------- words */

const FORMAT = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
export const when = (value: string | null | undefined) => {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? FORMAT.format(date) : "–";
};
export const clock = (seconds: number | null) =>
  seconds === null ? "" : `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
export const percent = (value: number | null | undefined) =>
  value === null || value === undefined ? "–" : `${Math.round(value * 10) / 10}%`;
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join("");

export type Unit = { id: string; kind: string; name: string; aliases: string[]; active: boolean };
/** Some forms stored "&" as "&amp;", sometimes more than once. */
export const clean = (value: string | null | undefined) => {
  let result = (value ?? "").replace(/\s+/g, " ").trim();
  while (/&amp;/i.test(result)) result = result.replace(/&amp;/gi, "&");
  return result;
};
const same = (value: string) => clean(value).toLowerCase().replace(/\s*&\s*/g, " & ");
/** Joins the spellings that Setup Master lists under one name. */
export function createNames(units: Unit[], kind: string) {
  const names = new Map<string, string>();
  for (const unit of units) {
    if (unit.kind !== kind || !unit.active) continue;
    for (const spelling of [unit.name, ...unit.aliases]) names.set(same(spelling), unit.name);
  }
  return {
    isKnown: (value: string | null) => names.has(same(value ?? "")),
    of: (value: string | null) => names.get(same(value ?? "")) ?? (clean(value) || "Not given"),
  };
}
export function countBy<T>(list: T[], of: (item: T) => string): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(of(item), (counts.get(of(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/* ------------------------------------------------------------------------------- icons */

const ICONS = {
  home: "M3 11 12 4l9 7v9H3zM9 20v-6h6v6",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0-1-6M22 20a6 6 0 0 0-5-6",
  star: "M12 3l2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.8z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
  chart: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  cog: "M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2",
  key: "M15 9a4 4 0 1 0-4 4l1 0 8 8M17 18l2-2M9 9h.01",
};
export type IconName = keyof typeof ICONS;
const Icon = ({ name }: { name: IconName }) => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/* ------------------------------------------------------------------------------- frame */

export type NavItem = { to: string; label: string; icon: IconName };
export function Shell(props: {
  title: string;
  caption: string;
  product: string;
  nav: NavItem[];
  page: string;
  user: { name: string; role: string };
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [isSmall, setSmall] = useState(false);
  return (
    <div className="tgw">
      <div className={`tgw-app${isSmall ? " small" : ""}`}>
        <aside className="side">
          <div className="brand">
            <img src="/trustgrid-logo.png" alt="" />
            <div className="lbl">
              TRUSTGRID.AI
              <small>{props.product}</small>
            </div>
          </div>
          <nav className="nav" aria-label="Main">
            {props.nav.map((item) => (
              <a key={item.to} href={`#${item.to}`} title={item.label} aria-label={item.label} aria-current={item.to === props.page ? "page" : undefined}>
                <Icon name={item.icon} />
                <span className="lbl">{item.label}</span>
              </a>
            ))}
          </nav>
          <div className="side-end">
            <button type="button" onClick={props.onSignOut}>
              {isSmall ? "Exit" : "Sign out"}
            </button>
            <button type="button" className="fold" aria-label={isSmall ? "Open the menu" : "Collapse the menu"} onClick={() => setSmall(!isSmall)}>
              {isSmall ? "»" : "« Collapse"}
            </button>
          </div>
        </aside>
        <main className="main" id="main-content" tabIndex={-1}>
          <header className="top">
            <div>
              <h1>{props.title}</h1>
              <p className="cap">{props.caption}</p>
            </div>
            <div className="me">
              <div className="av" aria-hidden="true">
                {initials(props.user.name)}
              </div>
              <div>
                <b>{props.user.name}</b>
                <br />
                {props.user.role}
              </div>
            </div>
          </header>
          {props.children}
        </main>
      </div>
    </div>
  );
}

export function Door({ children }: { children: ReactNode }) {
  return (
    <div className="tgw">
      <main className="door">
        <div className="card">
          <img src="/trustgrid-logo.png" alt="TRUSTGRID.AI" />
          {children}
        </div>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------------------- pieces */

export const Card = ({ title, extra, children, className = "" }: { title?: ReactNode; extra?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={`card ${className}`}>
    {(title || extra) && (
      <div className="head">
        <h2>{title}</h2>
        {extra}
      </div>
    )}
    {children}
  </section>
);

const TONES: Record<string, string> = {
  Submitted: "ok", Active: "ok", Shortlisted: "ok", Success: "ok", Draft: "info", Invited: "info", Waitlisted: "info",
  "Not started": "wait", Pending: "wait", Deactivated: "bad", Rejected: "bad", Refused: "bad",
};
export const Tag = ({ children }: { children: string }) => <span className={`tag ${TONES[children] ?? "info"}`}>{children}</span>;

export type Kpi = { label: string; value: ReactNode; note?: string; to?: string };
export function Kpis({ items }: { items: Kpi[] }) {
  return (
    <div className={`grid k${Math.min(6, Math.max(4, items.length))}`}>
      {items.map((item) => {
        const inside = (
          <>
            <span>{item.label}</span>
            <b>{item.value}</b>
            <small>{item.note}</small>
          </>
        );
        return item.to ? (
          <button type="button" key={item.label} className="card kpi" onClick={() => (window.location.hash = item.to ?? "")}>
            {inside}
          </button>
        ) : (
          <div key={item.label} className="card kpi">
            {inside}
          </div>
        );
      })}
    </div>
  );
}

export const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="facts">
    {items.map(([label, value]) => {
      const isMissing = value === null || value === undefined || value === "";
      return (
        <div key={label}>
          <dt>{label}</dt>
          <dd className={isMissing ? "na" : undefined}>{isMissing ? "Not Available" : value}</dd>
        </div>
      );
    })}
  </dl>
);

export function Tabs({ items, value, onChange }: { items: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const move = (event: React.KeyboardEvent, index: number) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next = items[(index + step + items.length) % items.length];
    if (!step || !next) return;
    onChange(next.id);
    (event.currentTarget.parentElement?.children[items.indexOf(next)] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="tabs" role="tablist">
      {items.map((item, index) => (
        <button type="button" role="tab" key={item.id} aria-selected={item.id === value} tabIndex={item.id === value ? 0 : -1} onClick={() => onChange(item.id)} onKeyDown={(event) => move(event, index)}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

export const Loading = () => (
  <div className="grid" role="status">
    <span className="vh">Loading</span>
    <div className="skel" />
    <div className="skel" style={{ height: 260 }} />
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
export const Alert = ({ children, tone = "bad", onRetry }: { children: ReactNode; tone?: "bad" | "wait" | "info" | "ok"; onRetry?: (() => void) | undefined }) => (
  <div className={`alert ${tone}`} role={tone === "bad" ? "alert" : undefined}>
    <span>{children}</span>
    {onRetry && (
      <button type="button" className="btn slim" onClick={onRetry}>
        Try again
      </button>
    )}
  </div>
);

export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

/** Runs a change, shows that it is running and says how it ended. */
export function useTask() {
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; isError: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.isError ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const run = async <T,>(work: () => Promise<T>, done?: string): Promise<{ ok: true; value: T } | { ok: false }> => {
    setBusy(true);
    try {
      const value = await work();
      if (done) setToast({ text: done, isError: false });
      return { ok: true, value };
    } catch (error) {
      setToast({ text: (error as Error).message, isError: true });
      return { ok: false };
    } finally {
      setBusy(false);
    }
  };
  const message = (
    <div aria-live="polite">{toast && <div className={`toast${toast.isError ? " err" : ""}`}>{toast.text}</div>}</div>
  );
  return { busy, run, message };
}

/* ------------------------------------------------------------------------------- table */

export type Column<T> = { id: string; label: string; cell: (row: T) => ReactNode; sort?: (row: T) => string | number | null; isNumber?: boolean };
const PAGE = 50;
export function Table<T extends { id: string }>(props: {
  columns: Column<T>[];
  rows: T[];
  empty: ReactNode;
  first?: { id: string; down?: boolean };
  picked?: Set<string>;
  onPick?: (picked: Set<string>) => void;
  nameOf?: (row: T) => string;
}) {
  const { columns, rows, picked, onPick } = props;
  const [order, setOrder] = useState(props.first ?? null);
  const [shown, setShown] = useState(PAGE);
  const sorted = useMemo(() => {
    const sort = columns.find((column) => column.id === order?.id)?.sort;
    if (!sort || !order) return rows;
    const sign = order.down ? -1 : 1;
    return [...rows].sort((a, b) => {
      const x = sort(a);
      const y = sort(b);
      // Rows without a value stay at the end in both directions.
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return sign * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
    });
  }, [rows, columns, order]);
  if (rows.length === 0) return <Empty>{props.empty}</Empty>;
  const isAll = Boolean(picked) && rows.every((row) => picked?.has(row.id));
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {onPick && (
                <th style={{ width: 30 }}>
                  <input type="checkbox" aria-label="Select all in this list" checked={isAll} onChange={() => onPick(isAll ? new Set() : new Set(rows.map((row) => row.id)))} />
                </th>
              )}
              {columns.map((column) => {
                const isOn = order?.id === column.id;
                return (
                  <th key={column.id} className={column.isNumber ? "n" : undefined} aria-sort={isOn ? (order.down ? "descending" : "ascending") : undefined}>
                    {column.sort ? (
                      <button type="button" onClick={() => setOrder({ id: column.id, down: isOn ? !order.down : Boolean(column.isNumber) })}>
                        {column.label} {isOn ? (order.down ? "↓" : "↑") : ""}
                      </button>
                    ) : (
                      column.label || <span className="vh">Actions</span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, shown).map((row) => (
              <tr key={row.id}>
                {onPick && picked && (
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Select ${props.nameOf?.(row) ?? ""}`}
                      checked={picked.has(row.id)}
                      onChange={() => {
                        const next = new Set(picked);
                        if (!next.delete(row.id)) next.add(row.id);
                        onPick(next);
                      }}
                    />
                  </td>
                )}
                {columns.map((column) => (
                  <td key={column.id} className={column.isNumber ? "n" : column.label === "" ? "end" : undefined}>
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > shown && (
        <div className="row between" style={{ marginTop: 12 }}>
          <span className="note">
            {shown} of {sorted.length}
          </span>
          <button type="button" className="btn slim" onClick={() => setShown(shown + PAGE)}>
            Show more
          </button>
        </div>
      )}
    </>
  );
}

export function Filter({ label, value, options, onChange }: { label: string; value: string; options: (string | [string, string])[]; onChange: (value: string) => void }) {
  return (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{label}</option>
      {options.map((option) => {
        const [id, name] = typeof option === "string" ? [option, option] : option;
        return (
          <option key={id} value={id}>
            {name}
          </option>
        );
      })}
    </select>
  );
}

/* ------------------------------------------------------------------------------- charts */

export function Donut({ done, rest, doneLabel, restLabel }: { done: number; rest: number; doneLabel: string; restLabel: string }) {
  const total = done + rest;
  if (total === 0) return <Empty>No students are assigned yet.</Empty>;
  const around = 2 * Math.PI * 52;
  const part = (done / total) * around;
  return (
    <div className="row" style={{ gap: 24 }}>
      <svg className="chart" width="140" height="140" viewBox="0 0 140 140" role="img" aria-label={`${done} ${doneLabel}, ${rest} ${restLabel}`}>
        <g fill="none" strokeWidth="18" transform="rotate(-90 70 70)">
          <circle cx="70" cy="70" r="52" stroke="#b9cdf0" />
          {done > 0 && <circle cx="70" cy="70" r="52" stroke="#2a78d6" strokeDasharray={`${rest > 0 ? Math.max(1, part - 2) : part} ${around}`} />}
        </g>
        <text x="70" y="72" textAnchor="middle" className="center">
          {Math.round((done / total) * 100)}%
        </text>
        <text x="70" y="90" textAnchor="middle">
          {doneLabel}
        </text>
      </svg>
      <div className="key">
        <span>
          <i style={{ background: "#2a78d6" }} />
          {done} {doneLabel}
        </span>
        <span>
          <i style={{ background: "#b9cdf0" }} />
          {rest} {restLabel}
        </span>
      </div>
    </div>
  );
}

export function Bars({ items, unit = "" }: { items: [string, number][]; unit?: string }) {
  const max = Math.max(1, ...items.map((item) => item[1]));
  if (items.length === 0) return <Empty>Nothing to show yet.</Empty>;
  return (
    <div className="bars">
      {items.map(([name, value]) => (
        <div key={name} title={`${name}: ${value}${unit}`}>
          <span>{name}</span>
          <span>{value > 0 && <i style={{ width: `${(value / max) * 100}%` }} />}</span>
          <b>
            {value}
            {unit}
          </b>
        </div>
      ))}
    </div>
  );
}

/** How many things happened on each of the last days. */
export function Days({ dates, days = 14, what }: { dates: (string | null)[]; days?: number; what: string }) {
  const list = Array.from({ length: days }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - (days - 1 - i));
    const key = day.toDateString();
    return { label: `${day.getDate()}/${day.getMonth() + 1}`, count: dates.filter((d) => d && new Date(d).toDateString() === key).length };
  });
  const max = Math.max(1, ...list.map((day) => day.count));
  const top = max < 4 ? max : Math.ceil(max / 4) * 4;
  const ticks = top < 4 ? Array.from({ length: top + 1 }, (_, i) => i) : [0, top / 4, top / 2, (top * 3) / 4, top];
  const x = (i: number) => 30 + (i * 420) / (days - 1);
  const y = (n: number) => 132 - (n / top) * 112;
  return (
    <svg className="chart" viewBox="0 0 470 160" width="100%" role="img" aria-label={`${what} on each day: ${list.map((day) => `${day.label} ${day.count}`).join(", ")}`}>
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1="30" x2="450" y1={y(tick)} y2={y(tick)} stroke="#e2e8f0" />
          <text x="22" y={y(tick) + 4} textAnchor="end">
            {tick}
          </text>
        </g>
      ))}
      <polyline points={list.map((day, i) => `${x(i)},${y(day.count)}`).join(" ")} fill="none" stroke="#2a78d6" strokeWidth="2" />
      {list.map((day, i) => (
        <g key={day.label}>
          <circle cx={x(i)} cy={y(day.count)} r="4.5" fill="#2a78d6" stroke="#fff" strokeWidth="2" />
          <rect x={x(i) - 15} y="10" width="30" height="125" fill="transparent">
            <title>{`${day.label}: ${day.count}`}</title>
          </rect>
          {i % 2 === (days - 1) % 2 && (
            <text x={x(i)} y="153" textAnchor="middle">
              {day.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
