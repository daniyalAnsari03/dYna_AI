import type { FastifyPluginAsync } from "fastify";

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get(
    "/health",
    { config: { public: true } },
    async (): Promise<{ status: "ok"; service: string }> => ({
      status: "ok",
      service: "taskforce-ts-service",
    }),
  );
};
