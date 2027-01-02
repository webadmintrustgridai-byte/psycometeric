/**
 * The server side of the workspaces and of the User & Access portal. Server only.
 *
 * Edit only shared/workspaces/server.js, then run `node shared/workspaces/sync.mjs`.
 * Who may do what is decided in the database functions of 202701020001_workspaces.sql. This file
 * finds out who is asking, calls the function and passes on only the fields that the screen needs.
 */

const MAX_BODY = 200_000;
const VIDEO_LINK_SECONDS = 2 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPLICATIONS = [
  "online_application",
  "video_portal",
  "online_testing",
  "hackathon_submission",
];

/** What each refusal of the database means for the person at the screen. */
const PROBLEMS = {
  NOT_ALLOWED: [403, "Your account does not have access to this."],
  NO_APP_ACCESS: [403, "Your account does not have access to this application."],
  NOT_ASSIGNED: [403, "This student is not assigned to you."],
  NOT_FOUND: [404, "This record was not found."],
  INVALID_SCORE: [400, "A score is outside the allowed range. Reload the page and check the scores."],
  INVALID_VALUE: [400, "Check the values and try again."],
  INCOMPLETE: [400, "Give every score, a recommendation and an overall comment before you submit."],
  LOCKED: [409, "This evaluation is already submitted. Only the Super Admin can reopen it."],
  CHANGED_ELSEWHERE: [409, "This evaluation was changed in another window. Reload the page first."],
  NOT_SUBMITTED: [409, "This evaluation is not submitted, so there is nothing to reopen."],
  REASON_REQUIRED: [400, "Enter a reason."],
  SHORTLIST_FULL: [409, "The shortlist is full. Remove a student or change the limit in Setup Master."],
  IS_STUDENT: [409, "This email address belongs to a student. Use a different one."],
  OTHER_ADMIN: [409, "This is already an administrator account. It cannot be changed here."],
  HAS_STUDENTS: [409, "This reviewer has students or evaluations, so the role cannot change."],
  NOT_A_REVIEWER: [400, "Choose an active reviewer."],
  TOO_MANY_REVIEWERS: [
    409,
    "A selected student would have more reviewers than Setup Master allows. Nothing was changed.",
  ],
  IN_USE: [409, "This criterion already has scores, so its highest score cannot change."],
  NAME_EXISTS: [409, "This name already exists."],
};

class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const json = (body, status = 200, cookies = []) => {
  const headers = new Headers({ "Content-Type": "application/json", "Cache-Control": "no-store" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(JSON.stringify(body), { status, headers });
};

const text = (value, limit) => (typeof value === "string" ? value.trim().slice(0, limit) : "");

function id(value) {
  if (!UUID.test(String(value))) throw new Problem(400, "This request is not complete.");
  return String(value);
}

function ids(value) {
  if (!Array.isArray(value) || value.length === 0) throw new Problem(400, "Select a student first.");
  if (value.length > 1000) throw new Problem(400, "Select at most 1,000 students.");
  return value.map(id);
}

/** Calls one database function. Its refusals become readable messages. */
function createDatabase(auth) {
  return async (name, args) => {
    const response = await auth.adminRequest(`/rest/v1/rpc/${name}`, {
      method: "POST",
      body: JSON.stringify(args),
    });
    const body = await response.json().catch(() => null);
    if (response.ok) return body;
    const problem = PROBLEMS[body?.message];
    if (problem) throw new Problem(...problem);
    console.error(`[workspaces] ${name}`, response.status, body?.code ?? "");
    throw new Problem(502, "The service is unavailable. Please try again.");
  };
}

/** One POST address for a set of actions. Actions in `open` need no sign-in. */
function createHandler(auth, { open = {}, actions }) {
  return async function handle(request) {
    let cookies = [];
    try {
      if (request.method !== "POST") throw new Problem(405, "Method not allowed.");
      const origin = request.headers.get("origin");
      const host =
        request.headers.get("x-forwarded-host") ??
        request.headers.get("host") ??
        new URL(request.url).host;
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== host)) {
        throw new Problem(403, "Requests from other sites are not allowed.");
      }
      const raw = await request.text();
      if (raw.length > MAX_BODY) throw new Problem(413, "This request is too large.");
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
      const name = body && typeof body === "object" ? String(body.action) : "";
      if (Object.hasOwn(open, name)) return json({ success: true, data: await open[name](body, request) });
      if (!Object.hasOwn(actions, name)) throw new Problem(400, "This action is not supported.");

      const session = await auth.resolveSession(request);
      cookies = session?.cookieHeaders ?? [];
      if (session?.identity) throw new Problem(403, "Student accounts cannot open this page.");
      if (!session?.adminIdentity) throw new Problem(401, "Please sign in.");
      const data = await actions[name](body, session.adminIdentity, request);
      return json({ success: true, data: data ?? null }, 200, cookies);
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      if (status === 500) console.error("[workspaces]", error);
      const message = status === 500 ? "The service is unavailable. Please try again." : error.message;
      return json({ success: false, message }, status, cookies);
    }
  };
}

/* --------------------------------------------------------------- what the screens may see */

const number = (value) => (value === null || value === "" || !Number.isFinite(Number(value)) ? null : Number(value));
/** The form stores 0 when a mark was not given. */
const mark = (value) => number(value) || null;

const SUBJECTS = ["Mathematics", "Physics", "Chemistry"];
/** Obtained out of the actual maximum for each subject. Without both numbers there is no percentage. */
export function readMpc(marks) {
  const subjects = SUBJECTS.map((name) => {
    const key = name.toLowerCase();
    const max = mark(marks?.[`${key}Total`]);
    const given = marks?.[`${key}Obtained`];
    const obtained = max === null || given === undefined ? null : number(given);
    return { name, obtained, max: obtained === null ? null : max };
  });
  const complete = subjects.every((s) => s.obtained !== null && s.obtained >= 0 && s.obtained <= s.max);
  const sum = (key) => subjects.reduce((total, s) => total + s[key], 0);
  return { subjects, percent: complete ? Math.round((sum("obtained") / sum("max")) * 10_000) / 100 : null };
}

function toApplication(a) {
  if (!a) return null;
  const school = (prefix) => ({
    percent: mark(a[`${prefix}Percentage`]),
    obtained: mark(a[`${prefix}MarksObtained`]),
    max: mark(a[`${prefix}TotalMarks`]),
    board: text(a[`${prefix}Board`], 120),
    year: mark(a[`${prefix}PassingYear`]),
  });
  return {
    id: text(a.applicationId, 60),
    status: text(a.status, 40),
    degree: text(a.degree, 120),
    branch: text(a.branch, 200),
    college: text(a.collegeName, 200),
    passingYear: mark(a.passingYear),
    cgpa: mark(a.cgpa),
    mpeCutOff: mark(a.mpeCutOff),
    tenth: school("tenth"),
    twelfth: school("twelfth"),
    mpc: readMpc(a.mpcMarks),
  };
}

/** One entry for each submission, the newest version of it. */
function toVideos(records) {
  const byId = new Map();
  for (const r of records ?? []) {
    if (!r?.submission_id) continue;
    byId.set(r.submission_id, {
      id: r.submission_id,
      topicId: text(r.topic_id, 60),
      title: text(r.topic_title, 200) || text(r.title, 200) || "Video",
      seconds: mark(r.duration_seconds),
      submittedAt: r.upload_timestamp || null,
    });
  }
  return [...byId.values()];
}

const toAttempts = (rows) =>
  (rows ?? []).map((a) => ({
    assessment: text(a.Assessment_ID, 80),
    set: text(a.Set_Code, 40),
    status: text(a.Attempt_Status, 40),
    score: number(a.Score),
    max: mark(a.Total_Marks),
    seconds: mark(a.Duration_Seconds),
    finishedAt: a.End_Timestamp || null,
  }));

const safeLink = (value) => (/^https?:\/\//i.test(String(value ?? "")) ? String(value) : null);
const toProjects = (rows) =>
  (rows ?? []).map((p) => ({
    title: text(p.project_name, 200),
    description: text(p.short_description, 1000),
    status: text(p.status, 40),
    links: [
      ["Code", p.github_url],
      ["Live website", p.live_website_url],
      ["Demo video", p.demo_video_url],
      ["Presentation", p.presentation_video_url],
      ["Documents", p.documentation_url],
    ]
      .map(([label, url]) => ({ label, url: safeLink(url) }))
      .filter((link) => link.url),
  }));

const toEvaluation = (e) =>
  e && {
    id: e.id,
    status: e.status,
    scores: e.scores,
    notes: e.video_notes,
    comment: e.comment,
    recommendation: e.recommendation,
    percent: number(e.overall_percent),
    revision: e.revision,
    submittedAt: e.submitted_at,
    updatedAt: e.updated_at,
  };

/* ------------------------------------------------------------------------------ workspace */

// Answers from the CMS are remembered for a short time, so playing several videos stays quick.
const CMS_CHECK_MS = 5 * 60_000;
const cmsChecks = new Map();

/**
 * The CMS address of a video when the CMS really holds the whole file, otherwise null.
 * Only files on our own CMS are accepted, and a copy of another size does not count.
 */
export async function findCmsVideo(address, size) {
  let url;
  try {
    url = new URL(address);
    const cms = new URL(process.env.CMS_WORDPRESS_URL?.trim() || "https://intercms.govenics.com");
    if (url.origin !== cms.origin || !url.pathname.startsWith("/wp-content/uploads/")) return null;
  } catch {
    return null;
  }
  const known = cmsChecks.get(url.href);
  let length = known?.until > Date.now() ? known.length : undefined;
  if (length === undefined) {
    try {
      const reply = await fetch(url, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(4000) });
      length = reply.ok ? Number(reply.headers.get("content-length")) || 0 : 0;
    } catch {
      length = 0;
    }
    if (cmsChecks.size > 2000) cmsChecks.clear();
    // A failure is asked again soon, because the CMS may only be busy.
    cmsChecks.set(url.href, { length, until: Date.now() + (length ? CMS_CHECK_MS : 15_000) });
  }
  const expected = Number(size) || 0;
  return length > 0 && (!expected || expected === length) ? url.href : null;
}

export function createWorkspaces({ auth, applicationId, videoBucket = "loom-videos" }) {
  const database = createDatabase(auth);
  /** Asked for every request, so a deactivated account or a removed access counts at once. */
  const enter = (admin) =>
    database("workspace_me", { p_user: admin.authUserId, p_application: applicationId });

  async function profile(body, admin) {
    const me = await enter(admin);
    const p = await database("candidate_profile", { p_user: admin.authUserId, p_candidate: id(body.candidateId) });
    return {
      id: p.id,
      name: p.name,
      email: p.email,
      mobile: p.mobile,
      batchId: p.batchId,
      application: toApplication(p.application),
      videos: toVideos(p.videos),
      attempts: toAttempts(p.attempts),
      projects: toProjects(p.projects),
      ...(me.role === "reviewer" && { evaluation: toEvaluation(p.evaluation) }),
      ...(me.role === "super_admin" && {
        decision: p.decision && { decision: p.decision.decision, reason: p.decision.reason, at: p.decision.decided_at },
        reviews: p.reviews.map((r) => ({ ...r, evaluation: toEvaluation(r.evaluation) })),
      }),
    };
  }

  function readNotes(value) {
    const notes = {};
    for (const [key, note] of Object.entries(value ?? {}).slice(0, 50)) {
      const comment = text(note, 2000);
      if (comment) notes[key.slice(0, 120)] = comment;
    }
    return notes;
  }

  return createHandler(auth, {
    actions: {
      async me(_body, admin) {
        const me = await enter(admin);
        const { role, name, code, permissions, settings, criteria, units } = me;
        const isSuper = role === "super_admin";
        return {
          role,
          name: name || admin.fullName,
          email: admin.email,
          code: code ?? null,
          permissions,
          criteria: criteria.filter((c) => c.active || isSuper),
          units,
          requiredVideos: settings.required_videos,
          // Reviewers work alone, so they are not told how many others there are.
          ...(isSuper && { shortlistLimit: settings.shortlist_limit, reviewerCount: settings.reviewer_count }),
        };
      },
      async board(_body, admin) {
        const me = await enter(admin);
        return me.role === "reviewer"
          ? { students: await database("reviewer_board", { p_user: admin.authUserId }) }
          : database("evaluation_board", { p_user: admin.authUserId });
      },
      profile,
      async video(body, admin) {
        await enter(admin);
        const path = await database("candidate_video_path", {
          p_user: admin.authUserId,
          p_candidate: id(body.candidateId),
          p_submission: text(body.submissionId, 200),
        });
        // The rules above passed, so this person may see the video: from the CMS, or else from storage.
        const query = new URLSearchParams({
          select: "payload",
          candidate_id: `eq.${body.candidateId}`,
          application_id: "eq.video_portal",
          record_type: "eq.Submissions",
          "payload->record->>submission_id": `eq.${text(body.submissionId, 200)}`,
          order: "updated_at.desc",
          limit: "1",
        });
        const found = await auth.adminRequest(`/rest/v1/central_sync_records?${query}`);
        const record = found.ok ? (await found.json())[0]?.payload?.record : null;
        const cms = await findCmsVideo(record?.cms_media_url, record?.file_size_bytes);
        if (cms) return { url: cms };
        const key = (path.includes("/") ? path : `videos/${path}`).split("/").map(encodeURIComponent).join("/");
        const response = await auth.adminRequest(`/storage/v1/object/sign/${videoBucket}/${key}`, {
          method: "POST",
          body: JSON.stringify({ expiresIn: VIDEO_LINK_SECONDS }),
        });
        const reply = await response.json().catch(() => null);
        if (!response.ok || !reply?.signedURL) throw new Problem(404, "This video file could not be opened.");
        return { url: `${new URL(process.env.SUPABASE_URL).origin}/storage/v1${reply.signedURL}` };
      },
      async save(body, admin) {
        await enter(admin);
        const scores = {};
        for (const [key, value] of Object.entries(body.scores ?? {})) {
          if (typeof value !== "number" || !Number.isFinite(value)) throw new Problem(...PROBLEMS.INVALID_SCORE);
          scores[key] = value;
        }
        const row = await database("save_evaluation", {
          p_reviewer: admin.authUserId,
          p_candidate: id(body.candidateId),
          p_scores: scores,
          p_video_notes: readNotes(body.notes),
          p_comment: text(body.comment, 5000),
          p_recommendation: text(body.recommendation, 40) || null,
          p_submit: body.submit === true,
          p_revision: Number.isInteger(body.revision) ? body.revision : 0,
        });
        return toEvaluation(Array.isArray(row) ? row[0] : row);
      },
      async reopen(body, admin) {
        await enter(admin);
        await database("reopen_evaluation", {
          p_admin: admin.authUserId,
          p_evaluation: id(body.evaluationId),
          p_reason: text(body.reason, 500),
        });
      },
      async decide(body, admin) {
        await enter(admin);
        const decision = text(body.decision, 20);
        if (!["shortlisted", "waitlisted", "rejected", "pending"].includes(decision)) throw new Problem(...PROBLEMS.INVALID_VALUE);
        await database("decide_candidate", {
          p_admin: admin.authUserId,
          p_candidate: id(body.candidateId),
          p_decision: decision,
          p_reason: text(body.reason, 1000),
        });
      },
    },
  });
}

/* -------------------------------------------------------------------- user & access portal */

export function createAccessPortal({ auth }) {
  const database = createDatabase(auth);

  async function authCall(path, body, method = "POST", headers) {
    const response = await auth.adminRequest(`/auth/v1/${path}`, {
      method,
      ...(headers && { headers }),
      ...(body && { body: JSON.stringify(body) }),
    });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
  }

  /** The secret is after the "#", so it is never sent to a server log or to another website. */
  const linkOf = (request, type, token) => {
    const url = new URL(request.url);
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
    const protocol = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
    return `${protocol}://${host}/activate#type=${type}&token=${encodeURIComponent(token)}`;
  };

  async function makeLink(request, type, email, fullName) {
    const reply = await authCall("admin/generate_link", { type, email, ...(fullName && { data: { full_name: fullName } }) });
    const token = reply.body?.hashed_token ?? reply.body?.properties?.hashed_token;
    const userId = reply.body?.id ?? reply.body?.user?.id;
    if (!reply.ok || !token || !userId) throw new Problem(502, "The account could not be created. Please try again.");
    return { link: linkOf(request, type, token), userId };
  }

  const staffValues = (body) => ({
    p_name: text(body.name, 120),
    p_role: text(body.role, 20),
    p_permissions: (Array.isArray(body.permissions) ? body.permissions : []).map(String),
    p_apps: (Array.isArray(body.apps) ? body.apps : []).filter((app) => APPLICATIONS.includes(app)),
  });

  return createHandler(auth, {
    open: {
      /** The person opens the link and chooses a password. Nobody else ever sees it. */
      async activate(body) {
        const password = typeof body.password === "string" ? body.password : "";
        if (password.length < 10 || password.length > 128 || !/[a-z]/i.test(password) || !/\d/.test(password)) {
          throw new Problem(400, "Use 10 or more characters, with letters and numbers.");
        }
        const type = body.type === "recovery" ? "recovery" : "invite";
        const reply = await authCall("verify", { type, token_hash: text(body.token, 500) });
        const token = reply.body?.access_token;
        if (!reply.ok || !token) {
          throw new Problem(400, "This link has expired or was already used. Ask your administrator for a new one.");
        }
        await auth.resetPassword(token, password);
        const role = await database("activate_staff", { p_user: reply.body.user.id });
        await authCall("logout?scope=global", undefined, "POST", { Authorization: `Bearer ${token}` });
        return { role };
      },
    },
    actions: {
      data: (_body, admin) => database("portal_data", { p_admin: admin.authUserId }),
      activity: (body, admin) =>
        database("portal_activity", { p_admin: admin.authUserId, p_sign_ins: body.signIns === true }),

      async createStaff(body, admin, request) {
        const email = text(body.email, 254).toLowerCase();
        const values = staffValues(body);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Problem(400, "Enter a valid email address.");
        if (!values.p_name) throw new Problem(400, "Enter the full name.");
        const found = await database("find_staff_email", { p_admin: admin.authUserId, p_email: email });
        if (found.isStudent) throw new Problem(...PROBLEMS.IS_STUDENT);
        if (found.isStaff) throw new Problem(409, "This person already has a staff account.");
        // Someone who can already sign in keeps that account and password.
        const made = found.userId
          ? { userId: found.userId, link: null }
          : await makeLink(request, "invite", email, values.p_name);
        try {
          const staff = await database("save_staff", { p_admin: admin.authUserId, p_user: made.userId, ...values });
          return { id: made.userId, code: staff.staff_code, link: made.link };
        } catch (error) {
          // An account that was made a moment ago and got no role would only be in the way.
          if (!found.userId) await authCall(`admin/users/${made.userId}`, undefined, "DELETE");
          throw error;
        }
      },
      async updateStaff(body, admin) {
        await database("save_staff", { p_admin: admin.authUserId, p_user: id(body.id), ...staffValues(body) });
      },
      async setStaffStatus(body, admin) {
        await database("set_staff_status", { p_admin: admin.authUserId, p_user: id(body.id), p_active: body.active === true });
      },
      async createLink(body, admin, request) {
        const { email, type } = await database("staff_for_link", { p_admin: admin.authUserId, p_user: id(body.id) });
        return { link: (await makeLink(request, type, email)).link };
      },
      async setStudentStatus(body, admin) {
        await database("set_student_status", { p_admin: admin.authUserId, p_candidate: id(body.id), p_active: body.active === true });
      },
      assign: (body, admin) =>
        database("assign_candidates", {
          p_admin: admin.authUserId,
          p_reviewer: id(body.reviewerId),
          p_candidates: ids(body.students),
          p_active: body.active === true,
        }),
      setBatch: (body, admin) =>
        database("set_batch", {
          p_admin: admin.authUserId,
          p_candidates: ids(body.students),
          p_batch: body.batchId ? id(body.batchId) : null,
        }),
      saveSetting: (body, admin) =>
        database("save_setting", { p_admin: admin.authUserId, p_key: text(body.key, 60), p_value: body.value ?? null }),
      saveCriterion: (body, admin) =>
        database("save_criterion", {
          p_admin: admin.authUserId,
          p_id: body.id ? id(body.id) : null,
          p_label: text(body.label, 80),
          p_max: number(body.max ?? null),
          p_weight: number(body.weight ?? null),
          p_active: body.active !== false,
        }),
      saveUnit: (body, admin) =>
        database("save_org_unit", {
          p_admin: admin.authUserId,
          p_id: body.id ? id(body.id) : null,
          p_kind: text(body.kind, 20),
          p_name: text(body.name, 160),
          p_aliases: (Array.isArray(body.aliases) ? body.aliases : []).map((a) => text(a, 160)).filter(Boolean),
          p_active: body.active !== false,
        }),
    },
  });
}
