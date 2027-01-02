/**
 * Browser side of the central sign-in. It never sees a token: the server keeps the
 * session in HttpOnly cookies. Edit shared/central-auth/central-client.ts, then run sync.mjs.
 */
export interface CentralUser {
  role: "candidate" | "super_admin" | "admin" | "reviewer";
  email: string;
  fullName: string;
  candidateId?: string;
  mobileNumber?: string;
  appRecordId?: string | null;
}

export type CentralStepName = "email_code" | "signup_email_code" | "totp";

export interface AuthenticatorSetup {
  /** The image address of the QR code. */
  qrCode: string;
  /** The same key as text, for typing into the authenticator app. */
  secret: string;
}

export interface CentralReply {
  success: boolean;
  message?: string;
  step?: CentralStepName;
  /** Sent with the "totp" step when the administrator has no authenticator yet. */
  setup?: AuthenticatorSetup;
  email?: string;
  candidateId?: string;
  verified?: boolean;
  generatedPassword?: string;
  /** The code step is over: start again with the email and password. */
  restart?: boolean;
  /** The request may work later: the service was unreachable or busy. */
  isTemporary?: boolean;
  user?: CentralUser | null;
  // Each application's own fields, passed through unchanged.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

const ENDPOINT = "/api/central";
const DIRECT_LIMIT = 3_500_000;

async function post(body: Record<string, unknown>, keepalive = false): Promise<CentralReply> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive,
    });
    const reply = (await response.json()) as CentralReply;
    return response.status >= 500 || response.status === 429
      ? { ...reply, isTemporary: true }
      : reply;
  } catch {
    return {
      success: false,
      isTemporary: true,
      message: "The service could not be reached. Please try again.",
    };
  }
}

export const centralAuth = {
  login: (email: string, password: string, portal: "candidate" | "admin" | "any") =>
    post({ action: "login", email, password, portal }),

  /** Creates an account for a new person and sends an email verification code. */
  register: (details: {
    fullName: string;
    email: string;
    mobileNumber: string;
    dateOfBirth: string;
  }) => post({ action: "register", ...details }),

  resendSignupCode: () => post({ action: "resend-signup-code" }),

  verify: (step: CentralStepName, code: string) => post({ action: "verify", step, code }),

  forgotPassword: (email: string) => post({ action: "forgot-password", email }),

  resetPassword: (accessToken: string, password: string) =>
    post({ action: "reset-password", accessToken, password }),

  /** Null means signed out. Undefined means it could not be checked, for example offline. */
  async session(): Promise<CentralUser | null | undefined> {
    const reply = await post({ action: "session" });
    return reply.isTemporary ? undefined : (reply.user ?? null);
  },

  logout: () => post({ action: "logout" }, true),

  /** Administrator only: sends the records that the Google Sheet has not received yet. */
  sendWaiting: () => post({ action: "sync" }),

  /** Sends one Apps Script action through the server, which saves it in Supabase first. */
  async sheet(payload: Record<string, unknown>): Promise<CentralReply> {
    const text = JSON.stringify(payload);
    if (text.length < DIRECT_LIMIT) {
      return post({ action: "sheet", payload }, text.length < 50_000);
    }
    // Vercel refuses bodies over 4.5 MB, so large submissions go through private storage.
    const upload = await post({ action: "upload-url" });
    if (!upload.success) return upload;
    try {
      const response = await fetch(upload["uploadUrl"], {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: text,
      });
      if (!response.ok) throw new Error(`Upload failed with HTTP ${response.status}`);
    } catch {
      return {
        success: false,
        isTemporary: true,
        message: "Your files could not be uploaded. Please try again.",
      };
    }
    return post({ action: "sheet", uploadPath: upload["path"] });
  },
};
