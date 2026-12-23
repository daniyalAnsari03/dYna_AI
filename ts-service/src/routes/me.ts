import type { FastifyPluginAsync } from "fastify";

export const meRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/me",
    async (
      request,
      reply,
    ): Promise<{ id: string; email: string | null } | undefined> => {
      // Guarded by the default authentication hook; keep a defensive check
      // so a future route rewiring cannot turn this into an anonymous leak.
      if (!request.user) {
        void reply.code(401).send({ error: "unauthorized" });
        return undefined;
      }
      return { id: request.user.id, email: request.user.email };
    },
  );
};
