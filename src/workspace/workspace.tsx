/** The workspace of reviewers, limited admins and the Super Admin. Edit shared/workspaces/ui, then run sync.mjs. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Alert, Bars, Card, Days, Dialog, Donut, Door, Empty, Facts, Filter, Kpis, Loading, Shell, Table, Tabs, Tag,
  call, clock, countBy, createNames, percent, useAddress, useData, useTask, when,
  type Column, type NavItem, type Unit,
} from "./kit";

const API = "/api/workspace";
type Criterion = { id: string; key: string; label: string; max: number; weight: number; active: boolean };
type Me = { role: "reviewer" | "admin" | "super_admin"; name: string; email: string; code: string | null; permissions: string[]; criteria: Criterion[]; units: Unit[]; requiredVideos: number; shortlistLimit?: number; reviewerCount?: number };
type State = "none" | "draft" | "submitted";
type Review = { reviewerId: string; status: State; percent: number | null; submittedAt: string | null };
type Decision = "pending" | "shortlisted" | "waitlisted" | "rejected";
type Student = {
  id: string; name: string; branch: string | null; college: string | null; batchId: string | null; applied: boolean; videos: number;
  evaluation?: State; percent?: number | null; submittedAt?: string | null; decision?: Decision; reviews?: Review[];
};
type Reviewer = { id: string; code: string; name: string; status: string; assigned: number; submitted: number; drafts: number; average?: number | null };
type Board = { students: Student[]; reviewers?: Reviewer[] };
type School = { percent: number | null; obtained: number | null; max: number | null; board: string; year: number | null };
type Evaluation = { id: string; status: State; scores: Record<string, number>; notes: Record<string, string>; comment: string; recommendation: string | null; percent: number | null; revision: number; submittedAt: string | null; updatedAt: string };
type Video = { id: string; title: string; seconds: number | null; submittedAt: string | null };
type Profile = {
  id: string; name: string; email: string; mobile: string | null; batchId: string | null;
  application: null | { id: string; status: string; degree: string; branch: string; college: string; passingYear: number | null; cgpa: number | null; mpeCutOff: number | null; tenth: School; twelfth: School; mpc: { subjects: { label: string; obtained: number | null; max: number | null }[]; percent: number | null } };
  videos: Video[];
  attempts: { assessment: string; set: string; status: string; score: number | null; max: number | null; seconds: number | null; finishedAt: string | null }[];
  projects: { title: string; description: string; status: string; links: { label: string; url: string }[] }[];
  evaluation?: Evaluation | null;
  decision?: { decision: Decision; reason: string; at: string } | null;
  reviews?: { reviewerId: string; code: string; name: string; status: State; evaluation: Evaluation | null }[];
};
type Names = { department: ReturnType<typeof createNames>; institution: ReturnType<typeof createNames>; batch: (id: string | null) => string };
type Hold = { current: ((go: () => void) => void) | null };
type Context = { me: Me; names: Names; task: ReturnType<typeof useTask>; go: (to: string) => void };

const CAPTIONS = {
  reviewer: ["Reviewer Workspace", "A centralized evaluation workspace to review student profiles, academic performance, assessment results and video submissions."],
  admin: ["Admin Workspace", "The student information and review progress that the Super Admin opened for you."],
  super_admin: ["Super Admin Workspace", "Centralized administration, assessment intelligence, reviewer management and student selection across all applications."],
} as const;
const ROLES = { reviewer: "Reviewer", admin: "Admin", super_admin: "Super Admin" };
const STATES: Record<State, string> = { none: "Not started", draft: "Draft", submitted: "Submitted" };
const DECISIONS: Record<Decision, string> = { pending: "Pending", shortlisted: "Shortlisted", waitlisted: "Waitlisted", rejected: "Rejected" };
const RECOMMENDATIONS: [string, string][] = [["strongly_recommend", "Strongly recommend"], ["recommend", "Recommend"], ["hold", "Hold"], ["do_not_recommend", "Do not recommend"]];
const recommendation = (id: string | null) => RECOMMENDATIONS.find(([key]) => key === id)?.[1] ?? null;
const average = (list: (number | null | undefined)[]) => {
  const values = list.filter((value): value is number => typeof value === "number");
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};
const submitted = (s: Student) => (s.reviews ?? []).filter((r) => r.status === "submitted");
const mean = (s: Student) => average(submitted(s).map((r) => r.percent));
const BANDS = ["0–20%", "21–40%", "41–60%", "61–80%", "81–100%"];
const bands = (values: number[]): [string, number][] => BANDS.map((name, i) => [name, values.filter((v) => Math.min(4, Math.max(0, Math.ceil(v / 20) - 1)) === i).length]);

export function Workspace({ home, product, onSignIn, onSignOut }: { home: { to: string; label: string } | null; product: string; onSignIn: () => void; onSignOut: () => void }) {
  const { data: me, error, reload } = useData(() => call<Me>(API, "me"), "me");
  if (error) {
    return (
      <Door>
        <h1>{error.status === 401 ? "Please sign in" : "This workspace did not open"}</h1>
        <p className="note" style={{ margin: "8px 0 16px" }}>{error.message}</p>
        <div className="row">
          {error.status === 401 ? <button type="button" className="btn pri" onClick={onSignIn}>Go to sign in</button>
            : error.status === 403 ? <button type="button" className="btn pri" onClick={onSignOut}>Sign out</button>
            : <button type="button" className="btn pri" onClick={() => void reload()}>Try again</button>}
        </div>
      </Door>
    );
  }
  if (!me) return <div className="tgw"><div className="main"><Loading /></div></div>;
  return <Inside me={me} home={home} product={product} onSignOut={onSignOut} />;
}

function Inside({ me, home, product, onSignOut }: { me: Me; home: { to: string; label: string } | null; product: string; onSignOut: () => void }) {
  const hold = useRef<((go: () => void) => void) | null>(null);
  const { page, id, go } = useAddress("home", hold);
  const task = useTask();
  const names = useMemo<Names>(() => {
    const batches = new Map(me.units.filter((u) => u.kind === "batch").map((u) => [u.id, u.name]));
    return { department: createNames(me.units, "department"), institution: createNames(me.units, "institution"), batch: (batch) => batches.get(batch ?? "") ?? "No batch" };
  }, [me.units]);
  const board = useData(() => call<Board>(API, "board"), "board");
  const shown = useRef(page);
  const { reload } = board;
  useEffect(() => {
    // Coming back from a student shows what has changed since.
    if (shown.current !== page) void reload();
    shown.current = page;
  }, [page, reload]);
  const isSuper = me.role === "super_admin";
  const nav: NavItem[] = [
    { to: "home", label: "Dashboard", icon: "home" },
    ...(me.role !== "admin" || me.permissions.includes("view_students") ? [{ to: "students", label: me.role === "reviewer" ? "My students" : "Students", icon: "people" } as const] : []),
    ...(isSuper ? [{ to: "compare", label: "Compare", icon: "chart" } as const, { to: "selection", label: "Selection", icon: "star" } as const] : []),
  ];
  const context: Context = { me, names, task, go };
  const [title, caption] = CAPTIONS[me.role];
  const { data } = board;
  return (
    <Shell title={title} caption={caption} product={product} nav={nav} page={page === "student" ? "students" : page} user={{ name: me.name, role: ROLES[me.role] + (me.code ? ` · ${me.code}` : "") }} onSignOut={onSignOut}>
      {isSuper && home && <p><a href={home.to} style={{ color: "var(--blue)" }}>{home.label}</a></p>}
      {page === "student" ? <StudentPage key={id} id={id} {...context} hold={hold} />
        : board.error ? <Alert onRetry={() => void reload()}>{board.error.message}</Alert>
        : !data ? <Loading />
        : page === "students" ? <StudentList board={data} {...context} />
        : page === "compare" && isSuper ? <Compare board={data} {...context} />
        : page === "selection" && isSuper ? <Selection board={data} {...context} reload={reload} />
        : me.role === "reviewer" ? <ReviewerHome students={data.students} {...context} /> : <AdminHome board={data} {...context} />}
      {task.message}
    </Shell>
  );
}

/* -------------------------------------------------------------------------- dashboards */

function ReviewerHome({ students, names, go }: Context & { students: Student[] }) {
  const done = students.filter((s) => s.evaluation === "submitted");
  const drafts = students.filter((s) => s.evaluation === "draft").length;
  const scores = done.flatMap((s) => (typeof s.percent === "number" ? [s.percent] : []));
  const next = students.find((s) => s.evaluation === "draft") ?? students.find((s) => s.evaluation === "none");
  const open = students.length - done.length;
  return (
    <>
      <Kpis items={[
        { label: "Assigned students", value: students.length, to: "students" },
        { label: "Submitted", value: done.length, note: "locked after you submit" },
        { label: "In progress", value: drafts, note: "saved as a draft" },
        { label: "Not started", value: open - drafts },
        { label: "My average score", value: percent(average(scores)) },
      ]} />
      {next && (
        <Card>
          <div className="row between">
            <div><h2>{next.evaluation === "draft" ? "Continue your draft" : "Next student"}</h2><p>{next.name} <span className="note">· {names.department.of(next.branch)} · {next.videos} videos</span></p></div>
            <button type="button" className="btn pri" onClick={() => go(`student/${next.id}`)}>{next.evaluation === "draft" ? "Continue" : "Start the evaluation"}</button>
          </div>
        </Card>
      )}
      {students.length === 0 && <Card><Empty>No students are assigned to you yet. The Super Admin gives you students.</Empty></Card>}
      {students.length > 0 && (
        <div className="grid c2">
          <Card title="Completion"><Donut done={done.length} rest={open} doneLabel="submitted" restLabel="open" /></Card>
          <Card title="Submitted each day"><Days dates={done.map((s) => s.submittedAt ?? null)} what="Evaluations submitted" /></Card>
          <Card title="Students by department"><Bars items={countBy(students, (s) => names.department.of(s.branch))} /></Card>
          <Card title="My scores">{scores.length ? <Bars items={bands(scores)} /> : <Empty>Scores appear after your first submission.</Empty>}</Card>
          <BatchProgress title="Progress by batch" groups={countBy(students, (s) => names.batch(s.batchId)).map(([name, total]) => [name, done.filter((s) => names.batch(s.batchId) === name).length, total])} />
        </div>
      )}
    </>
  );
}

const BatchProgress = ({ title, groups }: { title: string; groups: [string, number, number][] }) => (
  <Card title={title}>
    {groups.length === 0 ? <Empty>Nothing to show yet.</Empty> : (
      <div className="stack">
        {groups.map(([name, done, total]) => (
          <div key={name}>
            <div className="row between"><span>{name}</span><b>{done} of {total}</b></div>
            <div style={{ height: 8, borderRadius: 4, background: "#dce6f7", marginTop: 5 }}><div style={{ width: `${total ? (done / total) * 100 : 0}%`, height: 8, borderRadius: 4, background: "var(--bar)" }} /></div>
          </div>
        ))}
      </div>
    )}
  </Card>
);

function AdminHome({ board, me, names, go }: Context & { board: Board }) {
  const { students, reviewers = [] } = board;
  const isSuper = me.role === "super_admin";
  const sees = (right: string) => isSuper || me.permissions.includes(right);
  const reviews = students.flatMap(submitted);
  const need = me.reviewerCount ?? 0;
  const isDone = (s: Student) => submitted(s).length >= need;
  const complete = students.filter(isDone);
  const shortlisted = students.filter((s) => s.decision === "shortlisted").length;
  if (!sees("view_students") && !sees("view_progress")) return <Card><Empty>The Super Admin has not given you any rights yet.</Empty></Card>;
  return (
    <>
      <Kpis items={[
        ...(sees("view_students") ? [
          { label: "Students", value: students.length, to: "students" },
          { label: "Applications", value: students.filter((s) => s.applied).length, note: "received" },
          { label: "All videos recorded", value: students.filter((s) => s.videos >= me.requiredVideos).length, note: `${me.requiredVideos} videos each` },
        ] : []),
        ...(isSuper ? [
          { label: "Fully reviewed", value: complete.length, note: `by ${need} reviewers` },
          { label: "Average score", value: percent(average(reviews.map((r) => r.percent))) },
          { label: "Shortlisted", value: `${shortlisted} of ${me.shortlistLimit}`, to: "selection" },
        ] : []),
      ]} />
      {sees("view_progress") && <ReviewerProgress reviewers={reviewers} isSuper={isSuper} />}
      {sees("view_students") && (
        <div className="grid c2">
          {isSuper && <Card title="Fully reviewed students"><Donut done={complete.length} rest={students.length - complete.length} doneLabel="reviewed" restLabel="open" /></Card>}
          {isSuper && <Card title="Evaluations each day"><Days dates={reviews.map((r) => r.submittedAt)} what="Evaluations submitted" /></Card>}
          <Card title="Students by department"><Bars items={countBy(students, (s) => names.department.of(s.branch)).slice(0, 10)} /></Card>
          {isSuper && <Card title="Average score of each student">{reviews.length ? <Bars items={bands(students.flatMap((s) => mean(s) ?? []))} /> : <Empty>No evaluation is submitted yet.</Empty>}</Card>}
          {isSuper && <BatchProgress title="Fully reviewed by batch" groups={countBy(students, (s) => names.batch(s.batchId)).map(([name, total]) => [name, complete.filter((s) => names.batch(s.batchId) === name).length, total])} />}
          <Card title="Students by institution"><Bars items={countBy(students, (s) => names.institution.of(s.college)).slice(0, 10)} /></Card>
        </div>
      )}
      {isSuper && reviews.length > 0 && <p className="note">Average score: all submitted evaluations, each counted once. <button type="button" className="btn slim" onClick={() => go("compare")}>Compare the reviewers</button></p>}
    </>
  );
}

function ReviewerProgress({ reviewers, isSuper }: { reviewers: Reviewer[]; isSuper: boolean }) {
  const columns: Column<Reviewer>[] = [
    { id: "name", label: "Reviewer", sort: (r) => r.name, cell: (r) => <><b>{r.name}</b><small>{r.code}{r.status !== "active" && ` · ${r.status}`}</small></> },
    { id: "assigned", label: "Assigned", isNumber: true, sort: (r) => r.assigned, cell: (r) => r.assigned },
    { id: "submitted", label: "Submitted", isNumber: true, sort: (r) => r.submitted, cell: (r) => r.submitted },
    { id: "drafts", label: "In progress", isNumber: true, sort: (r) => r.drafts, cell: (r) => r.drafts },
    { id: "open", label: "Not started", isNumber: true, sort: (r) => r.assigned - r.submitted - r.drafts, cell: (r) => Math.max(0, r.assigned - r.submitted - r.drafts) },
    ...(isSuper ? [{ id: "average", label: "Average score", isNumber: true, sort: (r: Reviewer) => r.average ?? null, cell: (r: Reviewer) => percent(r.average) }] : []),
  ];
  return <Card title="Reviewers"><Table columns={columns} rows={reviewers} empty="No reviewers yet." /></Card>;
}

/* -------------------------------------------------------------------------- students */

function useStudentFilter(students: Student[], me: Me, names: Names) {
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [batch, setBatch] = useState("");
  const [state, setState] = useState("");
  const isReviewer = me.role === "reviewer";
  const isSuper = me.role === "super_admin";
  const rows = students.filter((s) =>
    `${s.name} ${names.institution.of(s.college)}`.toLowerCase().includes(query.toLowerCase()) &&
    (!department || names.department.of(s.branch) === department) && (!batch || names.batch(s.batchId) === batch) &&
    (!state || (isReviewer ? s.evaluation === state : s.decision === state)));
  const unique = (of: (s: Student) => string) => [...new Set(students.map(of))].sort();
  const tools = (
    <div className="tools">
      <input type="search" placeholder="Search name or college" aria-label="Search students" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Filter label="All departments" value={department} onChange={setDepartment} options={unique((s) => names.department.of(s.branch))} />
      <Filter label="All batches" value={batch} onChange={setBatch} options={unique((s) => names.batch(s.batchId))} />
      {isReviewer && <Filter label="Any progress" value={state} onChange={setState} options={Object.entries(STATES)} />}
      {isSuper && <Filter label="Any decision" value={state} onChange={setState} options={Object.entries(DECISIONS)} />}
    </div>
  );
  return { rows, tools };
}

function baseColumns({ names, me }: Context): Column<Student>[] {
  return [
    { id: "name", label: "Student", sort: (s) => s.name, cell: (s) => <><b>{s.name}</b><small>{names.institution.of(s.college)}</small></> },
    { id: "department", label: "Department", sort: (s) => names.department.of(s.branch), cell: (s) => names.department.of(s.branch) },
    { id: "batch", label: "Batch", sort: (s) => names.batch(s.batchId), cell: (s) => names.batch(s.batchId) },
    { id: "videos", label: "Videos", isNumber: true, sort: (s) => s.videos, cell: (s) => `${s.videos} of ${me.requiredVideos}` },
  ];
}

function StudentList({ board, ...context }: Context & { board: Board }) {
  const { me, names, go } = context;
  const { rows, tools } = useStudentFilter(board.students, me, names);
  const columns: Column<Student>[] = [
    ...baseColumns(context),
    ...(me.role === "reviewer" ? [
      { id: "state", label: "My evaluation", sort: (s: Student) => s.evaluation ?? "", cell: (s: Student) => <Tag>{STATES[s.evaluation ?? "none"]}</Tag> },
      { id: "percent", label: "My score", isNumber: true, sort: (s: Student) => s.percent ?? null, cell: (s: Student) => percent(s.percent) },
    ] : []),
    ...(me.role === "super_admin" ? [
      { id: "reviews", label: "Reviews", isNumber: true, sort: (s: Student) => submitted(s).length, cell: (s: Student) => `${submitted(s).length} of ${me.reviewerCount}` },
      { id: "percent", label: "Average", isNumber: true, sort: mean, cell: (s: Student) => percent(mean(s)) },
      { id: "decision", label: "Decision", sort: (s: Student) => s.decision ?? "", cell: (s: Student) => <Tag>{DECISIONS[s.decision ?? "pending"]}</Tag> },
    ] : []),
    { id: "do", label: "", cell: (s) => <button type="button" className={`btn slim${me.role === "reviewer" && s.evaluation !== "submitted" ? " pri" : ""}`} aria-label={`Open ${s.name}`} onClick={() => go(`student/${s.id}`)}>{me.role !== "reviewer" || s.evaluation === "submitted" ? "Open" : s.evaluation === "draft" ? "Continue" : "Evaluate"}</button> },
  ];
  return (
    <Card title={me.role === "reviewer" ? "My students" : "Students"} extra={<span className="note">{rows.length} of {board.students.length}</span>}>
      {board.students.length > 0 && tools}
      <Table columns={columns} rows={rows} first={{ id: "name" }} empty={board.students.length ? "No student matches." : "No students are assigned to you yet."} />
    </Card>
  );
}

function Compare({ board, ...context }: Context & { board: Board }) {
  const { me, names, go } = context;
  const { rows, tools } = useStudentFilter(board.students, me, names);
  const reviewers = board.reviewers ?? [];
  const score = (s: Student, id: string) => s.reviews?.find((r) => r.reviewerId === id);
  const spread = (s: Student) => {
    const values = submitted(s).flatMap((r) => r.percent ?? []);
    return values.length > 1 ? Math.max(...values) - Math.min(...values) : null;
  };
  const columns: Column<Student>[] = [
    { id: "name", label: "Student", sort: (s) => s.name, cell: (s) => <><b>{s.name}</b><small>{names.department.of(s.branch)}</small></> },
    ...reviewers.map((r): Column<Student> => ({
      id: r.id, label: r.name, isNumber: true, sort: (s) => score(s, r.id)?.percent ?? null,
      cell: (s) => { const review = score(s, r.id); return !review ? "–" : review.status === "submitted" ? percent(review.percent) : <span className="note">{STATES[review.status]}</span>; },
    })),
    { id: "average", label: "Average", isNumber: true, sort: mean, cell: (s) => <b>{percent(mean(s))}</b> },
    { id: "spread", label: "Difference", isNumber: true, sort: spread, cell: (s) => (spread(s) === null ? "–" : Math.round(spread(s) ?? 0)) },
    { id: "do", label: "", cell: (s) => <button type="button" className="btn slim" aria-label={`Open ${s.name}`} onClick={() => go(`student/${s.id}`)}>Open</button> },
  ];
  return (
    <Card title="Reviewers side by side">
      <p className="note" style={{ marginBottom: 12 }}>Difference is the gap between the highest and the lowest score, in points. A large gap is worth a second look.</p>
      {tools}
      <Table columns={columns} rows={rows} first={{ id: "average", down: true }} empty="No student matches." />
    </Card>
  );
}

function Selection({ board, reload, ...context }: Context & { board: Board; reload: () => Promise<void> }) {
  const { me, names, go, task } = context;
  const { rows, tools } = useStudentFilter(board.students, me, names);
  const limit = me.shortlistLimit ?? 0;
  const count = (decision: Decision) => board.students.filter((s) => s.decision === decision).length;
  const isFull = count("shortlisted") >= limit;
  const columns: Column<Student>[] = [
    ...baseColumns(context).slice(0, 3),
    { id: "reviews", label: "Reviews", isNumber: true, sort: (s) => submitted(s).length, cell: (s) => `${submitted(s).length} of ${me.reviewerCount}` },
    { id: "average", label: "Average", isNumber: true, sort: mean, cell: (s) => <b>{percent(mean(s))}</b> },
    { id: "decision", label: "Decision", sort: (s) => s.decision ?? "", cell: (s) => (
      <select aria-label={`Decision for ${s.name}`} value={s.decision} disabled={task.busy} onChange={async (e) => {
        const decision = e.target.value as Decision;
        const result = await task.run(() => call(API, "decide", { candidateId: s.id, decision }), `${s.name}: ${DECISIONS[decision]}.`);
        if (result.ok) await reload();
      }}>
        {Object.entries(DECISIONS).map(([id, name]) => <option key={id} value={id} disabled={id === "shortlisted" && isFull && s.decision !== "shortlisted"}>{name}</option>)}
      </select>) },
    { id: "do", label: "", cell: (s) => <button type="button" className="btn slim" aria-label={`Open ${s.name}`} onClick={() => go(`student/${s.id}`)}>Open</button> },
  ];
  return (
    <>
      <Kpis items={[
        { label: "Shortlisted", value: `${count("shortlisted")} of ${limit}`, note: isFull ? "the shortlist is full" : `${limit - count("shortlisted")} places left` },
        { label: "Waitlisted", value: count("waitlisted") }, { label: "Rejected", value: count("rejected") }, { label: "Pending", value: count("pending") },
      ]} />
      <Card title="Decide for each student">
        <p className="note" style={{ marginBottom: 12 }}>You decide. The scores only help you, and nothing is selected automatically. Students are not told about these decisions.</p>
        {tools}
        <Table columns={columns} rows={rows} first={{ id: "average", down: true }} empty="No student matches." />
      </Card>
    </>
  );
}

/* -------------------------------------------------------------------------- one student */

function StudentPage({ id, hold, ...context }: Context & { id: string; hold: Hold }) {
  const { me, names, go } = context;
  const { data: p, error, reload } = useData(() => call<Profile>(API, "profile", { candidateId: id }), id);
  const [tab, setTab] = useState("all");
  const back = <div><button type="button" className="btn slim" onClick={() => go("students")}>← Back to the list</button></div>;
  if (error) return <>{back}<Alert onRetry={() => void reload()}>{error.message}</Alert></>;
  if (!p) return <Loading />;
  const a = p.application;
  const head = (
    <Card>
      <div className="row between">
        <div><h2 style={{ fontSize: 20 }}>{p.name}</h2><p className="note">{[a && names.department.of(a.branch), a && names.institution.of(a.college), names.batch(p.batchId)].filter(Boolean).join(" · ")}</p></div>
        {me.role === "super_admin" && <Tag>{DECISIONS[p.decision?.decision ?? "pending"]}</Tag>}
        {me.role === "reviewer" && <Tag>{STATES[p.evaluation?.status ?? "none"]}</Tag>}
      </div>
    </Card>
  );
  if (me.role === "reviewer") {
    return (
      <>
        {back}
        {head}
        <ReviewerStudent key={p.evaluation?.revision ?? 0} p={p} {...context} hold={hold} reload={reload} />
      </>
    );
  }
  const reviews = p.reviews ?? [];
  const tabs = [
    { id: "all", label: "Consolidated" },
    ...reviews.map((r, i) => ({ id: r.reviewerId, label: `Reviewer ${i + 1}` })),
    { id: "academic", label: "Academic" }, { id: "videos", label: "Videos" }, { id: "tests", label: "Psychometric" }, { id: "projects", label: "Hackathon" },
  ];
  const review = reviews.find((r) => r.reviewerId === tab);
  return (
    <>
      {back}
      {head}
      <Tabs items={tabs} value={tab} onChange={setTab} />
      {tab === "all" && <>{me.role === "super_admin" && <Decide p={p} {...context} reload={reload} />}{me.role === "super_admin" && <SideBySide reviews={reviews} criteria={me.criteria} />}<About p={p} names={names} /></>}
      {review && <OneReview review={review} p={p} {...context} reload={reload} />}
      {tab === "academic" && <Academic p={p} />}
      {tab === "videos" && <Videos p={p} required={me.requiredVideos} />}
      {tab === "tests" && <Tests p={p} />}
      {tab === "projects" && <Projects p={p} />}
    </>
  );
}

const About = ({ p, names }: { p: Profile; names: Names }) => (
  <Card title="Student">
    <Facts items={[
      ["Email", p.email], ["Mobile", p.mobile], ["Application", p.application?.id], ["Application status", p.application?.status], ["Degree", p.application?.degree],
      ["Department", p.application && names.department.of(p.application.branch)], ["College", p.application && names.institution.of(p.application.college)], ["Passing year", p.application?.passingYear], ["Batch", names.batch(p.batchId)],
    ]} />
  </Card>
);

function Academic({ p }: { p: Profile }) {
  const a = p.application;
  if (!a) return <Card title="Academic marks"><Empty>Not Available. This student has no application yet.</Empty></Card>;
  const school = (s: School) => (s.percent !== null ? `${s.percent}%` : s.obtained !== null && s.max ? `${s.obtained} of ${s.max}` : null);
  const details = (s: School) => [s.board, s.year].filter(Boolean).join(", ") || null;
  return (
    <Card title="Academic marks">
      <Facts items={[["Class 10", school(a.tenth)], ["Class 10 board and year", details(a.tenth)], ["Class 12", school(a.twelfth)], ["Class 12 board and year", details(a.twelfth)], ["CGPA", a.cgpa], ["Cut-off mark (of 200)", a.mpeCutOff]]} />
      <h2 style={{ margin: "18px 0 10px" }}>Mathematics, Physics and Chemistry</h2>
      <Facts items={[...a.mpc.subjects.map((s): [string, ReactNode] => [s.label, s.obtained !== null && s.max ? `${s.obtained} of ${s.max}` : null]), ["All three together", a.mpc.percent === null ? null : `${a.mpc.percent}%`]]} />
      <p className="note" style={{ marginTop: 12 }}>For information only. Marks do not change the evaluation score.</p>
    </Card>
  );
}

function Tests({ p }: { p: Profile }) {
  return (
    <Card title="Assessment results (DeepVector)">
      {p.attempts.length === 0 ? <Empty>Not Available. No finished test has been received for this student.</Empty> : (
        <Table empty="" rows={p.attempts.map((a, i) => ({ ...a, id: String(i) }))} columns={[
          { id: "name", label: "Test", cell: (a) => <><b>{a.assessment || "Test"}</b><small>{a.set.replace("_", " ")}</small></> },
          { id: "score", label: "Score", isNumber: true, cell: (a) => (a.score === null ? "Not Available" : a.max ? `${a.score} of ${a.max}` : a.score) },
          { id: "time", label: "Time used", isNumber: true, cell: (a) => (a.seconds === null ? "–" : `${Math.round(a.seconds / 60)} min`) },
          { id: "at", label: "Finished", cell: (a) => when(a.finishedAt) },
        ]} />
      )}
    </Card>
  );
}

function Projects({ p }: { p: Profile }) {
  if (p.projects.length === 0) return <Card title="Hackathon"><Empty>Not Available. No project has been submitted.</Empty></Card>;
  return (
    <>
      {p.projects.map((project, i) => (
        <Card key={i} title={project.title || "Project"}>
          <p className="pre">{project.description}</p>
          <div className="row" style={{ marginTop: 12 }}>{project.links.map((link) => <a key={link.label} className="btn slim" href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a>)}</div>
        </Card>
      ))}
    </>
  );
}

function Videos({ p, required, note }: { p: Profile; required: number; note?: (video: Video) => ReactNode }) {
  const [openId, setOpenId] = useState(p.videos[0]?.id ?? "");
  const video = p.videos.find((v) => v.id === openId);
  const link = useData(() => (openId ? call<{ url: string }>(API, "video", { candidateId: p.id, submissionId: openId }) : Promise.resolve(null)), `${p.id}/${openId}`);
  const [broken, setBroken] = useState("");
  if (!video) return <Card title="Videos"><Empty>Not Available. This student has not recorded a video yet.</Empty></Card>;
  return (
    <Card title={video.title} extra={<span className="note">{[clock(video.seconds), video.submittedAt && `recorded ${when(video.submittedAt)}`].filter(Boolean).join(" · ")}</span>}>
      {link.error || broken === openId
        ? <Alert onRetry={() => { setBroken(""); void link.reload(); }}>{link.error?.message ?? "This video could not be played."}</Alert>
        : link.data ? <video key={link.data.url} src={link.data.url} controls preload="metadata" playsInline aria-label={video.title} onError={() => setBroken(openId)} /> : <div className="skel" style={{ height: "auto", aspectRatio: "16 / 9" }} />}
      {note && <div style={{ marginTop: 12 }}>{note(video)}</div>}
      <div className="vlist">
        {p.videos.map((v, i) => (
          <button type="button" key={v.id} aria-pressed={v.id === openId} onClick={() => setOpenId(v.id)}><span>{i + 1}. {v.title}</span><span className="note">{clock(v.seconds)}</span></button>
        ))}
      </div>
      {p.videos.length < required && <p className="note" style={{ marginTop: 10 }}>{p.videos.length} of {required} videos are recorded.</p>}
    </Card>
  );
}

/* -------------------------------------------------------------------------- evaluation form */

type Form = { scores: Record<string, number>; notes: Record<string, string>; comment: string; recommendation: string };

function ReviewerStudent({ p, me, task, go, hold, reload }: Context & { p: Profile; hold: Hold; reload: () => Promise<void> }) {
  const saved = p.evaluation ?? null;
  const first: Form = { scores: saved?.scores ?? {}, notes: saved?.notes ?? {}, comment: saved?.comment ?? "", recommendation: saved?.recommendation ?? "" };
  const [form, setForm] = useState(first);
  const [tab, setTab] = useState("videos");
  const [ask, setAsk] = useState<"submit" | (() => void) | null>(null);
  const isLocked = saved?.status === "submitted";
  const isChanged = JSON.stringify(form) !== JSON.stringify(first);
  const missing = me.criteria.filter((c) => form.scores[c.key] === undefined).map((c) => c.label);
  if (!form.recommendation) missing.push("Recommendation");
  if (!form.comment.trim()) missing.push("Overall comment");
  const weights = me.criteria.reduce((sum, c) => sum + c.weight, 0);
  const isScored = weights > 0 && me.criteria.every((c) => form.scores[c.key] !== undefined);
  const total = isScored ? (me.criteria.reduce((sum, c) => sum + ((form.scores[c.key] ?? 0) / c.max) * c.weight, 0) / weights) * 100 : null;

  useEffect(() => {
    if (!isChanged) return;
    // Leaving with unsaved work asks first, inside the workspace and in the browser.
    hold.current = (leave) => setAsk(() => leave);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      hold.current = null;
      window.removeEventListener("beforeunload", warn);
    };
  }, [isChanged, hold]);

  const save = async (submit: boolean) => {
    const result = await task.run(() => call(API, "save", { candidateId: p.id, ...form, submit, revision: saved?.revision ?? 0 }), submit ? "Your evaluation is submitted." : "The draft is saved.");
    if (!result.ok) return false;
    setAsk(null);
    await reload();
    return true;
  };
  return (
    <>
      <Tabs value={tab} onChange={setTab} items={[{ id: "videos", label: "Videos" }, { id: "student", label: "Student" }, { id: "academic", label: "Academic" }, { id: "tests", label: "Psychometric" }, { id: "projects", label: "Hackathon" }]} />
      <div className="split">
        <div className="grid">
          {tab === "videos" && <Videos p={p} required={me.requiredVideos} note={(video) => (
            <label className="field"><span>My comment on this video</span><textarea maxLength={2000} disabled={isLocked} value={form.notes[video.id] ?? ""} onChange={(e) => setForm({ ...form, notes: { ...form.notes, [video.id]: e.target.value } })} style={{ minHeight: 62 }} /></label>
          )} />}
          {tab === "student" && <About p={p} names={{ department: createNames(me.units, "department"), institution: createNames(me.units, "institution"), batch: (id) => me.units.find((u) => u.id === id)?.name ?? "No batch" }} />}
          {tab === "academic" && <Academic p={p} />}
          {tab === "tests" && <Tests p={p} />}
          {tab === "projects" && <Projects p={p} />}
        </div>
        <Card className="stick" title="My evaluation" extra={<span className="big" aria-label="My score">{isLocked ? percent(saved?.percent) : total === null ? "–" : percent(total)}</span>}>
          {isLocked && <div style={{ marginBottom: 14 }}><Alert tone="ok">Submitted {when(saved?.submittedAt)}. It is locked. Only the Super Admin can open it again.</Alert></div>}
          <fieldset disabled={isLocked || task.busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
            {me.criteria.map((c) => <Score key={c.key} criterion={c} value={form.scores[c.key]} onChange={(value) => setForm({ ...form, scores: { ...form.scores, [c.key]: value } })} />)}
            <div className="stack">
              <label className="field"><span>Recommendation</span>
                <select value={form.recommendation} onChange={(e) => setForm({ ...form, recommendation: e.target.value })}><option value="">Choose…</option>{RECOMMENDATIONS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
              </label>
              <label className="field"><span>Overall comment</span><textarea maxLength={5000} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} /></label>
            </div>
          </fieldset>
          {!isLocked && (
            <>
              <div className="row between" style={{ marginTop: 14 }}>
                <span className="note" role="status">{isChanged ? "Not saved yet" : saved ? `Saved ${when(saved.updatedAt)}` : ""}</span>
                <div className="row">
                  <button type="button" className="btn" disabled={task.busy || !isChanged} onClick={() => void save(false)}>Save draft</button>
                  <button type="button" className="btn pri" disabled={task.busy || missing.length > 0} onClick={() => setAsk("submit")}>Submit</button>
                </div>
              </div>
              {missing.length > 0 && <p className="note" style={{ marginTop: 8 }}>Still needed: {missing.join(", ")}.</p>}
            </>
          )}
          {isLocked && <button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => go("students")}>Next student</button>}
        </Card>
      </div>
      {ask === "submit" && (
        <Dialog title="Submit this evaluation?" onClose={() => setAsk(null)}>
          <p>{p.name}: <b>{percent(total)}</b>, {recommendation(form.recommendation)}. After you submit, you cannot change it.</p>
          <div className="foot"><button type="button" className="btn" onClick={() => setAsk(null)}>Go back</button><button type="button" className="btn pri" disabled={task.busy} onClick={() => void save(true)}>Submit</button></div>
        </Dialog>
      )}
      {typeof ask === "function" && (
        <Dialog title="Save your changes first?" onClose={() => setAsk(null)}>
          <p>Your evaluation of {p.name} has changes that are not saved.</p>
          <div className="foot">
            <button type="button" className="btn" onClick={() => setAsk(null)}>Stay here</button>
            <button type="button" className="btn danger" onClick={ask}>Leave without saving</button>
            <button type="button" className="btn pri" disabled={task.busy} onClick={async () => { const leave = ask; if (await save(false)) leave(); }}>Save and leave</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Score({ criterion: c, value, onChange }: { criterion: Criterion; value: number | undefined; onChange: (value: number) => void }) {
  return (
    <fieldset className="crit">
      <legend><span>{c.label}</span><b>{value ?? "–"} / {c.max}</b></legend>
      {c.max <= 10 && Number.isInteger(c.max) ? (
        <div className="strip">
          {Array.from({ length: c.max + 1 }, (_, n) => (
            <label key={n}><input type="radio" name={`score-${c.key}`} aria-label={`${c.label}: ${n} of ${c.max}`} checked={value === n} onChange={() => onChange(n)} /><span aria-hidden="true">{n}</span></label>
          ))}
        </div>
      ) : <input type="number" aria-label={c.label} min={0} max={c.max} value={value ?? ""} onChange={(e) => e.target.value !== "" && onChange(Math.min(c.max, Math.max(0, Number(e.target.value))))} style={{ width: 110 }} />}
    </fieldset>
  );
}

/* -------------------------------------------------------------------------- super admin */

type Reviews = NonNullable<Profile["reviews"]>;

function SideBySide({ reviews, criteria }: { reviews: Reviews; criteria: Criterion[] }) {
  if (reviews.length === 0) return <Card title="Reviewers side by side"><Empty>No reviewer is assigned to this student.</Empty></Card>;
  const used = criteria.filter((c) => c.active || reviews.some((r) => r.evaluation?.scores[c.key] !== undefined));
  const average_ = average(reviews.map((r) => r.evaluation?.percent));
  const line = (label: string, of: (r: Reviews[number]) => ReactNode, last: ReactNode = "") => (
    <tr key={label}><td>{label}</td>{reviews.map((r) => <td key={r.reviewerId} className="n">{r.evaluation ? of(r) : "–"}</td>)}<td className="n"><b>{last}</b></td></tr>
  );
  return (
    <Card title="Reviewers side by side">
      <div className="scroll">
        <table>
          <thead><tr><th>Criterion</th>{reviews.map((r, i) => <th key={r.reviewerId} className="n">Reviewer {i + 1}<br />{r.name}</th>)}<th className="n">Average</th></tr></thead>
          <tbody>
            {used.map((c) => { const value = average(reviews.map((r) => r.evaluation?.scores[c.key])); return line(c.label, (r) => r.evaluation?.scores[c.key] ?? "–", value === null ? "–" : Math.round(value * 10) / 10); })}
            {line("Total", (r) => <b>{percent(r.evaluation?.percent)}</b>, percent(average_))}
          </tbody>
        </table>
      </div>
      <div className="rev3" style={{ marginTop: 16 }}>
        {reviews.map((r, i) => (
          <div key={r.reviewerId}>
            <div className="row between"><b>Reviewer {i + 1}</b><Tag>{STATES[r.status]}</Tag></div>
            {r.evaluation ? <><p style={{ marginTop: 6 }}><b>{recommendation(r.evaluation.recommendation)}</b></p><p className="pre">{r.evaluation.comment}</p></> : <p className="note" style={{ marginTop: 6 }}>{r.status === "draft" ? "Working on it. You see it after it is submitted." : "Not started yet."}</p>}
          </div>
        ))}
      </div>
    </Card>
  );
}

function OneReview({ review, p, me, task, reload }: Context & { review: Reviews[number]; p: Profile; reload: () => Promise<void> }) {
  const [isOpen, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const e = review.evaluation;
  if (!e) return <Card title={review.name} extra={<Tag>{STATES[review.status]}</Tag>}><Empty>{review.status === "draft" ? "This reviewer is still working. You see the evaluation after it is submitted." : "This reviewer has not started yet."}</Empty></Card>;
  const notes = p.videos.filter((v) => e.notes[v.id]);
  return (
    <div className="grid c2">
      <Card title={`${review.name} (${review.code})`} extra={<span className="big">{percent(e.percent)}</span>}>
        <Bars items={me.criteria.filter((c) => e.scores[c.key] !== undefined).map((c) => [c.label, e.scores[c.key] ?? 0])} />
        <div className="row between" style={{ marginTop: 16 }}><span className="note">Submitted {when(e.submittedAt)}</span><button type="button" className="btn slim" onClick={() => setOpen(true)}>Open it again for the reviewer</button></div>
      </Card>
      <Card title={recommendation(e.recommendation) ?? "Recommendation"}>
        <p className="pre">{e.comment}</p>
        {notes.length > 0 && <div className="stack" style={{ marginTop: 16 }}>{notes.map((v) => <div key={v.id}><b>{v.title}</b><p className="pre">{e.notes[v.id]}</p></div>)}</div>}
      </Card>
      {isOpen && (
        <Dialog title={`Let ${review.name} change this evaluation?`} onClose={() => setOpen(false)}>
          <form onSubmit={async (event) => { event.preventDefault(); if ((await task.run(() => call(API, "reopen", { evaluationId: e.id, reason }), `${review.name} can change the evaluation now.`)).ok) { setOpen(false); await reload(); } }}>
            <p style={{ marginBottom: 12 }}>The evaluation becomes a draft again. The submitted version stays in the history.</p>
            <label className="field"><span>Reason</span><textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
            <div className="foot"><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn pri" disabled={task.busy || !reason.trim()}>Open it again</button></div>
          </form>
        </Dialog>
      )}
    </div>
  );
}

function Decide({ p, me, task, reload }: Context & { p: Profile; reload: () => Promise<void> }) {
  const current = p.decision?.decision ?? "pending";
  const [reason, setReason] = useState(p.decision?.reason ?? "");
  const done = (p.reviews ?? []).filter((r) => r.evaluation).length;
  return (
    <Card title="Your decision" extra={<span className="note">{done} of {me.reviewerCount} reviews submitted{p.decision ? ` · decided ${when(p.decision.at)}` : ""}</span>}>
      <div className="row">
        <input type="text" aria-label="Reason, optional" placeholder="Reason (optional)" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} style={{ flex: "1 1 240px" }} />
        {(Object.entries(DECISIONS) as [Decision, string][]).map(([id, name]) => (
          <button type="button" key={id} className="btn" aria-pressed={current === id} disabled={task.busy} onClick={async () => { if ((await task.run(() => call(API, "decide", { candidateId: p.id, decision: id, reason }), `${p.name}: ${name}.`)).ok) await reload(); }}>{name}</button>
        ))}
      </div>
    </Card>
  );
}
