import { createHash } from "node:crypto";
import { tool } from "@openai/agents";
import { z } from "zod";
import {
  approvalPayloadPreview,
  DEFAULT_APPROVAL_AGENT_NAME,
  SEND_EMAIL_APPROVAL_REASON,
} from "../db/approvalView.js";
import type {
  ApprovalRow,
  FileRow,
  JsonValue,
  TaskRepository,
} from "../db/repository.js";
import type {
  EmailAttachment,
  EmailSender,
} from "../email/emailSender.js";
import type { FileStorage } from "../storage/fileStorage.js";

/**
 * `send_email` function tool (E0.6b).
 *
 * Approval is ALWAYS required, regardless of the task's require_approval flag.
 * `needsApproval` only records the request; the execute path re-checks an
 * approved, unexecuted row with the same payload hash before handing anything
 * to the email sender. Skipping the SDK approval therefore never sends mail.
 */

export const SEND_EMAIL_TOOL_NAME = "send_email";
export const MAX_EMAIL_RECIPIENTS = 5;
export const MAX_ATTACHMENTS = 3;
export const MAX_ATTACHMENT_TOTAL_BYTES = 5 * 1024 * 1024;
export const MAX_EMAIL_SUBJECT_CHARS = 200;
export const MAX_EMAIL_BODY_CHARS = 20_000;

const EXECUTION_ERROR = "The email provider could not send the message.";

const EMAIL_PATTERN =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;

function hasLineBreak(value: string): boolean {
  return /[\r\n]/.test(value);
}

export function isValidEmailAddress(value: string): boolean {
  if (value.length < 3 || value.length > 254) {
    return false;
  }
  if (hasLineBreak(value) || CONTROL_CHAR_PATTERN.test(value)) {
    return false;
  }
  const local = value.split("@")[0] ?? "";
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return false;
  }
  return EMAIL_PATTERN.test(value);
}

const recipientSchema = z
  .string()
  .trim()
  .min(1)
  .max(254)
  .refine(isValidEmailAddress, "invalid email address");

/** "[Name]", "{{date}}" or "<your name>" that nobody filled in. */
const PLACEHOLDER = /\[(?:(?:your|recipient(?:'s)?|sender(?:'s)?|customer|client|full|first|last|company|insert|apna|apka|aap ka)\b[^\]\n]{0,40}|name|naam|date|time|address|phone|email|title|position)\]|\{\{[^}\n]{1,40}\}\}|<(?:your|recipient)[^>\n]{1,30}>/iu;

export function emailPlaceholder(input: Pick<SendEmailInput, "subject" | "body">): string | null {
  return PLACEHOLDER.exec(`${input.subject}\n${input.body}`)?.[0] ?? null;
}

/** Plan A6.4 description: what it does, when to use, when NOT to use, what it returns. */
export const SEND_EMAIL_DESCRIPTION =
  "Asks the user to approve sending one plain-text email from this task, " +
  "then sends it after approval. Use it only when the user asked to send an " +
  "email and the content is final. Do not use it to draft an email (write " +
  "the draft in the answer), to send to addresses the user did not give, or " +
  "more than once per email. Returns 'sent', 'rejected' or 'Error: …'. Only " +
  "say the email was sent when the result says 'sent'.";

export const sendEmailParameters = z
  .object({
    to: z
      .array(recipientSchema.describe("One email address."))
      .min(1)
      .max(MAX_EMAIL_RECIPIENTS)
      .describe("Recipients exactly as the user gave them."),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(MAX_EMAIL_SUBJECT_CHARS)
      .refine((value) => !hasLineBreak(value), "subject must not contain line breaks")
      .describe("Subject line."),
    body: z
      .string()
      .min(1)
      .max(MAX_EMAIL_BODY_CHARS)
      .describe("Plain-text body, final wording: real names instead of placeholders such as [Name]."),
    attachment_file_ids: z
      .array(z.string().trim().min(1).max(100).describe("One file id."))
      .max(MAX_ATTACHMENTS)
      .default([])
      .describe(
        "Ids of files created in this task to attach. Default empty. Max 3, max 5 MB total.",
      ),
  })
  .strict();

export type SendEmailInput = z.infer<typeof sendEmailParameters>;

export type SendEmailApprovalInfo = {
  callId: string;
  approvalId: string;
  payload: JsonValue;
};

export type SendEmailOptions = {
  userId?: string;
  taskId?: string;
  repo?: TaskRepository;
  storage?: FileStorage;
  sender?: EmailSender;
  /** Display name of the agent that requested this email. */
  agentName?: string;
  /** Lets runTask publish the DB approval id on the approval_required event. */
  onApprovalCreated?: (info: SendEmailApprovalInfo) => void;
  /** Run-level gate checked before any approval row or send is attempted. */
  canCreateApproval?: () => boolean | Promise<boolean>;
  /**
   * Max sends for this tool instance (plan A5.2: Manager 1 per run). Kept
   * inside the tool, not in a wrapper, so the SDK still passes the parsed
   * input to needsApproval. A call over the limit creates no approval row.
   */
  maxSends?: number;
};

/**
 * Canonical hash of exactly what the user approves. Any change to recipients,
 * subject, body or attachment ids changes the hash, so a stale approval can
 * never authorize a different email.
 */
export function emailPayloadHash(input: SendEmailInput): string {
  const canonical = JSON.stringify({
    to: [...new Set(input.to)].sort(),
    subject: input.subject,
    body: input.body,
    attachment_file_ids: [...new Set(input.attachment_file_ids ?? [])].sort(),
  });
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/** Only the non-secret fields shown on the approval card. */
export function emailApprovalPayload(
  input: SendEmailInput,
  attachmentNames: readonly string[],
): JsonValue {
  return {
    to: [...input.to],
    subject: input.subject,
    body: input.body,
    attachment_names: [...attachmentNames],
  };
}

/** The only email input persisted/streamed: never the body or a path. */
export function minimalEmailToolInput(input: string): string {
  try {
    const parsed: unknown = JSON.parse(input);
    if (typeof parsed !== "object" || parsed === null) {
      return "{}";
    }
    const record = parsed as Record<string, unknown>;
    const minimal: Record<string, JsonValue> = {};
    if (Array.isArray(record.to)) {
      minimal.to = record.to.filter(
        (value): value is string => typeof value === "string",
      );
    }
    if (typeof record.subject === "string") {
      minimal.subject = record.subject;
    }
    if (Array.isArray(record.attachment_file_ids)) {
      minimal.attachment_file_ids = record.attachment_file_ids.filter(
        (value): value is string => typeof value === "string",
      );
    }
    return JSON.stringify(minimal);
  } catch {
    return "{}";
  }
}

function errorText(message: string): string {
  return `Error: ${message}`;
}

type LoadedAttachment = {
  file: FileRow;
  bytes: Buffer;
};

async function loadAttachments(
  options: SendEmailOptions,
  input: SendEmailInput,
): Promise<{ attachments: LoadedAttachment[] } | { error: string }> {
  const ids = [...new Set(input.attachment_file_ids ?? [])];
  if (ids.length === 0) {
    return { attachments: [] };
  }
  const { userId, taskId, repo, storage } = options;
  if (userId === undefined || taskId === undefined || repo === undefined) {
    return { error: "attachments are not available for this task." };
  }
  if (storage?.download === undefined) {
    return { error: "attachments are not available for this task." };
  }

  const attachments: LoadedAttachment[] = [];
  let totalBytes = 0;
  for (const fileId of ids) {
    let file: FileRow | null;
    try {
      file = await repo.getFileForUser(fileId, userId);
    } catch {
      return { error: "could not load the attachment." };
    }
    if (file === null || file.task_id !== taskId) {
      return { error: "attachment does not belong to this task." };
    }
    let bytes: Buffer;
    try {
      bytes = await storage.download(file.storage_path);
    } catch {
      return { error: "could not load the attachment." };
    }
    totalBytes += bytes.length;
    if (totalBytes > MAX_ATTACHMENT_TOTAL_BYTES) {
      return { error: "attachments are too large (max 5 MB total)." };
    }
    attachments.push({ file, bytes });
  }
  return { attachments };
}

function toEmailAttachments(
  attachments: readonly LoadedAttachment[],
): EmailAttachment[] {
  return attachments.map((attachment) => ({
    filename: attachment.file.name,
    content: attachment.bytes,
    ...(attachment.file.mime_type === null
      ? {}
      : { contentType: attachment.file.mime_type }),
  }));
}

function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Builds the `send_email` tool bound to this run's owner/task/repository.
 * Gating by the UI `Email` name is the registry's job.
 */
export function createSendEmailTool(options: SendEmailOptions = {}) {
  let sendAttempts = 0;
  const limitReached = (): boolean =>
    options.maxSends !== undefined && sendAttempts >= options.maxSends;
  return tool({
    name: SEND_EMAIL_TOOL_NAME,
    description: SEND_EMAIL_DESCRIPTION,
    parameters: sendEmailParameters,
    needsApproval: async (
      _context,
      input: SendEmailInput,
      callId?: string,
    ): Promise<boolean> => {
      const { userId, taskId, repo } = options;
      if (limitReached() || emailPlaceholder(input) !== null) {
        // execute() answers with the reason; no approval card.
        return false;
      }
      if (
        options.canCreateApproval !== undefined &&
        !(await options.canCreateApproval())
      ) {
        return false;
      }
      if (
        userId !== undefined &&
        taskId !== undefined &&
        repo !== undefined &&
        callId !== undefined
      ) {
        const loaded = await loadAttachments(options, input);
        const names =
          "attachments" in loaded
            ? loaded.attachments.map((attachment) => attachment.file.name)
            : [...new Set(input.attachment_file_ids ?? [])].map(
                (id) => `unavailable (${id})`,
              );
        const payload = emailApprovalPayload(input, names);
        const approval = await repo.insertApproval({
          task_id: taskId,
          action: SEND_EMAIL_TOOL_NAME,
          payload,
          payload_hash: emailPayloadHash(input),
          status: "pending",
          user_id: userId,
          action_type: SEND_EMAIL_TOOL_NAME,
          agent_name: options.agentName ?? DEFAULT_APPROVAL_AGENT_NAME,
          reason: SEND_EMAIL_APPROVAL_REASON,
        });
        try {
          await repo.setTaskStatus(taskId, "waiting_approval");
        } catch {
          // The pending row is the source of truth; status is best effort.
        }
        options.onApprovalCreated?.({
          callId,
          approvalId: approval.id,
          payload,
        });
      }
      // ALWAYS interrupt: the task's require_approval flag is ignored.
      return true;
    },
    execute: async (input: SendEmailInput): Promise<string> => {
      if (limitReached()) {
        return `Error: limit reached for ${SEND_EMAIL_TOOL_NAME} in this step (${options.maxSends}).`;
      }
      const open = emailPlaceholder(input);
      if (open !== null) {
        return errorText(`the email still contains the placeholder "${open}". Nothing was sent. Fill it with what the user said in this chat, or rewrite the line without it, and call ${SEND_EMAIL_TOOL_NAME} again.`);
      }
      return deliverApprovedEmail(options, input, () => {
        // Counted once an approved send is attempted (plan A5.2).
        sendAttempts += 1;
      });
    },
    errorFunction: () => "Error: could not send the email.",
  });
}

/** Sends exactly what was approved: the approved row is claimed once, by its payload hash. */
async function deliverApprovedEmail(
  options: SendEmailOptions,
  input: SendEmailInput,
  onAttempt: () => void = () => undefined,
): Promise<string> {
      const { userId, taskId, repo, sender } = options;
      if (
        userId === undefined ||
        taskId === undefined ||
        repo === undefined ||
        sender === undefined
      ) {
        return errorText("email is not available for this task.");
      }
      if (!sender.isConfigured()) {
        return errorText("Email provider is not configured.");
      }

      const loaded = await loadAttachments(options, input);
      if ("error" in loaded) {
        return errorText(loaded.error);
      }

      let approval;
      try {
        approval = await repo.claimApprovedApproval(
          taskId,
          userId,
          emailPayloadHash(input),
          nowIso(),
        );
      } catch {
        return errorText("could not verify the email approval.");
      }
      if (approval === null) {
        return errorText("this email has no approved approval.");
      }

      onAttempt();

      try {
        await sender.send({
          to: [...input.to],
          subject: input.subject,
          text: input.body,
          attachments: toEmailAttachments(loaded.attachments),
        });
        await repo.setApprovalExecution(approval.id, { status: "ok" });
      } catch {
        try {
          await repo.setApprovalExecution(approval.id, {
            status: "failed",
            error: EXECUTION_ERROR,
          });
        } catch {
          // The send failure is already final; recording it is best effort.
        }
        return errorText("could not send the email.");
      }
      return `Email sent to ${input.to.join(", ")}.`;
}

/**
 * Sends an approved email whose run is gone (shared hosting). The email is
 * rebuilt from the stored approval and must have the approved payload hash.
 */
export async function sendStoredEmail(
  options: SendEmailOptions & { taskId: string; repo: TaskRepository },
  approval: Pick<ApprovalRow, "payload" | "payload_hash">,
): Promise<string> {
  const { to, subject, body, attachment_names: names } = approvalPayloadPreview(approval.payload);
  const files = names.length === 0 ? [] : await options.repo.listFiles(options.taskId);
  const parsed = sendEmailParameters.safeParse({
    to,
    subject,
    body,
    attachment_file_ids: names.map((name) => files.filter((file) => file.name === name).at(-1)?.id ?? ""),
  });
  if (!parsed.success || emailPayloadHash(parsed.data) !== approval.payload_hash) {
    return errorText("the approved email could not be read again, so it was not sent.");
  }
  return deliverApprovedEmail(options, parsed.data);
}
