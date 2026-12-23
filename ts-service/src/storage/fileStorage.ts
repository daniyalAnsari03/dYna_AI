import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Storage seam for produced task files (E0.6a).
 *
 * The tools upload bytes and the download route asks for a short-lived signed
 * URL. Tests inject an in-memory implementation; the service uses the
 * service-role Supabase client against the private bucket from the config.
 */

export type StorageUploadInput = {
  path: string;
  data: Buffer;
  contentType: string;
};

export interface FileStorage {
  /** Uploads new bytes at `path`; rejects on any failure. */
  upload(input: StorageUploadInput): Promise<void>;
  /** Signed URL valid for `expiresIn` seconds; rejects on failure. */
  createSignedUrl(
    path: string,
    expiresIn: number,
    downloadName?: string,
  ): Promise<string>;
  /**
   * Reads stored bytes (E0.6b email attachments). Optional so existing test
   * fakes that only implement upload/createSignedUrl keep working.
   */
  download?(path: string): Promise<Buffer>;
  /**
   * The words of a file, kept beside it in the same private folder, so a later
   * message of the chat can use what is in a PDF or workbook.
   */
  uploadText?(path: string, text: string): Promise<void>;
  downloadText?(path: string): Promise<string>;
  /** Removes a previously uploaded object. Optional for existing test fakes. */
  remove?(path: string): Promise<void>;
}

const TEXT_SUFFIX = ".text.md";

/** True for the storage error the SDK returns when the bucket is missing. */
function isMissingBucket(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes("bucket") && lower.includes("not found");
}

export class SupabaseFileStorage implements FileStorage {
  private readonly client: SupabaseClient;
  private readonly bucket: string;

  constructor(client: SupabaseClient, bucket: string) {
    this.client = client;
    this.bucket = bucket;
  }

  async upload(input: StorageUploadInput): Promise<void> {
    const { error } = await this.client.storage
      .from(this.bucket)
      .upload(input.path, input.data, {
        contentType: input.contentType,
        upsert: false,
      });

    if (error !== null) {
      if (isMissingBucket(error.message)) {
        throw new Error(
          `Storage bucket "${this.bucket}" is not available on the project.`,
        );
      }
      throw new Error("Storage upload failed.");
    }
  }

  async createSignedUrl(
    path: string,
    expiresIn: number,
    downloadName?: string,
  ): Promise<string> {
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(
        path,
        expiresIn,
        downloadName === undefined ? undefined : { download: downloadName },
      );

    if (error !== null) {
      throw new Error("Could not create a download URL.");
    }
    return data.signedUrl;
  }

  async download(path: string): Promise<Buffer> {
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .download(path);

    if (error !== null || data === null) {
      throw new Error("Could not read the stored file.");
    }
    return Buffer.from(await data.arrayBuffer());
  }

  async uploadText(path: string, text: string): Promise<void> {
    await this.upload({ path: `${path}${TEXT_SUFFIX}`, data: Buffer.from(text, "utf8"), contentType: "text/markdown" });
  }

  async downloadText(path: string): Promise<string> {
    return (await this.download(`${path}${TEXT_SUFFIX}`)).toString("utf8");
  }

  async remove(path: string): Promise<void> {
    const { error } = await this.client.storage
      .from(this.bucket)
      .remove([path, `${path}${TEXT_SUFFIX}`]);

    if (error !== null) {
      throw new Error("Could not delete the stored file.");
    }
  }
}
