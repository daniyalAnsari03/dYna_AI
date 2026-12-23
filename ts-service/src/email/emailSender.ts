import nodemailer from "nodemailer";

/**
 * Email transport seam for the E0.6b `send_email` tool.
 *
 * The tool owns all approval/security checks; this seam only moves bytes. A
 * missing configuration never crashes startup: `send` rejects with a short,
 * secret-free message and nothing is sent.
 */

export const BREVO_SMTP_HOST = "smtp-relay.brevo.com";
export const BREVO_SMTP_PORT = 587;

export type EmailAttachment = {
  filename: string;
  content: Buffer;
  contentType?: string;
};

export type EmailMessage = {
  to: string[];
  subject: string;
  text: string;
  attachments: EmailAttachment[];
};

export interface EmailSender {
  isConfigured(): boolean;
  /** Sends one plain-text message; rejects on any failure. */
  send(message: EmailMessage): Promise<void>;
}

export type BrevoSenderConfig = {
  login?: string;
  key?: string;
  fromAddress?: string;
  host?: string;
  port?: number;
};

export class NodemailerBrevoSender implements EmailSender {
  private readonly config: BrevoSenderConfig;

  constructor(config: BrevoSenderConfig) {
    this.config = config;
  }

  isConfigured(): boolean {
    return (
      hasValue(this.config.login) &&
      hasValue(this.config.key) &&
      hasValue(this.config.fromAddress)
    );
  }

  async send(message: EmailMessage): Promise<void> {
    if (
      !hasValue(this.config.login) ||
      !hasValue(this.config.key) ||
      !hasValue(this.config.fromAddress)
    ) {
      throw new Error("Email provider is not configured");
    }

    const transport = nodemailer.createTransport({
      host: this.config.host ?? BREVO_SMTP_HOST,
      port: this.config.port ?? BREVO_SMTP_PORT,
      secure: false,
      auth: {
        user: this.config.login,
        pass: this.config.key,
      },
    });

    try {
      await transport.sendMail({
        from: this.config.fromAddress,
        to: message.to.join(", "),
        subject: message.subject,
        text: message.text,
        attachments: message.attachments.map((attachment) => ({
          filename: attachment.filename,
          content: attachment.content,
          ...(attachment.contentType === undefined
            ? {}
            : { contentType: attachment.contentType }),
        })),
      });
    } finally {
      transport.close();
    }
  }
}

function hasValue(value: string | undefined): value is string {
  return value !== undefined && value.trim().length > 0;
}
