import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { FileRow, TaskRepository } from "../db/repository.js";
import type { FileStorage } from "../storage/fileStorage.js";
import { previewWorkbook, type WorkbookPreview } from "../files/xlsx/preview.js";
import { MAX_FILE_BYTES } from "../tools/fileSupport.js";

/**
 * File download route (E0.6a).
 *
 * GET /files/:id/download answers `{ url }` only: a short-lived signed URL for
 * the private object. The storage path is never returned, and a file whose
 * task belongs to another user (or does not exist) is a 404, like the Python
 * backend.
 */

export const DOWNLOAD_URL_TTL_SECONDS = 60;

const fileIdParamsSchema = z.object({ id: z.string().min(1) });

/** `rows` only for the small picture on the file card */
const previewQuerySchema = z.object({
  sheet: z.coerce.number().int().min(0).max(50).default(0),
  rows: z.coerce.number().int().min(1).max(5000).default(5000),
});

export type FilesDeps = {
  repo: TaskRepository;
  storage: FileStorage;
};

export type FilesRouteOptions = {
  deps: FilesDeps | (() => FilesDeps);
};

function resolveDeps(options: FilesRouteOptions): FilesDeps {
  return typeof options.deps === "function" ? options.deps() : options.deps;
}

export const filesRoutes: FastifyPluginAsync<FilesRouteOptions> = async (
  app,
  options,
) => {
  const getDeps = () => resolveDeps(options);

  /** The file when this user may open it; answers the request otherwise. */
  const allowedFile = async (request: FastifyRequest, reply: FastifyReply): Promise<FileRow | null> => {
    if (!request.user) {
      void reply.code(401).send({ error: "unauthorized" });
      return null;
    }
    const params = fileIdParamsSchema.safeParse(request.params);
    const file = params.success ? await getDeps().repo.getFileForUser(params.data.id, request.user.id) : null;
    if (file === null) {
      void reply.code(404).send({ error: "not_found" });
      return null;
    }
    return (await app.chatAccess.refuseTask(request, reply, file.task_id)) ? null : file;
  };

  app.get("/files/:id/download", async (request, reply): Promise<{ url: string } | undefined> => {
    const file = await allowedFile(request, reply);
    if (file === null) return undefined;
    try {
      const url = await getDeps().storage.createSignedUrl(
        file.storage_path,
        DOWNLOAD_URL_TTL_SECONDS,
        file.name,
      );
      return { url };
    } catch {
      void reply.code(502).send({ error: "storage_unavailable" });
      return undefined;
    }
  });

  /** One sheet of a workbook with the look it has in the file. */
  app.get("/files/:id/preview", async (request, reply): Promise<WorkbookPreview | undefined> => {
    const file = await allowedFile(request, reply);
    if (file === null) return undefined;
    const query = previewQuerySchema.safeParse(request.query);
    if (!query.success || !/\.xlsx$/iu.test(file.name)) {
      void reply.code(400).send({ error: "no_preview" });
      return undefined;
    }
    const { storage } = getDeps();
    let bytes: Buffer;
    try {
      if (storage.download === undefined) throw new Error("no download");
      bytes = await storage.download(file.storage_path);
    } catch {
      void reply.code(502).send({ error: "storage_unavailable" });
      return undefined;
    }
    try {
      if (bytes.length > MAX_FILE_BYTES) throw new Error("too large");
      const preview = await previewWorkbook(bytes, query.data.sheet, query.data.rows);
      if (preview === null) {
        void reply.code(404).send({ error: "not_found" });
        return undefined;
      }
      void reply.header("cache-control", "private, no-store");
      return preview;
    } catch {
      void reply.code(422).send({ error: "unreadable" });
      return undefined;
    }
  });
};
